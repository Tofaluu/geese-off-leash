import { canStopEarly, layoutFor, legalSteps, standingLandmarkAt } from './board.mjs';
import { act, addPlayer, previewPath, RuleError, teamForSeat } from './game.mjs';

export function startCpuGame(game, count) {
  if (!Number.isInteger(count) || count < 1 || count > 3) throw new RuleError('Choose one to three CPU opponents.', 400);
  if (game.teams && count !== 3) throw new RuleError('A 2v2 CPU match needs three CPU players.', 400);
  const host = game.players[0].name.toLowerCase();
  const names = ['Campus Goose', 'Library Goose', 'Pond Goose', 'Trail Goose']
    .filter((name) => name.toLowerCase() !== host).slice(0, count);
  for (const [index, name] of names.entries()) {
    addPlayer(game, { id: 'cpu-' + index, name, cpu: true, square: null, ones: 0, bases: 0 });
  }
  act(game, 0, { type: 'start', version: game.version });
}

export function cpuDelay(game) {
  if (game.phase === 'move' || game.phase === 'shove') {
    const planned = game.draft?.path.length ?? 0;
    const stopsEarly = canStopEarly(layoutFor(game.layout), game.draft?.path.at(-1), game.move.shove);
    return planned === game.move.distance || stopsEarly ? 960 : planned ? 510 : 720;
  }
  return ['duel', 'tiebreak'].includes(game.phase) ? 1050 : 1300;
}

export function advanceCpu(game, seat) {
  const action = cpuStep(game, seat);
  if (action.type === 'preview') {
    previewPath(game, seat, action);
  } else {
    act(game, seat, action);
    game.version++;
  }
}

export function cpuSeatForAction(game) {
  const round = game.phase === 'duel' ? game.duel : game.phase === 'tiebreak' ? game.tiebreak : null;
  if (round) {
    return round.seats.find((seat) => game.players[seat].cpu && !round.ready[seat]);
  }
  const seat = game.move?.actor ?? game.active;
  if (['turn', 'landed', 'move', 'shove', 'duel-attack'].includes(game.phase) && game.players[seat].cpu) return seat;
}

export function cpuStep(game, seat) {
  const action = cpuAction(game, seat);
  if (action.type !== 'path') return action;
  const planned = game.draft?.path.length ?? 0;
  return planned < action.path.length
    ? { ...action, type: 'preview', path: action.path.slice(0, planned + 1) }
    : action;
}

export function cpuAction(game, seat) {
  const action = { version: game.version };
  if (game.phase === 'duel') return { ...action, type: 'ready', number: game.duel.number };
  if (game.phase === 'tiebreak') return { ...action, type: 'tie-ready', number: game.tiebreak.number };
  if (game.phase === 'landed' || game.phase === 'duel-attack') return { ...action, type: 'attack' };
  if (game.phase === 'turn') {
    const site = standingLandmarkAt(game.landmarks, game.players[seat].square);
    return { ...action, type: site ? 'attack' : 'roll' };
  }
  const standing = game.landmarks.filter((site) => site.blocks.length);
  const layout = layoutFor(game.layout);
  const { pawn, distance, shove } = game.move;
  const pushingOpponent = shove && (!game.teams || teamForSeat(seat) !== teamForSeat(pawn));
  const distances = distancesToLandmarks(layout, standing);
  const occupied = new Set(game.players.filter((_, index) => index !== pawn).map((player) => player.square));
  let best;
  let bestScore = Infinity;
  function search(path, remaining) {
    const stopsEarly = path.length > 1 && canStopEarly(layout, path.at(-1), shove);
    if (remaining && !stopsEarly) {
      for (const next of legalSteps(path, remaining, layout, shove)) search([...path, next], remaining - 1);
      return;
    }
    const end = path.at(-1);
    const distanceToSite = distances.get(end) ?? 0;
    const score = (pushingOpponent ? -distanceToSite : distanceToSite) * 2 +
      (occupied.has(end) ? 3 : 0) + (shove ? 0 : remaining * .5);
    if (score < bestScore) {
      best = path.slice(1);
      bestScore = score;
    }
  }
  search([game.players[pawn].square], distance);
  return { ...action, type: 'path', path: best };
}

function distancesToLandmarks(layout, standing) {
  const queue = standing.map((site) => site.square);
  const distances = new Map(queue.map((space) => [space, 0]));
  for (const space of queue) {
    for (const next of layout.neighbors(space)) {
      if (distances.has(next)) continue;
      distances.set(next, distances.get(space) + 1);
      queue.push(next);
    }
  }
  return distances;
}
