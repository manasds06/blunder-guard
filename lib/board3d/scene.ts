/**
 * Draws the chess set, with no 3D library.
 *
 * Every picture is an average of many: each one is lit from a slightly
 * different point of the sun and one random patch of sky, with real shadows.
 * While something moves there are a few samples per frame; at rest they add up
 * for a moment, the shadows become soft and exact, and then drawing stops.
 */
import { CAMERA, DEPTH, EYE, HALF, lookAt, mul, squareCenter, unit, type Vec } from "./camera";
import { PIECE_TYPES, boardSlab, buildPieces, type Mesh, type PieceType } from "./geometry";

const SHADOW = 1024;
const REACH = 7.2; // half the width of the area that can cast shadows
const ENOUGH = 144; // samples in a finished picture
const MOVE_MS = 420;
const SUN_MS = 1600;

const VERTEX = `#version 300 es
layout(location=0) in vec3 p; layout(location=1) in vec3 n;
layout(location=2) in vec4 at; layout(location=3) in vec2 kind;
uniform mat4 camera; invariant gl_Position; out vec3 world, normal, local; flat out float dark;
void main() {
  float c = cos(at.w), s = sin(at.w);
  local = p;
  world = vec3(c*p.x + s*p.z, p.y, c*p.z - s*p.x) + at.xyz;
  normal = vec3(c*n.x + s*n.z, n.y, c*n.z - s*n.x);
  dark = kind.x;
  gl_Position = camera * vec4(world, 1.);
}`;

const FRAGMENT = `#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 world, normal, local; flat in float dark; out vec4 color;
uniform sampler2DShadow sunMap, skyMap;
uniform mat4 sunView, skyView;
uniform vec3 eye, sun, sunColor, skyColor, skyDir;
uniform float mode, flip, wide; // mode: 0 ground, 1 board, 2 piece, 3 bishop
uniform float marks[64];
uniform vec4 arrow;

float seen(sampler2DShadow map, mat4 view, vec3 n, float r) {
  vec4 q = view * vec4(world + n * .022, 1.);
  vec3 c = q.xyz * .5 + .5;
  float z = c.z - .0012, s = 0.;
  s += texture(map, vec3(c.xy + vec2( r, .4*r), z));
  s += texture(map, vec3(c.xy + vec2(-r,-.4*r), z));
  s += texture(map, vec3(c.xy + vec2(-.4*r, r), z));
  s += texture(map, vec3(c.xy + vec2( .4*r,-r), z));
  return s * .25;
}
// A quiet room to reflect: bright above, one tall window beside the sun
vec3 room(vec3 r) {
  vec3 side = normalize(vec3(sun.x, .55, sun.z));
  float window = smoothstep(.80, .93, dot(r, side));
  return skyColor * mix(.22, .8, smoothstep(-.2, .9, r.y)) + sunColor * window * .55;
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y);
}

void main() {
  vec3 n = normalize(normal), v = normalize(eye - world);
  float ndl = max(0., dot(n, sun));
  float direct = ndl > 0. ? seen(sunMap, sunView, n, wide) : 0.;
  float open = dot(n, skyDir) > 0. ? seen(skyMap, skyView, n, .009) : 0.;

  if (mode < .5) { // the page itself is the ground: only its shadow is drawn
    vec3 full = sunColor * sun.y + skyColor;
    vec3 got = sunColor * sun.y * direct + skyColor * open;
    float lit = dot(got, vec3(.3,.5,.2)) / dot(full, vec3(.3,.5,.2));
    float a = 1. - lit;
    color = vec4(vec3(.035,.04,.075) * a, a);
    return;
  }

  vec3 albedo; float gloss, shine;
  if (mode < 1.5) {
    vec2 g = world.xz;
    float grain = noise(g * vec2(3., 11.)) * .5 + noise(g * 34.) * .3 + noise(g * 90.) * .2 - .5;
    vec3 pale = vec3(.70,.70,.68), deep = vec3(.255,.29,.295);
    albedo = pale * 1.02;
    if (max(abs(g.x), abs(g.y)) < 4. && world.y > -.02) {
      vec2 c = floor(g) ; vec2 f = fract(g) - .5;
      float odd = mod(c.x + c.y, 2.);
      albedo = odd > .5 ? deep : pale;
      vec2 o = flip > .5 ? -c - 1. : c;
      int k = int(o.x + 4. + (o.y + 4.) * 8.);
      float m = marks[k];
      vec3 gold = vec3(.93,.66,.16);
      if (m == 1.) albedo = mix(albedo, gold, .5);
      if (m == 2.) albedo = mix(albedo, gold, .88);
      float d = length(f);
      if (m == 3.) albedo = mix(albedo, gold, smoothstep(.155,.14,d));
      if (m == 4.) albedo = mix(albedo, gold, smoothstep(.375,.385,d) * smoothstep(.47,.46,d));
      vec2 e = .5 - abs(f);
      albedo *= mix(.72, 1., smoothstep(.0, .014, min(e.x, e.y))); // fine joints between the stones
    }
    if (arrow.x < 50.) {
      vec2 a = arrow.xy, d = arrow.zw - arrow.xy; float len = length(d); d /= len;
      vec2 q = vec2(dot(g - a, d), abs(dot(g - a, vec2(-d.y, d.x))));
      float shaft = step(.3, q.x) * step(q.x, len - .42) * step(q.y, .085);
      float head = step(len - .42, q.x) * step(q.x, len - .02) * step(q.y, (len - .02 - q.x) * .62);
      if (n.y > .9) albedo = mix(albedo, vec3(.07,.16,.62), max(shaft, head));
    }
    albedo *= 1. + grain * .07;
    gloss = .42; shine = .035;
  } else {
    albedo = dark > .5 ? vec3(.022,.027,.033) : vec3(.92,.895,.84);
    gloss = dark > .5 ? .26 : .34; shine = .045;
    if (mode > 2.5) { // the bishop's cut
      float cut = abs(dot(local - vec3(.07,1.0,.0), normalize(vec3(-.72,.69,0.))));
      if (local.y > .9 && local.y < 1.13 && local.x > -.02) albedo *= smoothstep(.012, .02, cut) * .8 + .2;
    }
  }

  vec3 bounce = vec3(.5,.49,.47) * (sunColor * sun.y * .34 + skyColor * .3) * (.5 - .5 * n.y) * (.35 + .65 * smoothstep(0., .9, world.y));
  vec3 light = sunColor * ndl * direct + skyColor * open + bounce;
  // Pale glaze lets a little light through, so its shaded side stays warm
  if (mode > 1.5 && dark < .5) light += sunColor * .07 * (.5 + .5 * dot(n, sun)) * vec3(1.,.8,.62);
  vec3 c = albedo * light;

  vec3 h = normalize(sun + v); float ndh = max(0., dot(n, h)), a2 = gloss * gloss; a2 *= a2;
  float spec = a2 / (3.1416 * pow(ndh*ndh*(a2-1.)+1., 2.)) * .25;
  float fres = shine + (1. - shine) * pow(1. - max(0., dot(n, v)), 5.) * (1. - gloss);
  c += sunColor * spec * shine * 3. * ndl * direct;
  c += room(reflect(-v, n)) * fres * (mode < 1.5 ? .25 : 1.) * mix(.35, 1., open);
  color = vec4(c, 1.);
}`;

const DEPTH_ONLY = `#version 300 es
precision mediump float; void main() {}`;
const SCREEN = `#version 300 es
void main() { gl_Position = vec4(vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2. - 1., 0., 1.); }`;
const PRESENT = `#version 300 es
precision highp float; uniform sampler2D sum; uniform float count; uniform vec2 size; out vec4 color;
void main() {
  vec4 s = texelFetch(sum, ivec2(gl_FragCoord.xy), 0) / count;
  float a = clamp(s.a, 0., 1.);
  vec3 c = a > .0001 ? s.rgb / a : vec3(0.);
  c = c * (1. + c * .12) / (1. + c * .42);             // gentle shoulder
  c = pow(clamp(c, 0., 1.), vec3(1. / 2.2));
  a = 1. - pow(1. - a, 1. / 2.2);
  vec2 e = min(gl_FragCoord.xy, size - gl_FragCoord.xy) / (size.x * .13);
  a *= smoothstep(0., 1., min(e.x, e.y));               // shadows fade before the canvas ends
  float d = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5;
  a = clamp(a + d / 255. * step(.002, a), 0., 1.);      // no visible steps in soft shadows
  color = vec4(c * a + d / 512. * a, a);
}`;

type Piece = {
  type: PieceType; dark: boolean; square: string;
  x: number; y: number; z: number;
  from: Vec; to: Vec; start: number; gone: boolean;
};
type Shape = { vao: WebGLVertexArrayObject; count: number; instances: WebGLBuffer };

const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Sun and sky for a time of day: 0 is a clear morning, 1 is the last light. */
function daylight(t: number) {
  const high = mix(57, 17, t ** 0.85) * (Math.PI / 180);
  const round = mix(-146, -163, t) * (Math.PI / 180);
  const sun: Vec = [Math.cos(high) * Math.cos(round), Math.sin(high), Math.cos(high) * Math.sin(round)];
  const power = mix(1.18, 2.5, t);
  return {
    sun,
    sunColor: [power, power * mix(0.955, 0.68, t), power * mix(0.88, 0.4, t)] as Vec,
    skyColor: [mix(0.5, 0.36, t), mix(0.55, 0.33, t), mix(0.63, 0.44, t)] as Vec,
  };
}

export class Scene {
  private gl: WebGL2RenderingContext;
  private programs: Record<"main" | "depth" | "present", WebGLProgram>;
  private uniforms = new Map<string, WebGLUniformLocation | null>();
  private shapes = {} as Record<PieceType, Shape>;
  private board: Shape;
  private ground: Shape;
  private maps: { texture: WebGLTexture; target: WebGLFramebuffer }[];
  private sum: { texture: WebGLTexture; target: WebGLFramebuffer; depth: WebGLRenderbuffer } | null = null;
  private pieces: Piece[] = [];
  private flip = false;
  private marks = new Float32Array(64);
  private arrow: number[] = [99, 0, 0, 0];
  private dusk = { now: 0, from: 0, to: 0, start: -1e9 };
  private samples = 0;
  private frame = 0;
  private slow = 0;
  private last = 0;
  private held: Piece | null = null;
  private dead = false;

  /** Null when this browser cannot draw it */
  static create(canvas: HTMLCanvasElement): Scene | null {
    const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: "high-performance" });
    if (!gl || !gl.getExtension("EXT_color_buffer_float")) return null;
    // Adding up samples needs blending on float buffers
    if (!gl.getExtension("EXT_float_blend")) return null;
    try {
      return new Scene(canvas, gl);
    } catch (e) {
      console.warn("3D board unavailable", e);
      return null;
    }
  }

  private constructor(private canvas: HTMLCanvasElement, gl: WebGL2RenderingContext) {
    this.gl = gl;
    const program = (vs: string, fs: string) => {
      const p = gl.createProgram()!;
      for (const [kind, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
        const s = gl.createShader(kind)!;
        gl.shaderSource(s, source);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
        gl.attachShader(p, s);
      }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? "link");
      return p;
    };
    this.programs = { main: program(VERTEX, FRAGMENT), depth: program(VERTEX, DEPTH_ONLY), present: program(SCREEN, PRESENT) };
    const pieces = buildPieces();
    for (const t of PIECE_TYPES) this.shapes[t] = this.upload(pieces[t]);
    this.board = this.upload(boardSlab(HALF, DEPTH));
    const g = 40;
    this.ground = this.upload({
      position: [-g, -DEPTH, -g, g, -DEPTH, -g, g, -DEPTH, g, -g, -DEPTH, g],
      normal: [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], index: [0, 2, 1, 0, 3, 2],
    });
    for (const s of [this.board, this.ground]) this.place(s, [0, 0, 0, 0, 0, 0]);
    this.maps = [0, 1].map(() => {
      const texture = gl.createTexture()!, target = gl.createFramebuffer()!;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW, SHADOW);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, texture, 0);
      return { texture, target };
    });
  }

  private upload(m: Mesh): Shape {
    const gl = this.gl, vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    [m.position, m.normal].forEach((data, i) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 0, 0);
    });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(m.index), gl.STATIC_DRAW);
    const instances = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, instances);
    for (const [i, size, offset] of [[2, 4, 0], [3, 2, 16]] as const) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, 24, offset);
      gl.vertexAttribDivisor(i, 1);
    }
    gl.bindVertexArray(null);
    return { vao, count: m.index.length, instances };
  }

  private place(s: Shape, data: number[]) {
    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, s.instances);
    this.gl.bufferData(this.gl.ARRAY_BUFFER, new Float32Array(data), this.gl.DYNAMIC_DRAW);
  }

  // ——— What to show ———

  setPosition(fen: string, flip: boolean, animate: boolean) {
    const now = performance.now();
    const turned = flip !== this.flip;
    this.flip = flip;
    this.held = null;
    const want = new Map<string, { type: PieceType; dark: boolean }>();
    fen.split(" ")[0]!.split("/").forEach((row, r) => {
      let f = 0;
      for (const ch of row) {
        if (/\d/.test(ch)) f += Number(ch);
        else want.set(`${"abcdefgh"[f++]}${8 - r}`, { type: ch.toLowerCase() as PieceType, dark: ch === ch.toLowerCase() });
      }
    });
    const live = this.pieces.filter((p) => !p.gone);
    const free = new Set(live);
    const chosen: [Piece, string][] = [];
    const take = (p: Piece, square: string) => {
      free.delete(p);
      want.delete(square);
      chosen.push([p, square]);
    };
    // Pieces that stay put first, then the nearest one of the same kind
    for (const p of live) {
      const w = want.get(p.square);
      if (w && w.type === p.type && w.dark === p.dark) take(p, p.square);
    }
    for (const [square, w] of [...want]) {
      const [x, z] = squareCenter(square, flip);
      const same = [...free].filter((p) => p.type === w.type && p.dark === w.dark)
        .sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
      if (same) take(same, square);
    }
    for (const [p, square] of chosen) {
      p.square = square;
      const [x, z] = squareCenter(square, flip);
      this.send(p, [x, 0, z], now);
    }
    for (const p of free) {
      // A captured piece sinks into the board
      p.gone = true;
      this.send(p, [p.x, -2, p.z], now + MOVE_MS * 0.35);
    }
    for (const [square, w] of want) {
      const [x, z] = squareCenter(square, flip);
      const at: Vec = [x, animate ? -2 : 0, z];
      this.pieces.push({ ...w, square, x, y: at[1], z, from: at, to: [x, 0, z], start: now, gone: false });
    }
    if (!animate || turned || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      this.pieces = this.pieces.filter((p) => !p.gone);
      for (const p of this.pieces) [p.x, p.y, p.z] = p.from = p.to;
    }
    this.refresh();
  }

  private send(p: Piece, to: Vec, start: number) {
    if (Math.hypot(p.to[0] - to[0], p.to[1] - to[1], p.to[2] - to[2]) < 1e-6 && this.held !== p && p.y === to[1] && p.x === to[0]) return;
    p.from = [p.x, p.y, p.z];
    p.to = to;
    p.start = start;
  }

  /** 0 is clear morning light, 1 the last of the day. */
  setDusk(to: number, animate: boolean) {
    if (Math.abs(to - this.dusk.to) < 0.004) return;
    const still = !animate || matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.dusk = still ? { now: to, from: to, to, start: -1e9 } : { now: this.dusk.now, from: this.dusk.now, to, start: performance.now() };
    this.refresh();
  }

  /** 1 last move, 2 picked up, 3 can go here, 4 can take here */
  setMarks(marks: Record<string, number>, arrow: { from: string; to: string } | null) {
    this.marks.fill(0);
    for (const [square, m] of Object.entries(marks)) this.marks["abcdefgh".indexOf(square[0]!) + (8 - Number(square[1])) * 8] = m;
    this.arrow = arrow ? [...squareCenter(arrow.from, this.flip), ...squareCenter(arrow.to, this.flip)] : [99, 0, 0, 0];
    this.refresh();
  }

  /** Carry a piece above the board. */
  carry(square: string, x: number, z: number) {
    const p = this.pieces.find((q) => !q.gone && q.square === square);
    if (!p) return;
    this.held = p;
    [p.x, p.z] = [x, z];
    p.y = Math.min(0.42, p.y + 0.09);
    this.refresh();
  }

  /** Set a carried piece down on a square, before anyone has said the move is good. */
  drop(square: string) {
    if (!this.held) return;
    const [x, z] = squareCenter(square, this.flip);
    const p = this.held;
    this.held = null;
    p.from = [p.x, p.y, p.z];
    p.to = [x, 0, z];
    p.start = performance.now() - MOVE_MS * 0.4;
    this.refresh();
  }

  /** Any piece away from its square goes home. */
  settle() {
    const now = performance.now();
    this.held = null;
    for (const p of this.pieces) {
      if (p.gone) continue;
      const [x, z] = squareCenter(p.square, this.flip);
      if (p.to[0] !== x || p.to[2] !== z || p.x !== p.to[0] || p.z !== p.to[2]) {
        if (now - p.start < MOVE_MS && p.to[0] === x && p.to[2] === z) continue;
        this.send(p, [x, 0, z], now);
      }
    }
    this.refresh();
  }

  resize() {
    this.sum = null;
    this.refresh();
  }

  destroy() {
    this.dead = true;
    cancelAnimationFrame(this.frame);
  }

  // ——— Drawing ———

  private refresh() {
    this.samples = 0;
    if (!this.frame && !this.dead) {
      this.last = 0;
      this.frame = requestAnimationFrame(this.draw);
    }
  }

  private uniform(p: "main" | "depth" | "present", name: string) {
    const key = `${p}.${name}`;
    if (!this.uniforms.has(key)) this.uniforms.set(key, this.gl.getUniformLocation(this.programs[p], name));
    return this.uniforms.get(key)!;
  }

  private target() {
    const gl = this.gl;
    const box = this.canvas.getBoundingClientRect();
    const ratio = Math.min(this.slow > 6 ? 1 : 2, devicePixelRatio || 1);
    // offsetWidth ignores any page transform
    const w = Math.max(1, Math.round((this.canvas.offsetWidth || box.width) * ratio));
    const h = Math.max(1, Math.round((this.canvas.offsetHeight || box.height) * ratio));
    if (this.sum && this.canvas.width === w && this.canvas.height === h) return this.sum;
    this.canvas.width = w;
    this.canvas.height = h;
    const old = this.sum;
    if (old) {
      gl.deleteTexture(old.texture);
      gl.deleteFramebuffer(old.target);
      gl.deleteRenderbuffer(old.depth);
    }
    const texture = gl.createTexture()!, target = gl.createFramebuffer()!, depth = gl.createRenderbuffer()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    this.sum = { texture, target, depth };
    return this.sum;
  }

  /** Move everything along; true while something is still moving. */
  private advance(now: number): boolean {
    let busy = this.held !== null;
    for (const p of this.pieces) {
      if (p === this.held) continue;
      const t = Math.max(0, Math.min(1, (now - p.start) / MOVE_MS));
      const e = ease(t), far = Math.hypot(p.to[0] - p.from[0], p.to[2] - p.from[2]);
      p.x = mix(p.from[0], p.to[0], e);
      p.z = mix(p.from[2], p.to[2], e);
      p.y = mix(p.from[1], p.to[1], e) + Math.sin(Math.PI * e) * Math.min(0.5, far * 0.22) * (p.from[1] > 0.1 ? 0.2 : 1);
      if (t < 1) busy = true;
      else p.from = p.to;
    }
    this.pieces = this.pieces.filter((p) => !(p.gone && p.y <= -1.99));
    const d = this.dusk, t = Math.min(1, (now - d.start) / SUN_MS);
    if (d.now !== d.to) {
      d.now = t >= 1 ? d.to : mix(d.from, d.to, ease(t));
      busy = true;
    }
    for (const type of PIECE_TYPES) {
      const all = this.pieces.filter((p) => p.type === type);
      // Knights show their profile, each side's facing the other way
      const data = all.flatMap((p) => [p.x, p.y, p.z, type === "n" ? 0.42 : type === "b" ? -0.9 : 0, Number(p.dark), 0]);
      this.place(this.shapes[type], data);
    }
    return busy;
  }

  private draw = (now: number) => {
    this.frame = 0;
    const gl = this.gl;
    if (this.dead || gl.isContextLost()) return;
    if (this.last && now - this.last > 45) this.slow++;
    this.last = now;
    const sum = this.target();
    if (this.advance(now)) this.samples = 0;
    const batch = this.slow > 6 ? 2 : this.samples === 0 ? 7 : 6;
    for (let i = 0; i < batch; i++) this.sample(sum.target, this.samples++);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.useProgram(this.programs.present);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sum.texture);
    gl.uniform1i(this.uniform("present", "sum"), 0);
    gl.uniform1f(this.uniform("present", "count"), this.samples);
    gl.uniform2f(this.uniform("present", "size"), this.canvas.width, this.canvas.height);
    gl.bindVertexArray(null);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    if (this.samples < ENOUGH) this.frame = requestAnimationFrame(this.draw);
    this.canvas.dataset.settled = String(this.samples >= ENOUGH);
  };

  private shadow(map: number, view: Mat4) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.maps[map]!.target);
    gl.viewport(0, 0, SHADOW, SHADOW);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.programs.depth);
    gl.uniformMatrix4fv(this.uniform("depth", "camera"), false, view);
    this.drawPieces();
    this.drawShape(this.board, 1);
  }

  private drawShape(s: Shape, n: number) {
    if (!n) return;
    this.gl.bindVertexArray(s.vao);
    this.gl.drawElementsInstanced(this.gl.TRIANGLES, s.count, this.gl.UNSIGNED_INT, 0, n);
  }

  private drawPieces(before?: (t: PieceType) => void) {
    for (const t of PIECE_TYPES) {
      before?.(t);
      this.drawShape(this.shapes[t], this.pieces.filter((p) => p.type === t).length);
    }
  }

  private sample(target: WebGLFramebuffer, i: number) {
    const gl = this.gl;
    // Evenly spread numbers that never repeat
    const u = (k: number) => (0.5 + (i + 1) * [0.7548776662, 0.5698402909, 0.8191725134, 0.6710436067, 0.2207440846, 0.4501][k]!) % 1;
    const { sun, sunColor, skyColor } = daylight(this.dusk.now);
    const side = unit([-sun[2], 0, sun[0]]);
    const over: Vec = [sun[1] * side[2], sun[2] * side[0] - sun[0] * side[2], -sun[1] * side[0]];
    const r = Math.sqrt(u(0)) * 0.05, a = u(1) * Math.PI * 2;
    const from = unit([0, 1, 2].map((k) => sun[k]! + side[k]! * r * Math.cos(a) + over[k]! * r * Math.sin(a)) as Vec);
    const sr = Math.sqrt(u(2)) * 0.985, sa = u(3) * Math.PI * 2;
    const sky: Vec = [sr * Math.cos(sa), Math.sqrt(1 - sr * sr), sr * Math.sin(sa)];
    const views = [from, sky].map((d) => {
      const s = 1 / REACH;
      return mul([s, 0, 0, 0, 0, s, 0, 0, 0, 0, -1 / 14, 0, 0, 0, -1, 1],
        lookAt([d[0] * 14, d[1] * 14, d[2] * 14], [0, 0, 0], Math.abs(d[1]) > 0.98 ? [0, 0, -1] : [0, 1, 0]));
    });

    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    views.forEach((v, k) => this.shadow(k, v));

    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    if (i === 0) {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    const shift: Mat4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ((u(4) - 0.5) * 2) / this.canvas.width, ((u(5) - 0.5) * 2) / this.canvas.height, 0, 1];
    const camera = mul(shift, CAMERA);
    // First find what is in front, then add each visible surface exactly once
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.colorMask(false, false, false, false);
    gl.useProgram(this.programs.depth);
    gl.uniformMatrix4fv(this.uniform("depth", "camera"), false, camera);
    this.drawPieces();
    this.drawShape(this.board, 1);
    gl.colorMask(true, true, true, true);
    gl.depthMask(false);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(this.programs.main);
    const at = (n: string) => this.uniform("main", n);
    this.maps.forEach((m, k) => {
      gl.activeTexture(gl.TEXTURE0 + k);
      gl.bindTexture(gl.TEXTURE_2D, m.texture);
    });
    gl.uniform1i(at("sunMap"), 0);
    gl.uniform1i(at("skyMap"), 1);
    gl.uniformMatrix4fv(at("camera"), false, camera);
    gl.uniformMatrix4fv(at("sunView"), false, views[0]!);
    gl.uniformMatrix4fv(at("skyView"), false, views[1]!);
    gl.uniform3fv(at("eye"), EYE);
    gl.uniform3fv(at("sun"), from);
    gl.uniform3fv(at("sunColor"), sunColor);
    gl.uniform3fv(at("skyColor"), skyColor);
    gl.uniform3fv(at("skyDir"), sky);
    gl.uniform1f(at("flip"), Number(this.flip));
    gl.uniform1f(at("wide"), 0.0012);
    gl.uniform1fv(at("marks[0]"), this.marks);
    gl.uniform4fv(at("arrow"), this.arrow);
    gl.uniform1f(at("mode"), 0);
    this.drawShape(this.ground, 1);
    gl.uniform1f(at("mode"), 1);
    this.drawShape(this.board, 1);
    this.drawPieces((t) => gl.uniform1f(at("mode"), t === "b" ? 3 : 2));
    gl.depthMask(true);
    gl.depthFunc(gl.LESS);
    for (const k of [0, 1]) {
      // A map can't be read and drawn at once
      gl.activeTexture(gl.TEXTURE0 + k);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
  }
}
type Mat4 = number[];
