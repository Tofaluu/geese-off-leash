export const SIZE = 9;
export const CORNERS = [0, 80, 8, 72];
export const ATTACK_FACES = [-1, 0, 1, 1, 2, 3];
export const LANDMARKS = [
  { square: 20, name: 'Dana Porter Library', short: 'Library', capacity: 5 },
  { square: 24, name: 'Math & Computer Building', short: 'Math', capacity: 5 },
  { square: 56, name: 'Student Life Centre', short: 'SLC', capacity: 5 },
  { square: 60, name: 'Engineering 7', short: 'E7', capacity: 5 },
  { square: 40, name: 'Davis Centre', short: 'Davis', capacity: 7 },
];

export function makeLandmarks() {
  return LANDMARKS.map((site, index) => ({
    ...site,
    blocks: index === 4 ? [] : blocksFor(site.capacity),
    locked: index === 4,
  }));
}

export function blocksFor(capacity) {
  return [5, ...Array(capacity - 1).fill(1)];
}

export function adjacent(a, b) {
  return Math.abs(a % SIZE - b % SIZE) + Math.abs(Math.floor(a / SIZE) - Math.floor(b / SIZE)) === 1;
}

export function legalSteps(path, remaining) {
  const from = path.at(-1);
  if (remaining < 1) return [];
  return [from - SIZE, from - 1, from + 1, from + SIZE].filter((square) =>
    square >= 0 && square < SIZE * SIZE && adjacent(from, square) &&
    !path.includes(square) && canContinue([...path, square], remaining - 1),
  );
}

function canContinue(path, remaining) {
  return remaining === 0 || legalSteps(path, remaining).length > 0;
}

export function coordinate(square) {
  return String.fromCharCode(65 + square % SIZE) + (Math.floor(square / SIZE) + 1);
}

export function points(player) {
  return player.ones + player.bases * 5;
}
