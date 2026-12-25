"use client";

import type { PromotionPiece } from "@/lib/chess/moves";

const CHOICES: { piece: PromotionPiece; label: string; glyph: string }[] = [
  { piece: "q", label: "Queen", glyph: "♛" },
  { piece: "r", label: "Rook", glyph: "♜" },
  { piece: "b", label: "Bishop", glyph: "♝" },
  { piece: "n", label: "Knight", glyph: "♞" },
];

/** Asks which piece a pawn becomes. */
export function PromotionPicker({
  open,
  onPick,
  onCancel,
}: {
  open: boolean;
  onPick: (piece: PromotionPiece) => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#14181d]/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Choose a promotion piece"
      data-testid="promotion-picker"
      onClick={onCancel}
    >
      <div className="rounded-xl bg-[#f4f4f2] p-4" onClick={(e) => e.stopPropagation()}>
        <p className="label mb-3">promote to</p>
        <div className="grid grid-cols-4 gap-2">
          {CHOICES.map((c) => (
            <button
              key={c.piece}
              type="button"
              className="btn btn-ghost flex-col px-3 py-2"
              onClick={() => onPick(c.piece)}
              data-testid={`promote-${c.piece}`}
            >
              <span className="text-3xl leading-none" aria-hidden>
                {c.glyph}
              </span>
              <span className="text-[0.9375rem]">{c.label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
