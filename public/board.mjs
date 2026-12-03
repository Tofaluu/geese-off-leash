export const SIZE = 9;
export const DEFAULT_LAYOUT = 'campus-shortcut';
const STARTS = [0, 80, 8, 72];
export const ATTACK_FACES = [-1, 0, 1, 1, 2, 3];
const finalTowerTopFirst = [5, 1, 5, 1, 5, 1, 5, 1, 5, 5, 5, 5];
export const LANDMARKS = [
  { square: 20, name: 'Dana Porter Library', short: 'Library', capacity: 5 },
  { square: 24, name: 'Math & Computer Building', short: 'Math', capacity: 5 },
  { square: 56, name: 'Student Life Centre', short: 'SLC', capacity: 5 },
  { square: 60, name: 'Engineering 7', short: 'E7', capacity: 5 },
  { square: 40, name: 'Davis Centre', short: 'Davis', capacity: finalTowerTopFirst.length, stackTopFirst: finalTowerTopFirst },
];

export function makeLandmarks() {
  return LANDMARKS.map((site, index) => ({
    ...site,
    blocks: index === 4 ? [] : blocksFor(site.capacity),
    locked: index === 4,
  }));
}

export function standingLandmarkAt(landmarks, square) {
  return landmarks.find((site) => site.square === square && site.blocks.length);
}

export function blocksFor(capacity, redBlocks = 1) {
  return [...Array(redBlocks).fill(5), ...Array(capacity - redBlocks).fill(1)];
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

const crossroadsPositions = {
  0: [94, 133], 1: [204, 247], 72: [95, 675], 27: [227, 555],
  56: [413, 609], 20: [383, 238], 11: [512, 165], 3: [433, 63],
  8: [908, 110], 17: [817, 256], 24: [644, 225], 80: [902, 671],
  31: [790, 549], 60: [640, 603], 40: [510, 416],
  21: [324, 405], 23: [705, 383], 30: [525, 684],
};

const crossroadsWalks = [
  [0, 1, 21, 27, 72], [8, 17, 23, 31, 80],
  [21, 20, 11, 24, 23], [21, 56, 30, 60, 23],
  [21, 40, 23], [40, 30], [11, 3],
];

function makeTrailLayout(positions, routes) {
  const spaces = Object.entries(positions).map(([id, [x, y]]) => ({ id: Number(id), x, y }));
  const edges = routes.flatMap((route) => route.slice(1).map((id, index) => [route[index], id]));
  const neighbors = new Map(spaces.map(({ id }) => [id, []]));
  for (const [a, b] of edges) {
    neighbors.get(a).push(b);
    neighbors.get(b).push(a);
  }
  return {
    kind: 'trails', starts: STARTS, width: 1000, height: 820, spaces, edges,
    neighbors: (id) => neighbors.get(id) || [],
    label: (id) => LANDMARKS.find((site) => site.square === id)?.short ||
      'Path space ' + (spaces.findIndex((space) => space.id === id) + 1),
  };
}

const trails = makeTrailLayout(trailPositions, walks);
const crossroads = makeTrailLayout(crossroadsPositions, crossroadsWalks);
const campusPositions = { ...crossroadsPositions, 12: [590, 66], 38: [438, 759] };
const campusWalks = [...crossroadsWalks, [11, 12], [30, 38, 56]];
const campusSpurs = makeTrailLayout(campusPositions, campusWalks);
const campusShortcut = makeTrailLayout(campusPositions, [...campusWalks, [38, 27]]);

const grid = {
  kind: 'grid', starts: STARTS,
  spaces: Array.from({ length: SIZE * SIZE }, (_, id) => ({ id })),
  neighbors: (id) => [id - SIZE, id - 1, id + 1, id + SIZE].filter((next) =>
    next >= 0 && next < SIZE * SIZE && gridAdjacent(id, next)),
  label: (id) => String.fromCharCode(65 + id % SIZE) + (Math.floor(id / SIZE) + 1),
};

export function layoutFor(kind) {
  if (kind === DEFAULT_LAYOUT) return campusShortcut;
  if (kind === 'campus-spurs') return campusSpurs;
  if (kind === 'crossroads') return crossroads;
  return kind === 'trails' ? trails : grid;
}

export function canStopEarly(layout, square, shove) {
  if (!Number.isInteger(square)) return false;
  return shove ? layout.starts.includes(square) : layout.neighbors(square).length === 1;
}

export function legalSteps(path, remaining, layout, shove = false) {
  const from = path.at(-1);
  if (remaining < 1 || (path.length > 1 && canStopEarly(layout, from, shove))) return [];
  return layout.neighbors(from).filter((square) =>
    !path.includes(square) && (remaining === 1 || canStopEarly(layout, square, shove) ||
      legalSteps([...path, square], remaining - 1, layout, shove).length > 0),
  );
}

export function points(player) {
  return player.ones + player.bases * 5;
}
