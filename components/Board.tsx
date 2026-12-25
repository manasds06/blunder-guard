"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Chess } from "chess.js";
import { FlatBoard } from "@/components/FlatBoard";
import { ASPECT, BLEED, HALF, meet, sightLine, squareAt, squareCenter, toBox, type Vec } from "@/lib/board3d/camera";
import { HEIGHT, type PieceType } from "@/lib/board3d/geometry";
import type { Scene } from "@/lib/board3d/scene";
import { legalTargets } from "@/lib/chess/moves";
import { flatBoard } from "@/lib/ui/board";

export type BoardProps = {
  id: string;
  fen: string;
  orientation?: "white" | "black";
  /** The person may move the side whose turn it is */
  movable?: boolean;
  /** Says whether the move was made; it may also be made a little later */
  onMove?: (from: string, to: string) => boolean;
  lastMove?: { from: string; to: string } | null;
  arrow?: { from: string; to: string } | null;
  /** Time of day: 0 is clear morning light, 1 the last light */
  dusk?: number;
  /** Let the light of this board fall on the whole page */
  lightsPage?: boolean;
};

const NAMES: Record<string, string> = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };
const RANKS = [8, 7, 6, 5, 4, 3, 2, 1];

/** Each square's place on screen: a box to put it in and its true outline inside that box. */
function outlines(flip: boolean) {
  return RANKS.flatMap((r) =>
    [..."abcdefgh"].map((f) => {
      const square = `${f}${r}`;
      const [x, z] = squareCenter(square, flip);
      const corners = ([[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]] as const).map(([dx, dz]) => toBox([x + dx, 0, z + dz]));
      const xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1]);
      const [l, t] = [Math.min(...xs), Math.min(...ys)];
      const [w, h] = [Math.max(...xs) - l, Math.max(...ys) - t];
      const pc = (v: number) => `${(v * 100).toFixed(3)}%`;
      return {
        square,
        style: {
          left: pc(l), top: pc(t), width: pc(w), height: pc(h),
          clipPath: `polygon(${corners.map(([cx, cy]) => `${pc((cx - l) / w)} ${pc((cy - t) / h)}`).join(",")})`,
        },
      };
    }),
  );
}
const OUTLINES = { white: outlines(false), black: outlines(true) };
const place = (p: Vec) => {
  const [x, y] = toBox(p);
  return { left: `${(x * 100).toFixed(3)}%`, top: `${(y * 100).toFixed(3)}%` };
};

export function Board(props: BoardProps) {
  const flat = useSyncExternalStore(flatBoard.subscribe, flatBoard.get, () => false);
  const [cannot, setCannot] = useState(false);
  const { dusk = 0, lightsPage = false } = props;

  useEffect(() => {
    if (!lightsPage) return;
    const root = document.documentElement.style;
    root.setProperty("--dusk", dusk.toFixed(3));
    return () => void root.removeProperty("--dusk");
  }, [dusk, lightsPage]);

  return flat || cannot ? <FlatBoard {...props} /> : <StoneBoard {...props} onFail={() => setCannot(true)} />;
}

function StoneBoard({
  id, fen, orientation = "white", movable = false, onMove, lastMove, arrow, dusk = 0, onFail,
}: BoardProps & { onFail: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const scene = useRef<Scene | null>(null);
  const [ready, setReady] = useState(false);
  const flip = orientation === "black";

  // ——— Picking a piece and its square ———
  const [picked, setPicked] = useState<{ square: string; fen: string } | null>(null);
  const from = movable && picked?.fen === fen ? picked.square : null;
  const targets = useMemo(() => (from ? legalTargets(fen, from) : []), [fen, from]);
  const pieces = useMemo(() => {
    const out: Record<string, { type: PieceType; color: "w" | "b" }> = {};
    for (const p of new Chess(fen).board().flat()) if (p) out[p.square] = p;
    return out;
  }, [fen]);
  const canLift = useCallback((s: string) => movable && legalTargets(fen, s).length > 0, [fen, movable]);

  // ——— The picture ———
  const fail = useRef(onFail);
  useEffect(() => {
    fail.current = onFail;
  });
  useEffect(() => {
    const el = canvas.current!;
    let current = true;
    let watch: ResizeObserver | undefined;
    const lost = () => fail.current();
    void import("@/lib/board3d/scene").then(({ Scene }) => {
      if (!current) return;
      const made = Scene.create(el);
      if (!made) return fail.current();
      scene.current = made;
      watch = new ResizeObserver(() => made.resize());
      watch.observe(el);
      el.addEventListener("webglcontextlost", lost);
      setReady(true);
    }).catch(() => current && fail.current());
    return () => {
      current = false;
      watch?.disconnect();
      el.removeEventListener("webglcontextlost", lost);
      scene.current?.destroy();
      scene.current = null;
    };
  }, []);

  const first = useRef(true);
  useEffect(() => {
    if (!ready) return;
    scene.current?.setPosition(fen, flip, !first.current);
  }, [ready, fen, flip]);
  useEffect(() => {
    if (!ready) return;
    scene.current?.setDusk(dusk, !first.current);
    first.current = false;
  }, [ready, dusk]);
  useEffect(() => {
    if (!ready) return;
    const marks: Record<string, number> = {};
    if (lastMove) marks[lastMove.from] = marks[lastMove.to] = 1;
    if (from) marks[from] = 2;
    for (const t of targets) marks[t] = pieces[t] ? 4 : 3;
    scene.current?.setMarks(marks, arrow ?? null);
  }, [ready, flip, lastMove, arrow, from, targets, pieces]);
  // Once moves are allowed again, a piece set down on a square it didn't get goes home
  useEffect(() => {
    if (ready && movable) scene.current?.settle();
  }, [ready, movable, fen]);

  // ——— Hands ———
  const drag = useRef<{ square: string; x: number; y: number; moved: boolean } | null>(null);
  const settling = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(settling.current), []);

  function tryMove(a: string, b: string) {
    setPicked(null);
    onMove?.(a, b);
    clearTimeout(settling.current);
    settling.current = setTimeout(() => {
      if (stillFree.current) scene.current?.settle();
    }, 90);
  }
  const stillFree = useRef(movable);
  useEffect(() => {
    stillFree.current = movable;
  }, [movable]);

  const sight = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return sightLine((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  };

  /** The square a press means. A tall piece also counts where it stands in front of the square behind it. */
  function pressed(e: React.PointerEvent): string | null {
    const dir = sight(e);
    const under = squareAt(...meet(dir, 0), flip);
    if (under && (canLift(under) || targets.includes(under))) return under;
    for (const [s, p] of Object.entries(pieces)) {
      if (!canLift(s) && !targets.includes(s)) continue;
      const [x, z] = squareCenter(s, flip);
      for (let y = 0.15; y < HEIGHT[p.type]; y += 0.15) {
        const [hx, hz] = meet(dir, y);
        if (Math.hypot(hx - x, hz - z) < 0.24) return s;
      }
    }
    return under;
  }

  function choose(square: string | null) {
    if (!square || !movable) return setPicked(null);
    if (from && targets.includes(square)) tryMove(from, square);
    else setPicked(square !== from && canLift(square) ? { square, fen } : null);
  }

  function onPointerDown(e: React.PointerEvent) {
    if (e.button !== 0 || !movable) return;
    const square = pressed(e);
    if (from && square && targets.includes(square)) return choose(square);
    if (!square || !canLift(square)) return setPicked(null);
    drag.current = { square, x: e.clientX, y: e.clientY, moved: false };
    box.current!.setPointerCapture(e.pointerId);
    if (from === square) return; // a second tap puts it back, on release
    setPicked({ square, fen });
    drag.current.moved = false;
    fresh.current = true;
  }
  const fresh = useRef(false);

  function onPointerMove(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return;
    d.moved = true;
    const [x, z] = meet(sight(e), 0);
    const edge = (v: number) => Math.max(-HALF - 0.4, Math.min(HALF + 0.4, v));
    scene.current?.carry(d.square, edge(x), edge(z));
  }

  function onPointerUp(e: React.PointerEvent) {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (!d.moved) {
      if (!fresh.current) setPicked(null);
      fresh.current = false;
      return;
    }
    fresh.current = false;
    const to = squareAt(...meet(sight(e), 0), flip);
    if (to && legalTargets(fen, d.square).includes(to)) {
      scene.current?.drop(to);
      tryMove(d.square, to);
    } else {
      setPicked(null);
      scene.current?.settle();
    }
  }

  return (
    <div className="relative w-full" style={{ aspectRatio: ASPECT }} data-board={id}>
      <canvas
        ref={canvas}
        aria-hidden
        className={`pointer-events-none absolute max-w-none transition-opacity duration-500 ${ready ? "" : "opacity-0"}`}
        style={{
          left: `${-BLEED * 100}%`, width: `${(1 + 2 * BLEED) * 100}%`,
          top: `${-BLEED * ASPECT * 100}%`, height: `${(1 + 2 * BLEED * ASPECT) * 100}%`,
        }}
      />
      <div aria-hidden className="coords">
        {[..."abcdefgh"].map((f) => <span key={f} style={place([squareCenter(`${f}1`, flip)[0], -0.05, HALF - 0.14])}>{f}</span>)}
        {RANKS.map((r) => <span key={r} style={place([-HALF + 0.15, 0, squareCenter(`a${r}`, flip)[1]])}>{r}</span>)}
      </div>
      <div
        ref={box}
        className="absolute inset-0 select-none"
        role="group"
        aria-label="Chess board"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          drag.current = null;
          setPicked(null);
          scene.current?.settle();
        }}
      >
        {OUTLINES[orientation].map(({ square, style }) => {
          const p = pieces[square];
          const live = canLift(square) || targets.includes(square);
          return (
            <button
              key={square}
              type="button"
              data-square={square}
              tabIndex={live ? 0 : -1}
              aria-label={`${square}${p ? `, ${p.color === "w" ? "white" : "black"} ${NAMES[p.type]}` : ""}${targets.includes(square) ? ", can move here" : ""}`}
              aria-pressed={from === square || undefined}
              className={`board-square ${live ? "cursor-pointer touch-none" : "cursor-default"}`}
              style={style}
              // Pointer presses are handled above; this is for the keyboard and screen readers
              onClick={(e) => e.detail === 0 && choose(square)}
            >
              {p && <span hidden data-piece={`${p.color}${p.type.toUpperCase()}`} />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
