/** The chess set as triangles. One unit is one square; y is up; pieces stand on y = 0. */
export type Mesh = { position: number[]; normal: number[]; index: number[] };
type P2 = [number, number];

export const PIECE_TYPES = ["p", "n", "b", "r", "q", "k"] as const;
export type PieceType = (typeof PIECE_TYPES)[number];
/** Used to work out which piece a click lands on */
export const HEIGHT: Record<PieceType, number> = { p: 0.84, n: 1.2, b: 1.26, r: 1.0, q: 1.44, k: 1.62 };

const empty = (): Mesh => ({ position: [], normal: [], index: [] });
const norm = (v: number[]) => {
  const l = Math.hypot(...v) || 1;
  return v.map((x) => x / l);
};

function join(...meshes: Mesh[]): Mesh {
  const out = empty();
  for (const m of meshes) {
    const start = out.position.length / 3;
    for (const x of m.position) out.position.push(x);
    for (const x of m.normal) out.normal.push(x);
    for (const i of m.index) out.index.push(i + start);
  }
  return out;
}

function move(m: Mesh, dx: number, dy: number, dz: number): Mesh {
  const d = [dx, dy, dz];
  return { ...m, position: m.position.map((v, i) => v + d[i % 3]!) };
}

/** A smooth curve through the points (Catmull-Rom). */
function curve(points: P2[], steps = 6, closed = false): P2[] {
  const n = points.length;
  const at = (i: number) => (closed ? points[(i + n) % n]! : points[Math.max(0, Math.min(n - 1, i))]!);
  const out: P2[] = [];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      out.push([0, 1].map((k) =>
        0.5 * (2 * b[k]! + (c[k]! - a[k]!) * t + (2 * a[k]! - 5 * b[k]! + 4 * c[k]! - d[k]!) * t * t +
          (3 * b[k]! - a[k]! - 3 * c[k]! + d[k]!) * t ** 3)) as P2);
    }
  }
  if (!closed) out.push(points[n - 1]!);
  return out;
}

/** Turned on a lathe: each section is a smooth profile of [radius, height]; edges between sections stay crisp. */
function lathe(sections: P2[][], around = 56): Mesh {
  const m = empty();
  for (const section of sections) {
    const line = curve(section);
    const start = m.position.length / 3;
    line.forEach(([r, y], i) => {
      const a = line[Math.max(0, i - 1)]!, b = line[Math.min(line.length - 1, i + 1)]!;
      const [nr, ny] = norm([b[1] - a[1], a[0] - b[0]]) as P2;
      for (let j = 0; j <= around; j++) {
        const t = (j / around) * Math.PI * 2;
        m.position.push(Math.max(0, r) * Math.cos(t), y, Math.max(0, r) * Math.sin(t));
        m.normal.push(nr * Math.cos(t), ny, nr * Math.sin(t));
      }
    });
    for (let i = 0; i < line.length - 1; i++)
      for (let j = 0; j < around; j++) {
        const a = start + i * (around + 1) + j, b = a + around + 1;
        m.index.push(a, b, a + 1, b, b + 1, a + 1);
      }
  }
  return m;
}

function ball(r: number, y: number, x = 0, z = 0, around = 24): Mesh {
  const m = empty();
  const rings = around / 2;
  for (let i = 0; i <= rings; i++)
    for (let j = 0; j <= around; j++) {
      const p = (i / rings) * Math.PI, t = (j / around) * Math.PI * 2;
      const n = [Math.sin(p) * Math.cos(t), -Math.cos(p), Math.sin(p) * Math.sin(t)];
      m.position.push(x + r * n[0]!, y + r * n[1]!, z + r * n[2]!);
      m.normal.push(...n);
    }
  for (let i = 0; i < rings; i++)
    for (let j = 0; j < around; j++) {
      const a = i * (around + 1) + j, b = a + around + 1;
      m.index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  return m;
}

/** Cut a flat outline into triangles (ear clipping). The outline runs counterclockwise. */
function triangulate(p: P2[]): number[] {
  const cross = (a: P2, b: P2, c: P2) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const left = p.map((_, i) => i);
  const out: number[] = [];
  let tries = 0;
  while (left.length > 2 && tries < left.length) {
    const [a, b, c] = [left.at(-1)!, left[0]!, left[1]!];
    const ear = cross(p[a]!, p[b]!, p[c]!) > 1e-12 &&
      !left.some((i) => i !== a && i !== b && i !== c &&
        cross(p[a]!, p[b]!, p[i]!) >= 0 && cross(p[b]!, p[c]!, p[i]!) >= 0 && cross(p[c]!, p[a]!, p[i]!) >= 0);
    if (ear) {
      out.push(a, b, c);
      left.shift();
      tries = 0;
    } else {
      left.push(left.shift()!);
      tries++;
    }
  }
  return out;
}

/** A flat outline given thickness, with rounded edges. Lies in x/y, thickness along z. */
function slab(outline: P2[], half: number, round: number, steps = 6): Mesh {
  const n = outline.length;
  const normals = outline.map((_, i) => {
    const a = outline[(i + n - 1) % n]!, b = outline[(i + 1) % n]!;
    return norm([b[1] - a[1], a[0] - b[0]]) as P2;
  });
  const m = empty();
  const rings: { inset: number; z: number; out: number; up: number }[] = [];
  for (const side of [-1, 1])
    for (let s = 0; s <= steps; s++) {
      const a = ((side < 0 ? steps - s : s) / steps) * (Math.PI / 2);
      rings.push({ inset: round * (1 - Math.cos(a)), z: side * (half - round + round * Math.sin(a)), out: Math.cos(a), up: side * Math.sin(a) });
    }
  for (const r of rings)
    outline.forEach(([x, y], i) => {
      const [nx, ny] = normals[i]!;
      m.position.push(x - nx * r.inset, y - ny * r.inset, r.z);
      m.normal.push(nx * r.out, ny * r.out, r.up);
    });
  for (let k = 0; k < rings.length - 1; k++)
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, a = k * n;
      m.index.push(a + i, a + j, a + n + i, a + j, a + n + j, a + n + i);
    }
  for (const [ring, up] of [[0, -1], [rings.length - 1, 1]] as const) {
    const start = m.position.length / 3;
    const flat = outline.map((_, i) => m.position.slice((ring * n + i) * 3, (ring * n + i) * 3 + 2) as P2);
    for (const [x, y] of flat) {
      m.position.push(x, y, rings[ring]!.z);
      m.normal.push(0, 0, up);
    }
    const tri = triangulate(flat);
    for (let i = 0; i < tri.length; i += 3)
      m.index.push(...(up > 0 ? [tri[i]!, tri[i + 1]!, tri[i + 2]!] : [tri[i]!, tri[i + 2]!, tri[i + 1]!]).map((q) => q + start));
  }
  return m;
}

const box = (w: number, h: number): P2[] => [[-w, -h], [w, -h], [w, h], [-w, h]];

/** The foot every piece shares */
const foot = (r: number): P2[][] => [
  [[0, 0], [r, 0]],
  [[r, 0], [r + 0.012, 0.03], [r + 0.012, 0.075], [r - 0.02, 0.115]],
  [[r - 0.02, 0.115], [r - 0.06, 0.13]],
];
const collar = (y: number, inner: number, r: number): P2[][] => [
  [[inner, y], [r - 0.02, y + 0.005], [r, y + 0.03], [r - 0.03, y + 0.055], [inner, y + 0.07]],
];

function pawn(): Mesh {
  return join(
    lathe([...foot(0.31), [[0.25, 0.13], [0.185, 0.22], [0.13, 0.36], [0.11, 0.5]], ...collar(0.49, 0.1, 0.2)]),
    ball(0.17, 0.68, 0, 0, 36),
  );
}

function rook(): Mesh {
  const wall = join(...Array.from({ length: 6 }, (_, k) => {
    const [from, to] = [(k + 0.16) / 6, (k + 0.84) / 6].map((t) => t * Math.PI * 2) as P2;
    const arc = (r: number, rev: boolean) =>
      Array.from({ length: 9 }, (_, i) => {
        const t = rev ? to + (from - to) * (i / 8) : from + (to - from) * (i / 8);
        return [r * Math.cos(t), r * Math.sin(t)] as P2;
      });
    const s = slab([...arc(0.295, false), ...arc(0.185, true)], 0.07, 0.012, 2);
    // Lying down to standing up
    const flip = (v: number[]) => v.map((_, i) => (i % 3 === 1 ? v[i + 1]! : i % 3 === 2 ? -v[i - 1]! : v[i]!));
    return move({ position: flip(s.position), normal: flip(s.normal), index: s.index }, 0, 0.94, 0);
  }));
  return join(
    lathe([
      ...foot(0.35),
      [[0.29, 0.13], [0.24, 0.24], [0.21, 0.42], [0.205, 0.62]],
      [[0.205, 0.62], [0.23, 0.68], [0.285, 0.73], [0.298, 0.76]],
      [[0.298, 0.76], [0.298, 0.88]],
      [[0.298, 0.88], [0, 0.88]],
    ]),
    wall,
  );
}

function bishop(): Mesh {
  return join(
    lathe([
      ...foot(0.33),
      [[0.27, 0.13], [0.19, 0.25], [0.13, 0.46], [0.108, 0.68]],
      ...collar(0.67, 0.1, 0.195),
      [[0.1, 0.74], [0.165, 0.82], [0.182, 0.91], [0.15, 1.02], [0.085, 1.12], [0.03, 1.17], [0, 1.18]],
    ]),
    ball(0.05, 1.2),
  );
}

function queen(): Mesh {
  const points = Array.from({ length: 9 }, (_, k) => {
    const t = (k / 9) * Math.PI * 2;
    return ball(0.048, 1.285, 0.225 * Math.cos(t), 0.225 * Math.sin(t), 14);
  });
  return join(
    lathe([
      ...foot(0.37),
      [[0.31, 0.13], [0.22, 0.27], [0.15, 0.55], [0.125, 0.9]],
      ...collar(0.89, 0.12, 0.225),
      [[0.12, 0.96], [0.14, 1.04], [0.19, 1.17], [0.255, 1.28]],
      [[0.255, 1.28], [0.19, 1.265], [0.17, 1.24]],
      [[0.17, 1.24], [0.14, 1.31], [0.07, 1.355], [0, 1.365]],
    ]),
    ball(0.058, 1.4),
    ...points,
  );
}

function king(): Mesh {
  return join(
    lathe([
      ...foot(0.37),
      [[0.31, 0.13], [0.225, 0.27], [0.16, 0.56], [0.135, 0.94]],
      ...collar(0.93, 0.13, 0.235),
      [[0.13, 1.0], [0.15, 1.08], [0.2, 1.22], [0.23, 1.29]],
      [[0.23, 1.29], [0.215, 1.325], [0.12, 1.37], [0, 1.385]],
    ]),
    move(slab(box(0.042, 0.135), 0.042, 0.014, 3), 0, 1.485, 0),
    move(slab(box(0.115, 0.042), 0.04, 0.014, 3), 0, 1.51, 0),
  );
}

/** Signed distance from a point to an outline: positive inside. */
function inside(outline: P2[], x: number, y: number): number {
  let best = Infinity, within = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [ax, ay] = outline[j]!, [bx, by] = outline[i]!;
    const [ex, ey] = [bx - ax, by - ay];
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1)));
    best = Math.min(best, Math.hypot(x - ax - t * ex, y - ay - t * ey));
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) within = !within;
  }
  return within ? best : -best;
}

/** The knight is modelled like clay: an outline puffed up to a rounded, two-sided form. */
function knight(): Mesh {
  const outline = curve([
    [0.25, 0.1], [0.285, 0.32], [0.29, 0.56], [0.245, 0.8], [0.15, 0.99], [0.06, 1.07], [0.035, 1.19], [-0.045, 1.09],
    [-0.14, 1.0], [-0.235, 0.86], [-0.355, 0.7], [-0.385, 0.6], [-0.335, 0.525], [-0.235, 0.55], [-0.14, 0.615],
    [-0.075, 0.6], [-0.1, 0.5], [-0.18, 0.37], [-0.225, 0.24], [-0.24, 0.1],
  ], 6, true);
  const step = 0.0125, nx = 58, ny = 92, x0 = -0.41, y0 = 0.075;
  const at = (i: number, j: number): P2 => [x0 + i * step, y0 + j * step];
  const dist = Array.from({ length: (nx + 1) * (ny + 1) }, (_, k) => inside(outline, ...at(k % (nx + 1), Math.floor(k / (nx + 1)))));
  // Rounded depth, smoothed so the middle has no ridge
  let depth = dist.map((d) => {
    const t = Math.min(1, Math.max(0, d / 0.17));
    return t * (2 - t);
  });
  for (let pass = 0; pass < 5; pass++)
    depth = depth.map((v, k) => {
      const i = k % (nx + 1), j = Math.floor(k / (nx + 1));
      if (dist[k]! <= 0 || !i || !j || i === nx || j === ny) return v;
      return (v * 2 + depth[k - 1]! + depth[k + 1]! + depth[k - nx - 1]! + depth[k + nx + 1]!) / 6;
    });
  const thick = (x: number, y: number, v: number) => {
    // Broad chest, slim muzzle, a groove for the mane and a hollow for the eye
    let half = 0.215 - 0.1 * Math.max(0, y - 0.3) - 0.1 * Math.max(0, -x - 0.12);
    half -= 0.02 * Math.exp(-(((x - 0.165 + 0.35 * Math.max(0, y - 0.75)) / 0.018) ** 2)) * Math.min(1, Math.max(0, y - 0.3) * 6);
    half -= 0.035 * Math.exp(-(((x + 0.11) ** 2 + (y - 0.86) ** 2) / 0.0011));
    return half * Math.sqrt(Math.max(0, v));
  };
  const m = empty();
  for (const side of [1, -1]) {
    const ids = new Map<string, number>();
    const add = (key: string, x: number, y: number, v: number) => {
      if (!ids.has(key)) {
        ids.set(key, m.position.length / 3);
        m.position.push(x, y, side * thick(x, y, v));
        m.normal.push(0, 0, 0);
      }
      return ids.get(key)!;
    };
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++)
        for (const tri of [[[i, j], [i + 1, j], [i, j + 1]], [[i + 1, j], [i + 1, j + 1], [i, j + 1]]] as P2[][]) {
          // Trim each triangle where the outline crosses it
          const shape: number[] = [];
          for (let e = 0; e < 3; e++) {
            const a = tri[e]!, b = tri[(e + 1) % 3]!;
            const ka = a[1] * (nx + 1) + a[0], kb = b[1] * (nx + 1) + b[0];
            const da = dist[ka]!, db = dist[kb]!;
            if (da > 0) shape.push(add(`${ka}`, ...at(...a), depth[ka]!));
            if (da > 0 !== db > 0) {
              const t = da / (da - db), [ax, ay] = at(...a), [bx, by] = at(...b);
              shape.push(add(`${Math.min(ka, kb)}-${Math.max(ka, kb)}`, ax + (bx - ax) * t, ay + (by - ay) * t, 0));
            }
          }
          for (let e = 1; e + 1 < shape.length; e++)
            m.index.push(...(side > 0 ? [shape[0]!, shape[e]!, shape[e + 1]!] : [shape[0]!, shape[e + 1]!, shape[e]!]));
        }
  }
  // Normals from the finished surface; both halves share them along the rim
  const rim = new Map<string, number[]>();
  const P = m.position, N = m.normal;
  const key = (a: number) => `${P[a * 3]!.toFixed(5)},${P[a * 3 + 1]!.toFixed(5)},${P[a * 3 + 2]!.toFixed(5)}`;
  for (let t = 0; t < m.index.length; t += 3) {
    const [a, b, c] = [m.index[t]!, m.index[t + 1]!, m.index[t + 2]!];
    const e = [0, 1, 2].map((k) => P[b * 3 + k]! - P[a * 3 + k]!), f = [0, 1, 2].map((k) => P[c * 3 + k]! - P[a * 3 + k]!);
    const n = [e[1]! * f[2]! - e[2]! * f[1]!, e[2]! * f[0]! - e[0]! * f[2]!, e[0]! * f[1]! - e[1]! * f[0]!];
    for (const v of [a, b, c]) {
      const s = rim.get(key(v)) ?? [0, 0, 0];
      rim.set(key(v), s.map((q, k) => q + n[k]!));
    }
  }
  for (let v = 0; v < P.length / 3; v++) {
    const n = rim.get(key(v)) ?? [0, 1, 0];
    const l = Math.hypot(...n);
    [N[v * 3], N[v * 3 + 1], N[v * 3 + 2]] = l > 1e-12 ? n.map((q) => q / l) as [number, number, number] : [0, 1, 0];
  }
  return join(lathe([...foot(0.34), [[0.28, 0.13], [0.24, 0.155], [0, 0.17]]]), m);
}

/** The board: a stone slab with soft corners, its top at y = 0. */
export function boardSlab(half: number, depth: number): Mesh {
  const r = 0.16;
  const outline: P2[] = [];
  for (const [cx, cy, a0] of [[1, -1, -90], [1, 1, 0], [-1, 1, 90], [-1, -1, 180]] as const)
    for (let i = 0; i <= 8; i++) {
      const a = ((a0 + (i / 8) * 90) * Math.PI) / 180;
      outline.push([cx * (half - r) + r * Math.cos(a), cy * (half - r) + r * Math.sin(a)]);
    }
  const s = slab(outline, depth / 2, 0.05, 5);
  const flip = (v: number[]) => v.map((_, i) => (i % 3 === 1 ? v[i + 1]! : i % 3 === 2 ? -v[i - 1]! : v[i]!));
  return move({ position: flip(s.position), normal: flip(s.normal), index: s.index }, 0, -depth / 2, 0);
}

export const buildPieces = (): Record<PieceType, Mesh> =>
  ({ p: pawn(), n: knight(), b: bishop(), r: rook(), q: queen(), k: king() });
