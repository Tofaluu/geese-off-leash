import { layoutFor, legalSteps, standingLandmarkAt } from './public/board.mjs';

export function cpuSeatForAction(game) {
  if (game.phase === 'duel') {
    return game.duel.seats.find((seat) => game.players[seat].cpu && !game.duel.ready[seat]);
  }
  const seat = game.move?.actor ?? game.active;
  if (['turn', 'landed', 'move', 'shove', 'duel-attack'].includes(game.phase) && game.players[seat].cpu) return seat;
}

export function cpuAction(game, seat) {
  const action = { version: game.version };
  if (game.phase === 'duel') return { ...action, type: 'ready', number: game.duel.number };
  if (game.phase === 'landed' || game.phase === 'duel-attack') return { ...action, type: 'attack' };
  if (game.phase === 'turn') {
    const site = standingLandmarkAt(game.landmarks, game.players[seat].square);
    return { ...action, type: site ? 'attack' : 'roll' };
  }
  const standing = game.landmarks.filter((site) => site.blocks.length);
  const layout = layoutFor(game.layout);
  const { pawn, distance, shove } = game.move;
  const distances = distancesToLandmarks(layout, standing);
  const occupied = new Set(game.players.filter((_, index) => index !== pawn).map((player) => player.square));
  let best;
  let bestScore = Infinity;
  function search(path, remaining) {
    if (remaining) {
      for (const next of legalSteps(path, remaining, layout)) search([...path, next], remaining - 1);
      return;
    }
    const end = path.at(-1);
    const distanceToSite = distances.get(end) ?? 0;
    const score = (shove ? -distanceToSite : distanceToSite) * 2 + (occupied.has(end) ? 3 : 0);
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
