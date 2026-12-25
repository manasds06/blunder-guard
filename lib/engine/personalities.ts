/**
 * Bot personalities — Decorator pattern over EngineProvider.
 * Style changes WHICH moves a bot likes, not how many mistakes it makes.
 */
import type { EngineProvider } from "./provider";
import type { BotStyle, EngineMove, EvalOptions, Evaluation, MoveOptions } from "./types";

export type Personality = {
  id: string;
  name: string;
  elo: number;
  style: BotStyle;
  blurb: string;
  /** Simple SVG avatar hue */
  hue: number;
  oneLiners: string[];
};

export const PERSONALITIES: Personality[] = [
  {
    id: "rex",
    name: "Rex",
    elo: 800,
    style: "aggressive",
    blurb: "Hunts captures and checks. Fun sparring partner.",
    hue: 12,
    oneLiners: [
      "That was spicy — rematch?",
      "I live for open lines.",
      "Checks are free dopamine.",
    ],
  },
  {
    id: "vera",
    name: "Grandma Vera",
    elo: 1000,
    style: "solid",
    blurb: "Quiet improving moves. Punishes greed patiently.",
    hue: 140,
    oneLiners: [
      "Slow and steady, dear.",
      "Development before drama.",
      "Tea first, tactics second.",
    ],
  },
  {
    id: "bala",
    name: "Blitz Bala",
    elo: 600,
    style: "speedy",
    blurb: "Fast clocks, wider mistakes. Great for volume.",
    hue: 200,
    oneLiners: [
      "Tick-tock — another?",
      "Speed over precision today.",
      "Who needs depth?",
    ],
  },
  {
    id: "stock",
    name: "Stock Standard",
    elo: 1200,
    style: "balanced",
    blurb: "No style bias — pure mapped Elo strength.",
    hue: 45,
    oneLiners: ["GG.", "Clean game.", "See you on the board."],
  },
  {
    id: "manas-bot",
    name: "Manas-Bot",
    elo: 700,
    style: "balanced",
    blurb: "Trained on real 700-rated Lichess games. Misses the tactics a 700 misses.",
    hue: 280,
    oneLiners: [
      "Felt human, right?",
      "I miss tactics too.",
      "Maia vibes loading…",
    ],
  },
];

export function getPersonality(id: string): Personality | undefined {
  return PERSONALITIES.find((p) => p.id === id);
}

/**
 * PersonalityWrapper — Decorator: wraps any EngineProvider and adds a style.
 */
export class PersonalityWrapper implements EngineProvider {
  readonly id: string;
  constructor(
    private inner: EngineProvider,
    private personality: Personality,
  ) {
    this.id = `persona:${personality.id}`;
  }

  init(): Promise<void> {
    return this.inner.init();
  }

  dispose(): void {
    this.inner.dispose();
  }

  evaluate(fen: string, opts: EvalOptions): Promise<Evaluation> {
    return this.inner.evaluate(fen, opts);
  }

  getMove(fen: string, opts: MoveOptions): Promise<EngineMove> {
    return this.inner.getMove(fen, { ...opts, style: this.personality.style });
  }
}

export function randomOneLiner(p: Personality): string {
  return p.oneLiners[Math.floor(Math.random() * p.oneLiners.length)]!;
}
