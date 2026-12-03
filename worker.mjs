import { DurableObject } from 'cloudflare:workers';
import { act, addPlayer, newGame, playerName, previewPath, publicGame, randomInt, RuleError } from './public/game.mjs';
import { advanceCpu, cpuDelay, cpuSeatForAction, startCpuGame } from './public/cpu.mjs';

const roomLife = 7 * 24 * 60 * 60 * 1000;
const symbols = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const roomRoute = /^\/api\/rooms\/([A-Z2-9]{7})(?:\/(join|act|draft))?$/;

function json(data, status = 200) {
  return Response.json(data, { status, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
}

function errorResponse(error) {
  if (error instanceof RuleError) return json({ error: error.message }, error.status);
  console.error(error);
  return json({ error: 'The host hit a problem. Try again.' }, 500);
}

function playerFor(name) {
  const hex = (length) => Array.from(crypto.getRandomValues(new Uint8Array(length)),
    (byte) => byte.toString(16).padStart(2, '0')).join('');
  return { name: playerName(name), id: hex(6), token: hex(24), square: null, ones: 0, bases: 0 };
}

async function requestObject(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || '')) {
    throw new RuleError('Send JSON with this request.', 415);
  }
  let length = 0;
  let text = '';
  const decoder = new TextDecoder();
  for await (const chunk of request.body || []) {
    length += chunk.length;
    if (length > 2048) throw new RuleError('This request is too large.', 413);
    text += decoder.decode(chunk, { stream: true });
  }
  try {
    const body = JSON.parse(text + decoder.decode());
    if (!body || Array.isArray(body) || typeof body !== 'object') throw new Error();
    return body;
  } catch {
    throw new RuleError('This request was incomplete.', 400);
  }
}

export default {
  async fetch(request, env) {
    try {
      const pathname = new URL(request.url).pathname;
      if (!pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
      const creating = pathname === '/api/rooms' && request.method === 'POST';
      const room = roomRoute.exec(pathname);
      if (!creating && !room) throw new RuleError('Page not found.', 404);
      if (creating || (room?.[2] === 'join' && request.method === 'POST')) {
        const address = request.headers.get('CF-Connecting-IP') || 'local';
        if (!(await env.ROOM_LIMIT.limit({ key: address })).success) {
          throw new RuleError('Too many room requests. Try again in a minute.', 429);
        }
      }
      const body = request.method === 'POST' ? await requestObject(request) : null;
      for (let attempt = 0; attempt < (creating ? 4 : 1); attempt++) {
        const code = room?.[1] || Array.from({ length: 7 }, () => symbols[randomInt(symbols.length)]).join('');
        const endpoint = creating ? 'create' : room[2] || 'read';
        const internal = new Request('https://room.internal/' + code + '/' + endpoint, {
          method: request.method,
          headers: { authorization: request.headers.get('authorization') || '' },
          body: body ? JSON.stringify(body) : undefined,
        });
        const response = await env.ROOMS.getByName(code).fetch(internal);
        if (!creating || response.status !== 409) return response;
      }
      throw new RuleError('Could not reserve a room code. Try again.', 503);
    } catch (error) {
      return errorResponse(error);
    }
  },
};

export class GameRoom extends DurableObject {
  async save(room) {
    const now = Date.now();
    room.updated = now;
    await this.ctx.storage.put('room', room);
    const cpu = cpuSeatForAction(room);
    const alarm = cpu === undefined ? now + roomLife : now + cpuDelay(room);
    const existing = await this.ctx.storage.getAlarm();
    if (cpu === undefined || existing === null || existing > alarm) await this.ctx.storage.setAlarm(alarm);
  }

  async fetch(request) {
    try {
      const [, code, operation] = new URL(request.url).pathname.split('/');
      const body = request.method === 'POST' ? await request.json() : null;
      return await this.ctx.blockConcurrencyWhile(() => this.handle(code, operation, request, body).catch(errorResponse));
    } catch (error) {
      return errorResponse(error);
    }
  }

  async handle(code, operation, request, body) {
    const saved = await this.ctx.storage.get('room');
    let game = saved && Date.now() - saved.updated <= roomLife ? saved : null;
    if (operation === 'create') {
      if (game) throw new RuleError('That room code already exists.');
      const player = playerFor(body.name);
      game = newGame(code, player, body.teams === true);
      if (body.solo === true) startCpuGame(game, body.cpuCount ?? 1);
      await this.save(game);
      return json({ token: player.token, game: publicGame(game, player.id) }, 201);
    }
    if (!game) throw new RuleError('Room not found. Check the invite link or room code.', 404);
    if (operation === 'join' && request.method === 'POST') {
      const player = playerFor(body.name);
      addPlayer(game, player);
      game.version++;
      await this.save(game);
      return json({ token: player.token, game: publicGame(game, player.id) }, 201);
    }
    const token = /^Bearer (.+)$/.exec(request.headers.get('authorization') || '')?.[1];
    const seat = token ? game.players.findIndex((player) => player.token === token) : -1;
    if (seat < 0) throw new RuleError('Your seat could not be restored on this device.', 401);
    const viewer = game.players[seat].id;
    if (operation === 'draft' && request.method === 'POST') {
      previewPath(game, seat, body);
      await this.save(game);
    } else if (operation === 'act' && request.method === 'POST') {
      act(game, seat, body);
      game.version++;
      await this.save(game);
    } else if (operation !== 'read' || request.method !== 'GET') {
      throw new RuleError('Action not found.', 404);
    }
    return json({ game: publicGame(game, viewer) });
  }

  async alarm() {
    const game = await this.ctx.storage.get('room');
    if (!game) return;
    if (Date.now() - game.updated >= roomLife) {
      await this.ctx.storage.deleteAll();
      return;
    }
    const seat = cpuSeatForAction(game);
    if (seat !== undefined) {
      advanceCpu(game, seat);
      await this.save(game);
    } else {
      await this.ctx.storage.setAlarm(game.updated + roomLife);
    }
  }
}
