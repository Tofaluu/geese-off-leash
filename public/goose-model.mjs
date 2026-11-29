// An original Canada goose miniature. Ellipsoid meshes are projected and
// lit in Canvas so the pieces can turn in 3D without a WebGL dependency.
const TAU = 2 * Math.PI;
const angles = 16;
const size = 144;
const miniature = [];
const renders = new Map();

function face(mesh, color, a, b, c) {
  const ab = b.map((value, i) => value - a[i]);
  const ac = c.map((value, i) => value - a[i]);
  const normal = [
    ab[1] * ac[2] - ab[2] * ac[1],
    ab[2] * ac[0] - ab[0] * ac[2],
    ab[0] * ac[1] - ab[1] * ac[0],
  ];
  const length = Math.hypot(...normal);
  if (length > 1e-7) mesh.push({ color, vertices: [a, b, c], normal: normal.map((value) => value / length) });
}

function ellipsoid(mesh, color, [cx, cy, cz], [rx, ry, rz], tilt = 0) {
  const latitudes = 8;
  const meridians = 14;
  const cos = Math.cos(tilt);
  const sin = Math.sin(tilt);
  const point = (row, col) => {
    const latitude = Math.PI * (row / latitudes - .5);
    const longitude = TAU * col / meridians;
    const x = rx * Math.cos(latitude) * Math.cos(longitude);
    const y = ry * Math.sin(latitude);
    const z = rz * Math.cos(latitude) * Math.sin(longitude);
    return [cx + x * cos - y * sin, cy + y * cos + x * sin, cz + z];
  };
  for (let row = 0; row < latitudes; row++) {
    for (let col = 0; col < meridians; col++) {
      const a = point(row, col);
      const b = point(row + 1, col);
      const c = point(row + 1, col + 1);
      const d = point(row, col + 1);
      face(mesh, color, a, b, c);
      face(mesh, color, a, c, d);
    }
  }
}

const coat = [48, 52, 45];
const wing = [129, 112, 86];
const cream = [237, 225, 194];
ellipsoid(miniature, wing, [-.82, .76, 0], [.39, .12, .25], .22);
ellipsoid(miniature, [169, 145, 112], [-.28, .73, 0], [.73, .43, .43]);
ellipsoid(miniature, cream, [.12, .72, 0], [.38, .44, .36], -.24);
ellipsoid(miniature, coat, [.36, 1.14, 0], [.205, .52, .22], -.36);
ellipsoid(miniature, coat, [.48, 1.46, 0], [.17, .36, .17], -.16);
ellipsoid(miniature, coat, [.64, 1.78, 0], [.29, .215, .22], -.12);
ellipsoid(miniature, [53, 55, 46], [.94, 1.735, 0], [.245, .095, .12], -.11);
for (const side of [-1, 1]) {
  ellipsoid(miniature, wing, [-.39, .76, side * .30], [.54, .25, .17], .15);
  ellipsoid(miniature, [100, 83, 67], [-.57, .70, side * .398], [.37, .10, .078], .19);
  ellipsoid(miniature, cream, [.64, 1.705, side * .165], [.18, .095, .072], .20);
  ellipsoid(miniature, [26, 30, 27], [.747, 1.842, side * .181], [.047, .047, .038]);
  ellipsoid(miniature, [253, 243, 212], [.755, 1.857, side * .214], [.016, .016, .012]);
  ellipsoid(miniature, [85, 71, 52], [-.16, .33, side * .22], [.067, .24, .069], .14);
  ellipsoid(miniature, [91, 71, 49], [-.03, .15, side * .22], [.205, .055, .11]);
}

function render(angle, color) {
  const source = document.createElement('canvas');
  source.width = source.height = size;
  const ctx = source.getContext('2d');
  if (!ctx) return null;
  const baseColor = color.match(/\w\w/g).map((pair) => Number.parseInt(pair, 16));
  const base = [];
  ellipsoid(base, baseColor, [0, .045, 0], [.895, .085, .66]);
  const yaw = angle * TAU / angles;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const pitch = .42;
  const up = Math.cos(pitch);
  const depth = Math.sin(pitch);
  const rotate = ([x, y, z]) => [x * cos + z * sin, y, -x * sin + z * cos];
  const project = (vertex) => {
    const [x, y, z] = rotate(vertex);
    return [size * .5 + x * 51, size * .86 - (y * up - z * depth) * 51, y * depth + z * up];
  };

  ctx.fillStyle = '#28392242';
  ctx.beginPath();
  ctx.ellipse(size / 2 + 2, size * .884, 49, 8, 0, 0, TAU);
  ctx.fill();
  const visible = [];
  for (const triangle of [...base, ...miniature]) {
    const [x, y, z] = rotate(triangle.normal);
    if (y * depth + z * up <= 0) continue;
    const vertices = triangle.vertices.map(project);
    const light = .66 + .42 * Math.max(0, -.42 * x + .79 * y + .44 * z);
    const fill = triangle.color.map((component) => Math.min(255, Math.round(component * light))).join(',');
    visible.push({ vertices, depth: vertices.reduce((sum, vertex) => sum + vertex[2], 0), fill: 'rgb(' + fill + ')' });
  }
  visible.sort((a, b) => a.depth - b.depth);
  ctx.lineWidth = .55;
  ctx.lineJoin = 'round';
  for (const { vertices, fill } of visible) {
    ctx.beginPath();
    ctx.moveTo(vertices[0][0], vertices[0][1]);
    ctx.lineTo(vertices[1][0], vertices[1][1]);
    ctx.lineTo(vertices[2][0], vertices[2][1]);
    ctx.closePath();
    ctx.fillStyle = ctx.strokeStyle = fill;
    ctx.fill();
    ctx.stroke();
  }
  return source;
}

export function paintGoose(canvas, angle, color) {
  const frame = (Math.round(angle * angles / TAU) % angles + angles) % angles;
  const key = frame + ':' + color;
  if (!renders.has(key)) renders.set(key, render(frame, color));
  const source = renders.get(key);
  const ctx = canvas.getContext('2d');
  if (!source || !ctx) return false;
  canvas.width = canvas.height = size;
  ctx.drawImage(source, 0, 0);
  return true;
}
