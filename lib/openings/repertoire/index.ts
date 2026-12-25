/**
 * Beginner-aggressive repertoire — breadth kills beginners; depth ≤8 covers most 600-level games.
 * Match drills by position FEN after each move (handles transpositions).
 */
export type OpeningLine = {
  id: string;
  name: string;
  side: "white" | "black";
  /** UCI moves from startpos for the full line (both sides) */
  ucis: string[];
  /** Why each move is played, keyed by the player's move in SAN */
  ideas: Record<string, string>;
};

export const REPERTOIRE: OpeningLine[] = [
  {
    id: "italian-main",
    name: "Italian Game (main)",
    side: "white",
    ucis: ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "f8c5", "c2c3", "g8f6"],
    ideas: {
      e4: "Claim the center and free the bishop.",
      Nf3: "Develop with tempo — eye e5.",
      Bc4: "Aim at the weak f7 square early.",
      c3: "Prepare d4 — classic Italian plan.",
    },
  },
  {
    id: "anti-sicilian",
    name: "Anti-Sicilian (Bb5)",
    side: "white",
    ucis: ["e2e4", "c7c5", "g1f3", "d7d6", "f1b5", "c8d7", "b5d7", "d8d7"],
    ideas: {
      e4: "Claim the center and free the bishop.",
      Nf3: "Develop and keep an eye on d4.",
      "Bb5+": "Avoid Open Sicilian theory — trade and keep it simple.",
      "Bxd7+": "Swap bishops, then castle and play in the center.",
    },
  },
  {
    id: "scandinavian",
    name: "Scandinavian (Black vs e4)",
    side: "black",
    ucis: ["e2e4", "d7d5", "e4d5", "d8d5", "b1c3", "d5a5", "d2d4", "c7c6"],
    ideas: {
      d5: "Immediate challenge — open lines for the queen.",
      Qxd5: "Take the pawn back. The queen is out early, so she must move again.",
      Qa5: "Safe queen perch; develop with …c6 and …Nf6 next.",
      c6: "Gives the queen a way back and keeps pieces off d5 and b5.",
    },
  },
  {
    id: "kid-lite",
    name: "KID structure vs d4",
    side: "black",
    ucis: ["d2d4", "g8f6", "c2c4", "g7g6", "b1c3", "f8g7", "e2e4", "d7d6"],
    ideas: {
      Nf6: "Develop and stop White playing e4 at once.",
      g6: "Fianchetto — flexible King's Indian shell.",
      Bg7: "Bishop eyes the long diagonal before …d6.",
      d6: "Hold e5 and open the c8 bishop. Castle next.",
    },
  },
];
