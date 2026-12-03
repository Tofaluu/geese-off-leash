import { act, newGame, playerName, previewPath, publicGame, randomInt } from './game.mjs';
import { advanceCpu, cpuDelay, cpuSeatForAction, startCpuGame } from './cpu.mjs';

const storageKey = (code) => 'geese-solo-' + code;

function store(session) {
  try { localStorage.setItem(storageKey(session.room.code), JSON.stringify(session.room)); } catch { /* This tab can still play. */ }
}

export function openSolo(code) {
  if (!/^SOLO[A-Z2-9]{3}$/.test(code)) return null;
  try {
    const room = JSON.parse(localStorage.getItem(storageKey(code)));
    return room?.code === code && room.players?.length > 1 ? { room, due: 0 } : null;
  } catch {
    return null;
  }
}

export function createSolo(name, count, teams = false) {
  const symbols = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do {
    code = 'SOLO' + Array.from({ length: 3 }, () => symbols[randomInt(symbols.length)]).join('');
  } while (openSolo(code));
  const player = { id: 'local-player', name: playerName(name), square: null, ones: 0, bases: 0 };
  const room = newGame(code, player, teams);
  startCpuGame(room, count);
  const session = { room, due: 0 };
  store(session);
  return session;
}

export function soloRequest(session, operation, body, now = Date.now()) {
  const { room } = session;
  if (operation === 'act') {
    act(room, 0, body);
    room.version++;
    store(session);
  } else if (operation === 'draft') {
    previewPath(room, 0, body);
    store(session);
  } else if (session.due && now >= session.due) {
    const cpu = cpuSeatForAction(room);
    session.due = 0;
    if (cpu !== undefined) {
      advanceCpu(room, cpu);
      store(session);
    }
  }
  if (cpuSeatForAction(room) === undefined) session.due = 0;
  else if (!session.due) session.due = now + cpuDelay(room);
  return { game: structuredClone(publicGame(room, room.players[0].id)) };
}
