import { ATTACK_FACES, DEFAULT_LAYOUT, blocksFor, canStopEarly, layoutFor, legalSteps, makeLandmarks, points, standingLandmarkAt } from './board.mjs';

export function randomInt(max) {
  const limit = 2 ** 32 - (2 ** 32 % max);
  const sample = new Uint32Array(1);
  do {
    globalThis.crypto.getRandomValues(sample);
  } while (sample[0] >= limit);
  return sample[0] % max;
}

export class RuleError extends Error {
  constructor(message, status = 409) {
    super(message);
    this.status = status;
  }
}

function requireRule(condition, message) {
  if (!condition) throw new RuleError(message);
}

export function newGame(code, player, teams = false) {
  return {
    code, teams, layout: DEFAULT_LAYOUT, version: 0, phase: 'lobby', players: [player], hostId: player.id, active: 0,
    turn: 0, landmarks: makeLandmarks(), activity: [],
    move: null, recentMoves: [], duel: null, duelNumber: 0, lastDuel: null, lastRoll: null,
    winnerIds: [], tiebreak: null, lastTiebreak: null,
  };
}

export function teamForSeat(seat) {
  return seat % 2;
}

export function teamScore(game, team) {
  return game.players.reduce((sum, player, seat) => sum + (teamForSeat(seat) === team ? points(player) : 0), 0);
}

export function teamName(team) {
  return 'Team ' + (team + 1);
}

export function roomHost(game) {
  return game.hostId !== undefined ? game.hostId : game.players[0]?.id;
}

export function addPlayer(game, player) {
  if (game.phase === 'closed') throw new RuleError('This room has closed.', 404);
  requireRule(game.phase === 'lobby', 'This game has already started.');
  requireRule(game.players.length < 4, 'This room is full.');
  requireRule(!game.players.some((other) => other.name.toLowerCase() === player.name.toLowerCase()), 'Choose a different name for this room.');
  game.players.push(player);
  log(game, player.name + ' joined the room.');
}

function leaveRoom(game, seat) {
  const player = game.players[seat];
  requireRule(player && !player.cpu, 'This seat has already left the room.');
  const hostLeft = player.id === roomHost(game);
  if (game.phase === 'lobby') {
    game.players.splice(seat, 1);
    log(game, player.name + ' left the lobby.');
  } else {
    delete player.token;
    player.cpu = true;
    if (['move', 'shove'].includes(game.phase) && game.move.actor === seat) game.draft = null;
    log(game, player.name + (game.phase === 'finished' ? ' left the room.' : ' left. A CPU took over their goose.'));
  }

  const remainingHost = game.players.find((candidate) => !candidate.cpu);
  if (!remainingHost) {
    game.hostId = null;
    game.phase = 'closed';
    game.move = null;
    game.duel = null;
    game.draft = null;
    game.tiebreak = null;
  } else if (hostLeft) {
    game.hostId = remainingHost.id;
    log(game, remainingHost.name + ' is now the host.');
  }
}

export function playerName(rawName) {
  const name = typeof rawName === 'string' ? rawName.trim().replace(/\s+/g, ' ') : '';
  if (!name || [...name].length > 20 || /[\p{Cc}\p{Cf}]/u.test(name)) {
    throw new RuleError('Enter a name with 1 to 20 characters.', 400);
  }
  return name;
}

export function publicGame(game, viewer) {
  const { players, duel, tiebreak, ...state } = game;
  const publicRound = (round) => round && { number: round.number, seats: round.seats, ready: Object.keys(round.ready) };
  return {
    ...state, viewer,
    players: players.map(({ token, ...player }) => ({ ...player, points: points(player) })),
    duel: publicRound(duel), tiebreak: publicRound(tiebreak),
  };
}

function log(game, text) {
  game.activity.unshift(text);
  game.activity.length = Math.min(game.activity.length, 18);
}

function siteUnder(game, seat) {
  return standingLandmarkAt(game.landmarks, game.players[seat].square);
}

function nextTurn(game) {
  game.active = (game.active + 1) % game.players.length;
  game.turn++;
  game.phase = 'turn';
  game.move = null;
  game.duel = null;
}

function afterArrival(game, seat, shoved = false) {
  const player = game.players[seat];
  const opponent = game.players.findIndex((other, index) => index !== seat && player.square === other.square);
  game.move = null;
  if (opponent !== -1) {
    game.phase = 'duel';
    game.duel = { number: ++game.duelNumber, seats: [seat, opponent], ready: {} };
    log(game, player.name + ' and ' + game.players[opponent].name + ' clash at ' + layoutFor(game.layout).label(player.square) + '.');
    return;
  }
  game.duel = null;
  if (!shoved && siteUnder(game, seat)) {
    game.phase = 'landed';
  } else {
    nextTurn(game);
  }
}

function start(game) {
  requireRule(!game.teams || game.players.length === 4, 'A 2v2 match needs four players.');
  const layout = layoutFor(game.layout);
  game.players.forEach((player, seat) => {
    player.square = layout.starts[seat];
    player.headingFrom = null;
    player.ones = 0;
    player.bases = 0;
  });
  game.turn = 1;
  game.active = 0;
  game.phase = 'turn';
  game.landmarks = makeLandmarks();
  game.move = null;
  game.recentMoves = [];
  game.duel = null;
  game.lastDuel = null;
  game.lastRoll = null;
  game.winnerIds = [];
  game.tiebreak = null;
  game.lastTiebreak = null;
  game.activity = [];
  log(game, 'The flock is loose. ' + game.players[0].name + ' goes first.');
}

function attack(game, seat, rng) {
  const site = siteUnder(game, seat);
  requireRule(site, 'You must be on a standing landmark to hit it.');
  const player = game.players[seat];
  const face = rng(ATTACK_FACES.length);
  const roll = ATTACK_FACES[face];
  game.lastRoll = { kind: 'attack', value: roll, face, seat, serial: game.version + 1 };
  const message = player.name + ' rolled ' + roll + ' at ' + site.name + '.';
  if (roll === -1) {
    if (site.blocks.length === site.capacity || (!player.ones && !player.bases)) {
      log(game, message + ' No block returned.');
    } else if (player.ones) {
      player.ones--;
      site.blocks.push(1);
      log(game, message + ' Returned a 1-point block.');
    } else {
      player.bases--;
      site.blocks.unshift(5);
      log(game, message + ' Returned a 5-point block under the stack.');
    }
  } else if (roll === 0) {
    log(game, message + ' No damage.');
  } else {
    const taken = site.blocks.splice(-Math.min(roll, site.blocks.length));
    const bases = taken.filter((block) => block === 5).length;
    player.bases += bases;
    player.ones += taken.length - bases;
    log(game, message + ' Took ' + taken.length + (taken.length === 1 ? ' block' : ' blocks') +
      ' for ' + taken.reduce((sum, block) => sum + block, 0) + ' points.' + (site.blocks.length ? '' : ' Landmark down!'));
  }
  const center = game.landmarks.at(-1);
  if (center.locked && game.landmarks.slice(0, -1).every((site) => !site.blocks.length)) {
    center.locked = false;
    center.blocks = center.stackTopFirst ? [...center.stackTopFirst].reverse() : blocksFor(center.capacity, center.redBlocks);
    log(game, center.name + ' is open. The final tower rises!');
  }
  if (!center.locked && !center.blocks.length) {
    finishGame(game);
  } else if (game.phase === 'duel-attack') {
    afterArrival(game, game.move.pawn, true);
  } else {
    nextTurn(game);
  }
}

function finishWithWinner(game, seat) {
  game.phase = 'finished';
  game.tiebreak = null;
  game.winnerIds = game.teams
    ? game.players.filter((_, index) => teamForSeat(index) === teamForSeat(seat)).map((player) => player.id)
    : [game.players[seat].id];
}

function finishGame(game) {
  const scores = game.teams ? [teamScore(game, 0), teamScore(game, 1)] : game.players.map(points);
  const high = Math.max(...scores);
  const leaders = scores.flatMap((score, index) => score === high ? [index] : []);
  game.move = null;
  if (leaders.length === 1) {
    finishWithWinner(game, leaders[0]);
  } else {
    game.phase = 'tiebreak';
    const seats = game.teams ? leaders.map((team) => {
      const human = game.players.findIndex((player, seat) => !player.cpu && teamForSeat(seat) === team);
      return human === -1 ? team : human;
    }) : leaders;
    game.tiebreak = { number: ++game.duelNumber, seats, ready: {} };
    log(game, 'First place is tied at ' + high + ' points. Final roll-off!');
  }
}

function readyTiebreak(game, seat, number, rng) {
  const round = game.tiebreak;
  requireRule(game.phase === 'tiebreak' && round.number === number && round.seats.includes(seat), 'This final roll-off is unavailable.');
  requireRule(!round.ready[seat], 'Your die is already ready.');
  round.ready[seat] = true;
  if (!round.seats.every((index) => round.ready[index])) return;

  const values = round.seats.map(() => rng(6) + 1);
  game.lastTiebreak = { number: round.number, seats: round.seats, values };
  const high = Math.max(...values);
  const leaders = round.seats.filter((_, index) => values[index] === high);
  const name = (seat) => game.teams ? teamName(teamForSeat(seat)) : game.players[seat].name;
  const result = round.seats.map((index, offset) => name(index) + ' rolled ' + values[offset]).join(' · ');
  if (leaders.length > 1) {
    game.tiebreak = { number: ++game.duelNumber, seats: leaders, ready: {} };
    log(game, result + '. Highest rolls tied. Roll again.');
  } else {
    finishWithWinner(game, leaders[0]);
    log(game, result + '. ' + name(leaders[0]) + ' wins the final roll-off!');
  }
}

function readyDuel(game, seat, number, rng) {
  const duel = game.duel;
  requireRule(game.phase === 'duel' && duel.number === number && duel.seats.includes(seat), 'This roll-off has moved on.');
  requireRule(!duel.ready[seat], 'Your die is already ready.');
  duel.ready[seat] = true;
  const [a, b] = duel.seats;
  if (!duel.ready[a] || !duel.ready[b]) return;
  const first = rng(6) + 1;
  const second = rng(6) + 1;
  game.lastDuel = { number: duel.number, serial: game.version + 1, seats: [a, b], values: [first, second] };
  const words = game.players[a].name + ' rolled ' + first + ' and ' + game.players[b].name + ' rolled ' + second + '.';
  if (first === second) {
    log(game, words + ' Roll again.');
    game.duel = { number: ++game.duelNumber, seats: duel.seats, ready: {} };
    return;
  }
  const winner = first > second ? a : b;
  const loser = first > second ? b : a;
  const distance = Math.min(first, second);
  game.phase = 'shove';
  game.duel = null;
  game.move = { actor: winner, pawn: loser, distance, shove: true };
  log(game, words + ' ' + game.players[winner].name + ' chooses a ' + distance + '-space shove.');
}

function checkPath(game, seat, path, complete) {
  const movement = game.move;
  const layout = layoutFor(game.layout);
  requireRule((game.phase === 'move' || game.phase === 'shove') && movement.actor === seat, 'It is not your move.');
  const validLength = Array.isArray(path) && path.length <= movement.distance;
  const stop = movement.shove ? 'a starting spot' : 'a dead end';
  const stopsEarly = validLength && canStopEarly(layout, path.at(-1), movement.shove);
  requireRule(validLength && (!complete || path.length === movement.distance || stopsEarly),
    complete ? 'Use the full distance shown on the die, or stop at ' + stop + '.' : 'The preview exceeds the movement roll.');
  const visited = [game.players[movement.pawn].square];
  for (const square of path) {
    requireRule(legalSteps(visited, movement.distance - visited.length + 1, layout, movement.shove).includes(square),
      'Follow connected spaces without visiting one twice or moving past ' + stop + '.');
    visited.push(square);
  }
  return visited;
}

export function previewPath(game, seat, { version, path }) {
  requireRule(version === game.version, 'The board changed before the preview was received.');
  checkPath(game, seat, path, false);
  game.draft = { revision: (game.draft?.revision ?? 0) + 1, path };
}

function commitPath(game, seat, path) {
  const visited = checkPath(game, seat, path, true);
  const movement = game.move;
  const layout = layoutFor(game.layout);
  game.draft = null;
  const player = game.players[movement.pawn];
  player.square = visited.at(-1);
  player.headingFrom = visited.at(-2);
  game.recentMoves ??= [];
  game.recentMoves.push({ serial: game.version + 1, seat: movement.pawn, path: visited });
  if (game.recentMoves.length > 8) game.recentMoves.shift();
  log(game, movement.shove
    ? game.players[seat].name + ' sent ' + player.name + ' to ' + layout.label(player.square) + '.'
    : player.name + ' moved to ' + layout.label(player.square) + '.');
  const contestedLandmark = movement.shove && siteUnder(game, movement.actor);
  if (contestedLandmark) {
    game.phase = 'duel-attack';
    log(game, game.players[movement.actor].name + ' won the attack at ' + contestedLandmark.name + '.');
  } else {
    afterArrival(game, movement.pawn, movement.shove);
  }
}

export function act(game, seat, action, rng = randomInt) {
  if (action.type === 'leave') return leaveRoom(game, seat);
  if (action.type === 'tie-ready') return readyTiebreak(game, seat, action.number, rng);
  if (action.type === 'ready') return readyDuel(game, seat, action.number, rng);
  requireRule(action.version === game.version, 'The board changed. Try again from the current turn.');
  if (action.type === 'start' || action.type === 'rematch') {
    requireRule(game.players[seat]?.id === roomHost(game) && game.players.length >= 2 &&
      (action.type === 'start' ? game.phase === 'lobby' : game.phase === 'finished'), 'Only the host can start with at least two players.');
    return start(game);
  }
  if (action.type === 'path') return commitPath(game, seat, action.path);
  if (action.type === 'attack') {
    const earnedAttack = (['turn', 'landed'].includes(game.phase) && game.active === seat) ||
      (game.phase === 'duel-attack' && game.move.actor === seat);
    requireRule(earnedAttack, 'You can only attack on your turn or after winning the landmark roll-off.');
    return attack(game, seat, rng);
  }
  requireRule(game.active === seat, 'It is not your turn.');
  requireRule(action.type === 'roll' && game.phase === 'turn', 'That action is unavailable.');
  const distance = rng(6) + 1;
  game.phase = 'move';
  game.move = { actor: seat, pawn: seat, distance, shove: false };
  game.lastRoll = { kind: 'move', value: distance, seat, serial: game.version + 1 };
  log(game, game.players[seat].name + ' rolled ' + distance + ' to move.');
}
