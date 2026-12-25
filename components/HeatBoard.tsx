"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { BANDS, heatBands, squareHeat } from "@/lib/chess/heat";

const SIZE = 512;
const FLOW_MS = 450;
const COLORS = BANDS.map((hex) => {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255] as const;
});

type Props = {
  fen: string;
  orientation?: "white" | "black";
  /** Players at this level often go wrong here */
  hot?: boolean;
  /** Off: a plain board */
  heat?: boolean;
  children: ReactNode;
};

/** Heat behind a board. When the position changes it flows from the old picture to the new one. */
export function HeatBoard({ fen, orientation = "white", hot = false, heat = true, children }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const shown = useRef<number[] | null>(null);

  useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    const from = shown.current;
    const to = heat ? squareHeat(fen) : new Array<number>(64).fill(0);
    const image = context.createImageData(SIZE, SIZE);
    const draw = (values: number[]) => {
      shown.current = values;
      heatBands(values, SIZE, orientation === "black").forEach((band, i) => {
        const [r, g, b] = COLORS[band]!;
        image.data[i * 4] = r;
        image.data[i * 4 + 1] = g;
        image.data[i * 4 + 2] = b;
        image.data[i * 4 + 3] = 255;
      });
      context.putImageData(image, 0, 0);
    };
    if (!from || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      draw(to);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / FLOW_MS));
      const eased = 1 - (1 - t) ** 3;
      draw(to.map((v, i) => from[i]! + (v - from[i]!) * eased));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [fen, orientation, heat]);

  return (
    <div className="heat-board" data-hot={hot || undefined}>
      <canvas ref={canvas} width={SIZE} height={SIZE} className="absolute inset-0 h-full w-full" aria-hidden />
      <div className="absolute inset-0">{children}</div>
    </div>
  );
}
