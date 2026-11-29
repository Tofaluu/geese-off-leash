export const SIZE = 9;
const STARTS = [0, 80, 8, 72];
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

function gridAdjacent(a, b) {
  return Math.abs(a % SIZE - b % SIZE) + Math.abs(Math.floor(a / SIZE) - Math.floor(b / SIZE)) === 1;
}

// Map positions are measured on a 1000 × 820 playfield. Each line of the
// network describes a connected walk, with intersections sharing a space ID.
const trailPositions = {
  0: [85, 100], 1: [226, 86], 20: [376, 125], 3: [508, 75],
  4: [646, 111], 5: [785, 86], 8: [915, 130],
  9: [100, 242], 10: [245, 219], 11: [370, 274], 12: [495, 224],
  13: [631, 248], 14: [749, 196], 17: [912, 254],
  18: [58, 382], 19: [211, 375], 21: [350, 418], 40: [516, 388],
  23: [668, 384], 24: [814, 347], 35: [936, 433],
  27: [106, 530], 28: [252, 520], 29: [386, 551], 30: [533, 540],
  31: [702, 504], 44: [863, 552], 36: [78, 664], 57: [203, 619],
  46: [763, 641], 53: [919, 669],
  72: [157, 748], 56: [310, 695], 63: [438, 745], 60: [588, 667],
  70: [691, 744], 80: [840, 750],
};

const walks = [
  [0, 1, 20, 3, 4, 5, 8, 17, 24, 35, 44, 53, 80, 70, 60, 63, 56, 72, 36, 27, 18, 9, 0],
  [1, 10, 11, 12, 13, 14, 17], [9, 10], [20, 11], [3, 12], [5, 14],
  [18, 19, 21, 40, 23, 24], [11, 21], [13, 23],
  [27, 28, 29, 30, 31, 44], [19, 28, 56], [40, 30, 60], [23, 31, 46, 53],
  [28, 57], [46, 70],
];

const trailSpaces = Object.entries(trailPositions).map(([id, [x, y]]) => ({ id: Number(id), x, y }));
const trailEdges = walks.flatMap((walk) => walk.slice(1).map((id, index) => [walk[index], id]));
const trailNeighbors = new Map(trailSpaces.map(({ id }) => [id, []]));
for (const [a, b] of trailEdges) {
  trailNeighbors.get(a).push(b);
  trailNeighbors.get(b).push(a);
}

const trails = {
  kind: 'trails', starts: STARTS, width: 1000, height: 820, spaces: trailSpaces, edges: trailEdges,
  neighbors: (id) => trailNeighbors.get(id) || [],
  label: (id) => LANDMARKS.find((site) => site.square === id)?.short ||
    'Path space ' + (trailSpaces.findIndex((space) => space.id === id) + 1),
};

const grid = {
  kind: 'grid', starts: STARTS,
  spaces: Array.from({ length: SIZE * SIZE }, (_, id) => ({ id })),
  neighbors: (id) => [id - SIZE, id - 1, id + 1, id + SIZE].filter((next) =>
    next >= 0 && next < SIZE * SIZE && gridAdjacent(id, next)),
  label: (id) => String.fromCharCode(65 + id % SIZE) + (Math.floor(id / SIZE) + 1),
};

export function layoutFor(kind) {
  return kind === 'trails' ? trails : grid;
}

export function legalSteps(path, remaining, layout) {
  const from = path.at(-1);
  if (remaining < 1) return [];
  return layout.neighbors(from).filter((square) =>
    !path.includes(square) && canContinue([...path, square], remaining - 1, layout),
  );
}

function canContinue(path, remaining, layout) {
  return remaining === 0 || legalSteps(path, remaining, layout).length > 0;
}

export function points(player) {
  return player.ones + player.bases * 5;
}
