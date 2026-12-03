import { test } from 'node:test';
import assert from 'node:assert/strict';
import { act, addPlayer, newGame, previewPath, publicGame, roomHost, teamScore } from './public/game.mjs';
import { ATTACK_FACES, DEFAULT_LAYOUT, LANDMARKS, layoutFor, legalSteps, points } from './public/board.mjs';
import { cpuAction, cpuSeatForAction, cpuStep } from './public/cpu.mjs';
import { createSolo, soloRequest } from './public/solo.mjs';

function run(game, seat, type, fields = {}, rolls = []) {
  act(game, seat, { type, version: game.version, ...fields }, (max) => {
    const result = rolls.shift();
    assert.ok(Number.isInteger(result) && result >= 0 && result < max);
    return result;
  });
  game.version++;
}

function fixture(layout = 'trails') {
  const player = (name) => ({ id: name, name, token: 'private-' + name });
  const game = newGame('ABCDEFG', player('Sam'));
  game.layout = layout;
  addPlayer(game, player('Cathy'));
  run(game, 0, 'start');
  return game;
}

function teamFinal(scores, cpu = []) {
  const game = newGame('ABCDEFG', { id: 'Sam', name: 'Sam' }, true);
  addPlayer(game, { id: 'Cathy', name: 'Cathy', cpu: cpu.includes(1) });
  assert.throws(() => run(game, 0, 'start'), /needs four players/);
  addPlayer(game, { id: 'Jack', name: 'Jack', cpu: cpu.includes(2) });
  addPlayer(game, { id: 'Thomas', name: 'Thomas', cpu: cpu.includes(3) });
  run(game, 0, 'start');
  for (const site of game.landmarks) site.blocks = [];
  const center = game.landmarks.at(-1);
  center.blocks = [5];
  center.locked = false;
  game.players[0].square = center.square;
  game.players.forEach((player, seat) => { player.ones = scores[seat]; });
  game.phase = 'landed';
  run(game, 0, 'attack', {}, [ATTACK_FACES.indexOf(1)]);
  return game;
}

test('2v2 awards both teammates the win by combined score and retains teams on rematch', () => {
  const game = teamFinal([0, 10, 7, 0]);
  assert.equal(game.phase, 'finished');
  assert.equal(teamScore(game, 0), 12);
  assert.equal(teamScore(game, 1), 10);
  assert.deepEqual(game.winnerIds, ['Sam', 'Jack']);
  run(game, 0, 'rematch');
  assert.equal(game.teams, true);
  assert.equal(teamScore(game, 0), 0);
  assert.equal(teamScore(game, 1), 0);
});

test('a team tie uses one die per team and can hand off to a CPU', () => {
  const game = teamFinal([0, 4, 2, 3], [1]);
  assert.equal(game.phase, 'tiebreak');
  assert.deepEqual(game.tiebreak.seats, [0, 3]);
  const { number } = game.tiebreak;
  assert.throws(() => run(game, 1, 'tie-ready', { number }), /unavailable/);
  run(game, 0, 'tie-ready', { number });
  run(game, 3, 'tie-ready', { number }, [4, 4]);
  assert.deepEqual(game.tiebreak.seats, [0, 3]);
  const reroll = { number: game.tiebreak.number };
  run(game, 3, 'leave');
  assert.equal(cpuSeatForAction(game), 3);
  run(game, 0, 'tie-ready', reroll);
  run(game, 3, 'tie-ready', reroll, [1, 5]);
  assert.equal(game.phase, 'finished');
  assert.deepEqual(game.winnerIds, ['Cathy', 'Thomas']);
});

test('tied leaders reveal dice together and only the highest tied rollers roll again', () => {
  const game = newGame('ABCDEFG', { id: 'Sam', name: 'Sam' });
  addPlayer(game, { id: 'Cathy', name: 'Cathy' });
  addPlayer(game, { id: 'Jack', name: 'Jack', cpu: true });
  addPlayer(game, { id: 'Thomas', name: 'Thomas' });
  run(game, 0, 'start');
  const center = game.landmarks.at(-1);
  for (const site of game.landmarks) site.blocks = [];
  center.blocks = [5];
  center.locked = false;
  game.players[0].square = center.square;
  game.players[1].bases = 1;
  game.players[2].bases = 1;
  game.phase = 'landed';
  run(game, 0, 'attack', {}, [ATTACK_FACES.indexOf(1)]);
  assert.equal(game.phase, 'tiebreak');
  assert.deepEqual(game.tiebreak.seats, [0, 1, 2]);
  assert.deepEqual(game.winnerIds, []);
  assert.equal(cpuSeatForAction(game), 2);
  const { number } = game.tiebreak;
  assert.deepEqual(cpuStep(game, 2), { type: 'tie-ready', version: game.version, number });
  assert.throws(() => run(game, 3, 'tie-ready', { number }), /unavailable/);
  run(game, 0, 'tie-ready', { number });
  run(game, 1, 'tie-ready', { number, version: game.version - 1 });
  assert.throws(() => run(game, 0, 'tie-ready', { number }), /already ready/);
  assert.deepEqual(publicGame(game, 'Sam').tiebreak.ready, ['0', '1']);
  assert.equal(publicGame(game, 'Sam').lastTiebreak, null);

  run(game, 2, 'tie-ready', { number }, [4, 4, 1]);
  assert.deepEqual(game.lastTiebreak.values, [5, 5, 2]);
  assert.deepEqual(game.tiebreak.seats, [0, 1]);
  assert.equal(cpuSeatForAction(game), undefined);
  assert.throws(() => run(game, 0, 'tie-ready', { number }), /unavailable/);
  const reroll = { number: game.tiebreak.number };
  run(game, 0, 'tie-ready', reroll);
  run(game, 1, 'tie-ready', reroll, [1, 5]);
  assert.equal(game.phase, 'finished');
  assert.deepEqual(game.winnerIds, ['Cathy']);
  assert.deepEqual(game.players.map(points), [5, 5, 5, 0]);
  run(game, 0, 'rematch');
  assert.equal(game.lastTiebreak, null);
});

test('leaving a lobby frees the seat and transfers the host', () => {
  const game = newGame('ABCDEFG', { id: 'Sam', name: 'Sam' });
  addPlayer(game, { id: 'Cathy', name: 'Cathy' });
  run(game, 0, 'leave');
  assert.deepEqual(game.players.map((player) => player.id), ['Cathy']);
  assert.equal(roomHost(game), 'Cathy');
  addPlayer(game, { id: 'Sam-rejoined', name: 'Sam' });
  run(game, 0, 'start');
  assert.equal(game.phase, 'turn');
});

test('leaving an active room hands the same seat to a CPU and closes it after the last human leaves', () => {
  const game = fixture(DEFAULT_LAYOUT);
  run(game, 0, 'roll', {}, [2]);
  previewPath(game, 0, { version: game.version, path: [1] });
  const square = game.players[0].square;
  act(game, 0, { type: 'leave', version: -1 });
  assert.equal(game.players[0].square, square);
  assert.equal(game.players[0].token, undefined);
  assert.equal(game.players[0].cpu, true);
  assert.equal(roomHost(game), 'Cathy');
  assert.equal(game.draft, null);
  assert.equal(cpuSeatForAction(game), 0);
  assert.equal(cpuStep(game, 0).type, 'preview');
  run(game, 1, 'leave');
  assert.equal(game.phase, 'closed');
  assert.equal(cpuSeatForAction(game), undefined);
  assert.throws(() => addPlayer(game, { id: 'Jack', name: 'Jack' }), /closed/);
});

test('movement uses the full roll, rejects repeats and clashes on an ordinary trail space', () => {
  const game = fixture();
  game.players[1].square = 10;
  run(game, 0, 'roll', {}, [1]);
  assert.throws(() => run(game, 0, 'path', { path: [1] }), /full distance/);
  assert.throws(() => run(game, 0, 'path', { path: [1, 0] }), /connected spaces/);
  run(game, 0, 'path', { path: [1, 10] });
  assert.equal(game.phase, 'duel');
  assert.deepEqual(game.duel.seats, [0, 1]);
  assert.equal(game.players[0].headingFrom, 1);
  assert.deepEqual(publicGame(game, 'Sam').recentMoves, [{ serial: game.version, seat: 0, path: [0, 1, 10] }]);
});

test('preview and undo are visible to the room without moving or resolving a clash until confirm', () => {
  const game = fixture();
  game.players[1].square = 10;
  run(game, 0, 'roll', {}, [1]);
  const version = game.version;
  const draft = (path) => previewPath(game, 0, { version, path });
  assert.throws(() => previewPath(game, 1, { version, path: [1] }), /not your move/);
  assert.throws(() => draft([1, 0]), /connected spaces/);
  draft([1, 10]);
  assert.deepEqual(publicGame(game, 'Cathy').draft, { revision: 1, path: [1, 10] });
  assert.equal(game.version, version);
  assert.equal(game.players[0].square, 0);
  assert.equal(game.phase, 'move');
  draft([1]);
  assert.deepEqual(publicGame(game, 'Cathy').draft, { revision: 2, path: [1] });
  run(game, 0, 'path', { path: [1, 10] });
  assert.equal(game.draft, null);
  assert.equal(game.phase, 'duel');
  assert.throws(() => draft([1, 10]), /board changed/);
});

test('both dice reveal together, ties reroll, and the winner moves the loser by that roll', () => {
  const game = fixture();
  game.players[1].square = 1;
  run(game, 0, 'roll', {}, [0]);
  run(game, 0, 'path', { path: [1] });
  const number = game.duel.number;
  run(game, 0, 'ready', { number });
  const snapshot = publicGame(game, 'Sam');
  assert.deepEqual(snapshot.duel.ready, ['0']);
  assert.equal(snapshot.lastDuel, null);
  assert.ok(snapshot.players.every((player) => !('token' in player)));
  run(game, 1, 'ready', { number }, [2, 2]);
  assert.equal(game.phase, 'duel');
  assert.equal(game.lastDuel.serial, game.version);
  assert.equal(game.duel.number, number + 1);
  assert.throws(() => run(game, 1, 'ready', { number }), /moved on/);
  run(game, 1, 'ready', { number: number + 1 });
  run(game, 0, 'ready', { number: number + 1 }, [1, 5]);
  assert.deepEqual(game.move, { actor: 1, pawn: 0, distance: 2, shove: true });
  assert.throws(() => run(game, 0, 'path', { path: [10, 11] }), /not your move/);
  run(game, 1, 'path', { path: [10, 11] });
  assert.equal(game.players[0].square, 11);
  assert.equal(game.active, 1);
});

test('a shove stops at a starting spot even with die steps left', () => {
  const game = fixture();
  game.players[1].square = 1;
  run(game, 0, 'roll', {}, [0]);
  run(game, 0, 'path', { path: [1] });
  const { number } = game.duel;
  run(game, 0, 'ready', { number });
  run(game, 1, 'ready', { number }, [5, 2]);
  assert.equal(game.move.distance, 3);
  assert.throws(() => run(game, 0, 'path', { path: [10] }), /full distance/);
  assert.throws(() => previewPath(game, 0, { version: game.version, path: [0, 9] }), /past a starting spot/);
  run(game, 0, 'path', { path: [0] });
  assert.equal(game.players[1].square, 0);
  assert.equal(game.active, 1);
});

test('the CPU previews one route step at a time before its committed move', () => {
  const game = fixture(DEFAULT_LAYOUT);
  game.players[0].cpu = true;
  run(game, 0, 'roll', {}, [2]);
  const initial = game.players[0].square;
  for (let step = 1; step <= 3; step++) {
    const action = cpuStep(game, 0);
    assert.equal(action.type, 'preview');
    assert.equal(action.path.length, step);
    previewPath(game, 0, action);
    assert.equal(game.players[0].square, initial);
  }
  const action = cpuStep(game, 0);
  assert.equal(action.type, 'path');
  run(game, 0, action.type, { path: action.path });
  assert.equal(game.players[0].square, action.path.at(-1));
  assert.equal(game.draft, null);
});

test('a standalone solo room starts three CPUs and advances them on the browser clock', () => {
  const session = createSolo('Sam', 3);
  assert.equal(session.room.players.filter((player) => player.cpu).length, 3);
  session.room.active = 1;
  assert.equal(soloRequest(session, '', null, 0).game.phase, 'turn');
  assert.equal(session.due, 1300);
  assert.equal(soloRequest(session, '', null, 1299).game.phase, 'turn');
  const snapshot = soloRequest(session, '', null, 1300).game;
  assert.equal(snapshot.phase, 'move');
  assert.equal(snapshot.lastRoll.seat, 1);
  assert.equal(snapshot.viewer, 'local-player');
});

test('two CPU players get independent rolls on a contested space', () => {
  const game = fixture();
  game.players.push({ id: 'cpu-2', name: 'Library Goose', square: 1, cpu: true });
  game.players[1].cpu = true;
  game.players[1].square = 0;
  game.active = 1;
  run(game, 1, 'roll', {}, [0]);
  run(game, 1, 'path', { path: [1] });
  const first = cpuSeatForAction(game);
  run(game, first, 'ready', { number: game.duel.number });
  assert.equal(game.lastDuel, null);
  const second = cpuSeatForAction(game);
  assert.notEqual(first, second);
  run(game, second, 'ready', { number: game.duel.number }, [2, 4]);
  assert.deepEqual(game.lastDuel.values, [3, 5]);
});

test('a landmark attack follows an exact landing and can repeat on a later turn while staying', () => {
  const passed = fixture();
  run(passed, 0, 'roll', {}, [2]);
  run(passed, 0, 'path', { path: [1, 20, 3] });
  assert.equal(passed.phase, 'turn');
  assert.equal(passed.active, 1);
  assert.equal(passed.landmarks[0].blocks.length, 5);

  const game = fixture();
  run(game, 0, 'roll', {}, [1]);
  run(game, 0, 'path', { path: [1, 20] });
  assert.equal(game.phase, 'landed');
  assert.equal(game.turn, 1);
  assert.throws(() => run(game, 0, 'roll'), /unavailable/);
  assert.throws(() => run(game, 0, 'pass'), /unavailable/);
  run(game, 0, 'attack', {}, [ATTACK_FACES.indexOf(2)]);
  assert.equal(game.landmarks[0].blocks.length, 3);
  assert.equal(game.turn, 2);
  assert.throws(() => run(game, 0, 'attack'), /only attack on your turn/);
  run(game, 1, 'roll', {}, [0]);
  run(game, 1, 'path', { path: [70] });
  assert.equal(game.active, 0);
  const secondOne = ATTACK_FACES.lastIndexOf(1);
  run(game, 0, 'attack', {}, [secondOne]);
  assert.equal(game.lastRoll.value, 1);
  assert.equal(game.lastRoll.face, secondOne);
  assert.equal(game.landmarks[0].blocks.length, 2);
  assert.equal(game.turn, 4);
});

test('a goose shoved onto an empty landmark can attack there on its next turn', () => {
  const game = fixture();
  game.players[1].square = 1;
  run(game, 0, 'roll', {}, [0]);
  run(game, 0, 'path', { path: [1] });
  const { number } = game.duel;
  run(game, 0, 'ready', { number });
  run(game, 1, 'ready', { number }, [5, 0]);
  run(game, 0, 'path', { path: [20] });
  assert.equal(game.phase, 'turn');
  assert.equal(game.active, 1);
  assert.equal(game.landmarks[0].blocks.length, 5);
  run(game, 1, 'attack', {}, [ATTACK_FACES.indexOf(2)]);
  assert.equal(game.landmarks[0].blocks.length, 3);
});

test('only the landmark roll-off winner attacks after shoving, even as defender', () => {
  for (const winner of [0, 1]) {
    const game = fixture();
    game.players[1].square = 20;
    run(game, 0, 'roll', {}, [1]);
    run(game, 0, 'path', { path: [1, 20] });
    const { number } = game.duel;
    run(game, 0, 'ready', { number });
    run(game, 1, 'ready', { number }, winner === 0 ? [4, 0] : [0, 4]);
    assert.equal(game.phase, 'shove');
    run(game, winner, 'path', { path: [11] });
    assert.equal(game.phase, 'duel-attack');
    assert.equal(game.turn, 1);
    assert.throws(() => run(game, 1 - winner, 'attack'), /only attack on your turn/);
    run(game, winner, 'attack', {}, [ATTACK_FACES.indexOf(3)]);
    assert.equal(points(game.players[winner]), 3);
    assert.equal(points(game.players[1 - winner]), 0);
    assert.equal(game.turn, 2);
  }
});

test('attack rolls award block values and return a 1-point block before a 5-point block', () => {
  const game = fixture();
  const site = game.landmarks[0];
  const [sam, cathy] = game.players;
  sam.square = site.square;
  game.phase = 'landed';
  run(game, 0, 'attack', {}, [ATTACK_FACES.indexOf(3)]);
  assert.equal(points(sam), 3);
  assert.deepEqual(site.blocks, [5, 1]);
  cathy.square = game.landmarks[1].square;
  game.phase = 'landed';
  run(game, 1, 'attack', {}, [ATTACK_FACES.indexOf(-1)]);
  game.phase = 'landed';
  run(game, 0, 'attack', {}, [ATTACK_FACES.indexOf(-1)]);
  assert.equal(points(sam), 2);
  assert.deepEqual(site.blocks, [5, 1, 1]);
  game.phase = 'landed';
  run(game, 1, 'attack', {}, [ATTACK_FACES.indexOf(0)]);
  sam.ones = 0;
  sam.bases = 1;
  game.phase = 'landed';
  run(game, 0, 'attack', {}, [ATTACK_FACES.indexOf(-1)]);
  assert.equal(points(sam), 0);
  assert.deepEqual(site.blocks, [5, 5, 1, 1]);
});

test('four outer landmarks unlock a mixed 12-block final tower and top score wins', () => {
  const game = fixture();
  for (const site of game.landmarks.slice(0, 4)) {
    site.blocks = [5];
    game.players[game.active].square = site.square;
    game.phase = 'landed';
    const nextPlayer = (game.active + 1) % game.players.length;
    run(game, game.active, 'attack', {}, [2]);
    assert.equal(game.active, nextPlayer);
    assert.equal(game.phase, 'turn');
  }
  const center = game.landmarks.at(-1);
  assert.equal(center.locked, false);
  assert.equal(center.capacity, 12);
  assert.deepEqual([...center.blocks].reverse(), [5, 1, 5, 1, 5, 1, 5, 1, 5, 5, 5, 5]);
  assert.equal(center.blocks.reduce((sum, block) => sum + block, 0), 44);
  game.players[0].square = center.square;
  game.phase = 'landed';
  run(game, 0, 'attack', {}, [ATTACK_FACES.indexOf(3)]);
  assert.equal(points(game.players[0]), 21);
  assert.equal(center.blocks.length, 9);
  assert.equal(center.blocks.at(-1), 1);
  center.blocks = [5];
  game.active = 0;
  game.phase = 'landed';
  run(game, 0, 'attack', {}, [2]);
  assert.equal(game.phase, 'finished');
  assert.deepEqual(game.winnerIds, ['Sam']);
  assert.equal(points(game.players[0]), 26);
  run(game, 0, 'rematch');
  assert.equal(game.landmarks.at(-1).locked, true);
  assert.equal(points(game.players[0]), 0);
});

test('an ordinary move may enter a dead end with steps left and leave it next turn', () => {
  const game = fixture(DEFAULT_LAYOUT);
  const route = [1, 21, 20, 11, 12];
  run(game, 0, 'roll', {}, [5]);
  assert.throws(() => run(game, 0, 'path', { path: [1, 21] }), /full distance/);
  assert.throws(() => previewPath(game, 0, { version: game.version, path: [...route, 11] }), /past a dead end/);
  previewPath(game, 0, { version: game.version, path: route });
  run(game, 0, 'path', { path: route });
  assert.equal(game.players[0].square, 12);
  assert.equal(game.active, 1);
  run(game, 1, 'roll', {}, [0]);
  run(game, 1, 'path', { path: [31] });
  run(game, 0, 'roll', {}, [0]);
  run(game, 0, 'path', { path: [11] });
  assert.equal(game.players[0].square, 11);
});

test('the trail offers connected dead ends for ordinary movement and still requires distance on shoves', () => {
  const layout = layoutFor('trails');
  assert.deepEqual(legalSteps([20], 1, layout).sort((a, b) => a - b), [1, 3, 11]);
  assert.ok(legalSteps([28], 2, layout).includes(57));
  assert.ok(!legalSteps([28], 2, layout, true).includes(57));
  assert.deepEqual(legalSteps([28, 57], 1, layout), []);
  assert.deepEqual(legalSteps([57], 1, layout), [28]);
  assert.ok(legalSteps([1, 0], 5, layout).includes(9));
  assert.ok(!legalSteps([1, 0], 5, layout).includes(1));
  for (const { id } of layout.spaces) {
    assert.ok(legalSteps([id], 6, layout).length > 0, layout.label(id) + ' needs a full d6 route');
  }
});

test('a saved grid game keeps its original movement rules', () => {
  const game = fixture();
  delete game.layout;
  run(game, 0, 'roll', {}, [1]);
  run(game, 0, 'path', { path: [1, 2] });
  assert.equal(game.players[0].square, 2);
});

test('new rooms use shared crossings and every starting or landing space can spend a full d6 roll', () => {
  const game = newGame('ABCDEFG', { id: 'host', name: 'Sam' });
  assert.equal(game.layout, DEFAULT_LAYOUT);
  const layout = layoutFor(game.layout);
  assert.deepEqual(layout.neighbors(21).filter((id) => [20, 40, 56].includes(id)).sort(), [20, 40, 56]);
  assert.deepEqual(layout.neighbors(23).filter((id) => [24, 40, 60].includes(id)).sort(), [24, 40, 60]);
  for (const { id } of layout.spaces) {
    assert.ok(legalSteps([id], 6, layout).length > 0, layout.label(id) + ' needs a full d6 route');
  }
});

test('the southwest connection opens a six-step route without changing saved boards', () => {
  const prefix = [0, 1, 21, 56, 30];
  const previous = layoutFor('campus-spurs');
  const layout = layoutFor(DEFAULT_LAYOUT);
  assert.equal(layout.spaces.length, previous.spaces.length);
  assert.ok(!legalSteps(prefix, 2, previous).includes(38));
  assert.ok(legalSteps(prefix, 2, layout).includes(38));

  const game = fixture(DEFAULT_LAYOUT);
  run(game, 0, 'roll', {}, [5]);
  run(game, 0, 'path', { path: [1, 21, 56, 30, 38, 27] });
  assert.equal(game.players[0].square, 27);
});

test('every exact shove length allows a neutral landing space', () => {
  const layout = layoutFor(DEFAULT_LAYOUT);
  const sites = new Set(LANDMARKS.map((site) => site.square));
  function reachesNeutral(path, steps) {
    if (!steps) return !sites.has(path.at(-1));
    return legalSteps(path, steps, layout, true).some((next) => reachesNeutral([...path, next], steps - 1));
  }
  for (const { id } of layout.spaces) {
    for (let distance = 1; distance <= 5; distance++) {
      assert.ok(reachesNeutral([id], distance), layout.label(id) + ' needs a neutral landing at distance ' + distance);
    }
  }
});

test('the CPU completes a solo game with legal attacks, routes, and roll-offs', () => {
  const game = fixture(DEFAULT_LAYOUT);
  game.players[1].cpu = true;
  let seed = 36;
  let sawDuel = false;
  let sawCpuShove = false;
  const rng = (max) => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return Math.floor(seed / 2 ** 32 * max);
  };
  for (let step = 0; step < 500 && game.phase !== 'finished'; step++) {
    const cpuSeat = cpuSeatForAction(game);
    const seat = cpuSeat ?? 0;
    if (game.phase === 'duel' && cpuSeat !== undefined) sawDuel = true;
    if (game.phase === 'shove' && cpuSeat !== undefined) sawCpuShove = true;
    act(game, seat, cpuAction(game, seat), rng);
    game.version++;
  }
  assert.equal(game.phase, 'finished');
  assert.ok(sawDuel);
  assert.ok(sawCpuShove);
});
