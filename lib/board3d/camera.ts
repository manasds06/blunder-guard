/**
 * Where the board sits on screen. Pure arithmetic, so the page can lay out the
 * clickable squares on the server, before anything is drawn.
 */
export type Vec = [number, number, number];
export type Mat = number[]; // 4x4, column by column

/** Edge of the slab, from the middle; the squares end at 4 */
export const HALF = 4.3;
export const DEPTH = 0.26;
/** Canvas beyond the board on each side, as a share of the board's width: room for tall pieces and long shadows */
export const BLEED = 0.2;

const TILT = (35 * Math.PI) / 180; // from straight overhead
const DISTANCE = 26;

export const mul = (a: Mat, b: Mat): Mat =>
  Array.from({ length: 16 }, (_, i) => {
    const c = Math.floor(i / 4), r = i % 4;
    return a[r]! * b[c * 4]! + a[4 + r]! * b[c * 4 + 1]! + a[8 + r]! * b[c * 4 + 2]! + a[12 + r]! * b[c * 4 + 3]!;
  });
export const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const unit = (a: Vec): Vec => {
  const l = Math.hypot(...a);
  return [a[0] / l, a[1] / l, a[2] / l];
};

export function lookAt(eye: Vec, target: Vec, up: Vec): Mat {
  const z = unit(sub(eye, target)), x = unit(cross(up, z)), y = cross(z, x);
  return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1];
}

export const EYE: Vec = [0, DISTANCE * Math.cos(TILT), DISTANCE * Math.sin(TILT)];
const NEAR = 10, FAR = 60;
const VIEW = mul(
  [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, (FAR + NEAR) / (NEAR - FAR), -1, 0, 0, (2 * FAR * NEAR) / (NEAR - FAR), 0],
  lookAt(EYE, [0, 0, 0], [0, 0, -1]),
);

function through(m: Mat, [x, y, z]: Vec): [number, number] {
  const w = m[3]! * x + m[7]! * y + m[11]! * z + m[15]!;
  return [(m[0]! * x + m[4]! * y + m[8]! * z + m[12]!) / w, (m[1]! * x + m[5]! * y + m[9]! * z + m[13]!) / w];
}

const near = through(VIEW, [HALF, 0, HALF]), far = through(VIEW, [HALF, 0, -HALF]);
const WIDTH = 2 * near[0], TALL = far[1] - near[1], MIDDLE = (far[1] + near[1]) / 2;
/** Width over height of the box the board fills */
export const ASPECT = WIDTH / TALL;

/** View and projection for a canvas that reaches BLEED beyond the board's box on every side. */
export const CAMERA: Mat = (() => {
  const sx = 2 / (WIDTH * (1 + 2 * BLEED));
  const sy = 2 / (TALL + 2 * BLEED * WIDTH);
  return mul([sx, 0, 0, 0, 0, sy, 0, 0, 0, 0, 1, 0, 0, -MIDDLE * sy, 0, 1], VIEW);
})();

/** A point in the scene, as fractions of the board's box: 0,0 is top left. */
export function toBox(p: Vec): [number, number] {
  const [x, y] = through(VIEW, p);
  return [x / WIDTH + 0.5, 0.5 - (y - MIDDLE) / TALL];
}

/** The line of sight through a point of the board's box. */
export function sightLine(fx: number, fy: number): Vec {
  // On the plane y = 0 the picture is x/w, y/w with w linear in z; solve for that point
  const px = (fx - 0.5) * WIDTH, py = (0.5 - fy) * TALL + MIDDLE;
  const a = VIEW;
  const z = (py * a[15]! - a[13]!) / (a[9]! - py * a[11]!);
  const x = (px * (a[11]! * z + a[15]!) - a[12]!) / a[0]!;
  return unit(sub([x, 0, z], EYE));
}

/** Where the line of sight meets height y. */
export function meet(dir: Vec, y: number): [number, number] {
  const t = (y - EYE[1]) / dir[1];
  return [EYE[0] + dir[0] * t, EYE[2] + dir[2] * t];
}

const FILES = "abcdefgh";
/** Middle of a square; `flip` shows the board from Black's side. */
export function squareCenter(square: string, flip: boolean): [number, number] {
  const x = FILES.indexOf(square[0]!) - 3.5, z = 4.5 - Number(square[1]);
  return flip ? [-x, -z] : [x, z];
}
export function squareAt(x: number, z: number, flip: boolean): string | null {
  if (flip) [x, z] = [-x, -z];
  const f = Math.floor(x + 4), r = Math.floor(4 - z);
  return f >= 0 && f < 8 && r >= 0 && r < 8 ? `${FILES[f]}${r + 1}` : null;
}
