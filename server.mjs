import { createServer } from 'node:http';
import { randomBytes, randomInt } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync, readdirSync, unlinkSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, addPlayer, newGame, previewPath, publicGame, RuleError } from './game.mjs';
import { cpuStep, cpuSeatForAction } from './cpu.mjs';
import { layoutFor } from './public/board.mjs';

const base = dirname(fileURLToPath(import.meta.url));
const roomDir = resolve(process.env.GEESE_ROOM_DIR || resolve(base, '.rooms'));
mkdirSync(roomDir, { recursive: true });
const roomLife = 7 * 24 * 60 * 60 * 1000;
const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const access = new Map();
const pendingCpu = new Set();
const files = new Map([
  ['/', ['index.html', 'text/html']],
  ['/game.css', ['game.css', 'text/css']],
  ['/app.mjs', ['app.mjs', 'text/javascript']],
  ['/board.mjs', ['board.mjs', 'text/javascript']],
  ['/goose-model.mjs', ['goose-model.mjs', 'text/javascript']],
  ['/goose.png', ['goose.png', 'image/png']],
]);

function save(game) {
  const path = resolve(roomDir, game.code + '.json');
  game.updated = Date.now();
  writeFileSync(path + '.tmp', JSON.stringify(game));
  renameSync(path + '.tmp', path);
  scheduleCpu(game);
}

function load(code) {
  const path = resolve(roomDir, code + '.json');
  try {
    const game = JSON.parse(readFileSync(path, 'utf8'));
    if (Date.now() - game.updated <= roomLife) return game;
    unlinkSync(path);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return null;
}

function sweepRooms() {
  for (const file of readdirSync(roomDir)) {
    if (/^[A-Z2-9]{7}\.json$/.test(file)) load(file.slice(0, 7));
  }
}

function scheduleCpu(game) {
  const { code } = game;
  if (pendingCpu.has(code) || cpuSeatForAction(game) === undefined) return;
  const stepsPlanned = game.draft?.path.length ?? 0;
  const previewing = game.phase === 'move' || game.phase === 'shove';
  const reachedStart = game.phase === 'shove' && layoutFor(game.layout).starts.includes(game.draft?.path.at(-1));
  const delay = previewing
    ? stepsPlanned === game.move.distance || reachedStart ? 960 : stepsPlanned ? 510 : 720
    : game.phase === 'duel' ? 1050 : 1300;
  pendingCpu.add(code);
  setTimeout(() => {
    pendingCpu.delete(code);
    try {
      const current = load(code);
      if (!current) return;
      const seat = cpuSeatForAction(current);
      if (seat === undefined) return;
      const action = cpuStep(current, seat);
      if (action.type === 'preview') {
        previewPath(current, seat, action);
      } else {
        act(current, seat, action);
        current.version++;
      }
      save(current);
    } catch (error) {
      console.error('CPU could not act in room ' + code, error);
    }
  }, delay).unref();
}

const sweep = setInterval(() => {
  try { sweepRooms(); } catch (error) { console.error(error); }
}, 60 * 60 * 1000);
sweep.unref();

function json(response, data, status = 200) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  response.end(JSON.stringify(data));
}

async function readBody(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] || '')) {
    throw new RuleError('Send JSON with this request.', 415);
  }
  let length = 0;
  const chunks = [];
  for await (const chunk of request) {
    length += chunk.length;
    if (length > 2048) throw new RuleError('This request is too large.', 413);
    chunks.push(chunk);
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!data || Array.isArray(data) || typeof data !== 'object') throw new Error();
    return data;
  } catch {
    throw new RuleError('This request was incomplete.', 400);
  }
}

function allowNewSeat(request) {
  const address = request.headers['cf-connecting-ip'] || request.socket.remoteAddress;
  const now = Date.now();
  for (const [key, entry] of access) {
    if (entry.until < now) access.delete(key);
  }
  const entry = access.get(address) || { count: 0, until: now + 60_000 };
  if (++entry.count > 15) throw new RuleError('Too many room requests. Try again in a minute.', 429);
  access.set(address, entry);
}

function playerFor(rawName) {
  const name = typeof rawName === 'string' ? rawName.trim().replace(/\s+/g, ' ') : '';
  if (!name || [...name].length > 20 || /[\p{Cc}\p{Cf}]/u.test(name)) {
    throw new RuleError('Enter a name with 1 to 20 characters.', 400);
  }
  return { name, id: randomBytes(6).toString('hex'), token: randomBytes(24).toString('base64url'), square: null, ones: 0, bases: 0 };
}

function responseForSeat(game, player) {
  return { token: player.token, game: publicGame(game, player.id) };
}

async function handle(request, response) {
  const path = new URL(request.url, 'http://127.0.0.1').pathname;
  const method = request.method;
  if ((method === 'GET' || method === 'HEAD') && files.has(path)) {
    const [file, type] = files.get(path);
    const data = readFileSync(resolve(base, 'public', file));
    response.writeHead(200, { 'content-type': type.startsWith('image/') ? type : type + '; charset=utf-8', 'cache-control': 'no-cache', 'content-length': data.length });
    response.end(method === 'HEAD' ? null : data);
    return;
  }
  if (path === '/api/rooms' && method === 'POST') {
    const body = await readBody(request);
    allowNewSeat(request);
    const player = playerFor(body.name);
    let code;
    do {
      code = Array.from({ length: 7 }, () => letters[randomInt(letters.length)]).join('');
    } while (load(code));
    const game = newGame(code, player);
    if (body.solo === true) {
      const count = body.cpuCount ?? 1;
      if (!Number.isInteger(count) || count < 1 || count > 3) throw new RuleError('Choose one to three CPU opponents.', 400);
      const names = ['Campus Goose', 'Library Goose', 'Pond Goose', 'Trail Goose']
        .filter((name) => name.toLowerCase() !== player.name.toLowerCase()).slice(0, count);
      for (const [index, name] of names.entries()) {
        addPlayer(game, { id: 'cpu-' + index, name, cpu: true, square: null, ones: 0, bases: 0 });
      }
      act(game, 0, { type: 'start', version: game.version });
    }
    save(game);
    return json(response, responseForSeat(game, player), 201);
  }
  const match = /^\/api\/rooms\/([A-Z2-9]{7})(?:\/(join|act|draft))?$/.exec(path);
  if (!match) throw new RuleError('Page not found.', 404);
  const [, code, endpoint] = match;
  const body = method === 'POST' ? await readBody(request) : null;
  // Load, validate, and save in one synchronous section, including simultaneous rolls.
  const game = load(code);
  if (!game) throw new RuleError('Room not found. Check the invite link or room code.', 404);
  if (endpoint === 'join' && method === 'POST') {
    allowNewSeat(request);
    const player = playerFor(body.name);
    addPlayer(game, player);
    game.version++;
    save(game);
    return json(response, responseForSeat(game, player), 201);
  }
  const token = (request.headers.authorization || '').slice(7);
  const seat = game.players.findIndex((player) => player.token === token);
  if (seat < 0) throw new RuleError('Your seat could not be restored on this device.', 401);
  if (endpoint === 'act' && method === 'POST') {
    act(game, seat, body);
    game.version++;
    save(game);
  } else if (endpoint === 'draft' && method === 'POST') {
    previewPath(game, seat, body);
    save(game);
  } else if (endpoint || method !== 'GET') {
    throw new RuleError('Action not found.', 404);
  } else {
    scheduleCpu(game);
  }
  return json(response, { game: publicGame(game, game.players[seat].id) });
}

const server = createServer({ requestTimeout: 10_000 }, (request, response) => {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  handle(request, response).catch((error) => {
    if (error instanceof RuleError) return json(response, { error: error.message }, error.status);
    console.error(error);
    return json(response, { error: 'The host hit a problem. Try that again.' }, 500);
  });
});

const port = Number(process.env.PORT || 8787);
server.listen(port, '127.0.0.1', () => {
  console.log('Geese Off Leash! listening at http://127.0.0.1:' + server.address().port);
});
