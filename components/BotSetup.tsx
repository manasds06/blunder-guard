"use client";

import { useState } from "react";
import { BOT_ELOS } from "@/lib/engine/botLevels";
import { PERSONALITIES } from "@/lib/engine/personalities";
import type { BotStyle, PlayerColor } from "@/hooks/useChessGame";

export type Opponent = {
  color: PlayerColor;
  elo: number;
  style: BotStyle;
  personalityId: string | null;
};

const ENGINES: { style: BotStyle; name: string; blurb: string }[] = [
  { style: "stockfish", name: "Stockfish", blurb: "Errs as often as Lichess players at its rating, but its mistakes can feel random." },
  { style: "human", name: "Human-like bot", blurb: "Learned from 3.2 million real moves. The rating changes its style more than its strength." },
];

/** Choose who to play. Nothing changes until the new game starts. */
export function BotSetup({ current, gameInProgress, onStart }: {
  current: Opponent;
  gameInProgress: boolean;
  onStart: (o: Opponent) => void;
}) {
  const [draft, setDraft] = useState(current);
  const choices = [
    ...ENGINES.map((e) => ({
      key: e.style, testId: `bot-${e.style}`, name: e.name, note: "", blurb: e.blurb,
      picked: draft.personalityId === null && draft.style === e.style,
      pick: { ...draft, style: e.style, personalityId: null },
    })),
    ...PERSONALITIES.map((p) => ({
      key: p.id, testId: `persona-${p.id}`, name: p.name, note: `${p.elo}, ${p.style}`, blurb: p.blurb,
      picked: draft.personalityId === p.id,
      // A personality brings its own rating and way of playing
      pick: { ...draft, style: "stockfish" as const, personalityId: p.id, elo: p.elo },
    })),
  ];

  return (
    <div className="flex flex-col gap-4">
      <div role="radiogroup" aria-label="Opponent" className="-mx-2 flex flex-col">
        {choices.map((c) => (
          <button
            key={c.key}
            type="button"
            role="radio"
            aria-checked={c.picked}
            data-testid={c.testId}
            className={`flex gap-3 rounded-lg px-2 py-1.5 text-left ${c.picked ? "bg-[var(--hover)]" : "hover:bg-[var(--hover)]"}`}
            onClick={() => setDraft(c.pick)}
          >
            <span
              className={`mt-1.5 h-3.5 w-3.5 shrink-0 rounded-full border-2 border-[var(--fg)] ${c.picked ? "bg-[var(--fg)]" : ""}`}
              aria-hidden
            />
            <span>
              <span className="font-semibold">{c.name}</span>
              {c.note && <span className="ml-2 text-[0.9375rem] text-[var(--muted)]">{c.note}</span>}
              <span className="block text-[0.9375rem] leading-snug text-[var(--muted)]">{c.blurb}</span>
            </span>
          </button>
        ))}
      </div>

      {/* Stays in view while the list scrolls */}
      <div className="sticky -bottom-6 -mx-6 -mb-6 flex flex-col gap-4 border-t border-[var(--border)] bg-[#fbfbfa] px-6 py-4">
      <div className="grid grid-cols-2 gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="font-semibold">Strength</span>
          <select
            className="field py-2"
            value={draft.elo}
            disabled={draft.personalityId !== null}
            onChange={(e) => setDraft({ ...draft, elo: Number(e.target.value) })}
            data-testid="bot-elo"
          >
            {/* Some personalities sit between the usual steps */}
            {[...new Set([...BOT_ELOS, draft.elo])].sort((a, b) => a - b).map((elo) => (
              <option key={elo} value={elo}>{elo}</option>
            ))}
          </select>
        </label>
        <div className="flex flex-col gap-1.5">
          <span className="font-semibold">You play</span>
          <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="You play" data-testid="player-color">
            {(["w", "b"] as const).map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={draft.color === c}
                className={`btn py-2 ${draft.color === c ? "btn-primary" : "btn-quiet"}`}
                onClick={() => setDraft({ ...draft, color: c })}
              >
                {c === "w" ? "White" : "Black"}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div>
        <button type="button" className="btn btn-primary w-full py-2.5" onClick={() => onStart(draft)} data-testid="start-game">
          Start new game
        </button>
        {gameInProgress && (
          <p className="mt-2 text-center text-[0.9375rem] text-[var(--muted)]">This ends the game you’re playing.</p>
        )}
      </div>
      </div>
    </div>
  );
}
