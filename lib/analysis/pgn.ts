/**
 * Tolerant PGN reader for pasted games.
 *
 * Real pastes contain clocks, comments, nested variations, NAGs, "0-0"
 * castling, several games at once, or a typo half way. A character scanner
 * handles nesting, which regexes cannot. If a move is illegal we keep
 * everything before it and SAY so, rather than silently analysing half a game.
 */
import { Chess } from "chess.js";

export type ParsedPgn = {
  /** Starting position; not the standard one when the PGN has a FEN header */
  startFen: string;
  /** Legal moves in SAN */
  moves: string[];
  headers: Record<string, string>;
  /** Shown to the user when only part of the paste was used */
  warning?: string;
};

const HEADER = /^\s*\[\s*(\w+)\s+"((?:[^"\\]|\\.)*)"\s*\]/;
const RESULT = /^(1-0|0-1|1\/2-1\/2|½-½|\*)$/;

function readHeaders(text: string): { headers: Record<string, string>; rest: string } {
  const headers: Record<string, string> = {};
  let rest = text;
  for (let m = HEADER.exec(rest); m; m = HEADER.exec(rest)) {
    headers[m[1]!] = m[2]!;
    rest = rest.slice(m[0].length);
  }
  return { headers, rest };
}

/** Move tokens of the first game only; `more` = another game follows. */
function tokenize(movetext: string): { tokens: string[]; more: boolean } {
  let out = "";
  let depth = 0;
  for (let i = 0; i < movetext.length; i++) {
    const c = movetext[i]!;
    if (c === "{") {
      const end = movetext.indexOf("}", i);
      i = end === -1 ? movetext.length : end;
      out += " ";
    } else if (c === ";" || (c === "%" && (i === 0 || movetext[i - 1] === "\n"))) {
      const end = movetext.indexOf("\n", i);
      i = end === -1 ? movetext.length : end;
      out += " ";
    } else if (c === "(") {
      depth++;
    } else if (c === ")") {
      depth = Math.max(0, depth - 1);
      out += " ";
    } else if (depth === 0) {
      if (c === "[" && HEADER.test(movetext.slice(i))) {
        return { tokens: split(out), more: true };
      }
      out += c;
    }
  }
  return { tokens: split(out), more: false };
}

function split(text: string): string[] {
  return text
    .replace(/\$\d+/g, " ")
    .replace(/\d+\s*\.+/g, " ") // "12." and "12..."
    .replace(/e\.\s?p\./g, " ")
    .split(/\s+/)
    .map((t) => t.replace(/[!?]+$/, ""))
    .filter(Boolean);
}

export function parsePgn(pgn: string): ParsedPgn {
  const { headers, rest } = readHeaders(pgn.replace(/^\uFEFF/, "").replace(/\r/g, ""));
  const { tokens, more } = tokenize(rest);

  let chess: Chess;
  try {
    chess = headers.FEN ? new Chess(headers.FEN) : new Chess();
  } catch {
    throw new Error("This PGN starts from a position that isn't valid.");
  }
  const startFen = chess.fen();

  let warning: string | undefined;
  for (const token of tokens) {
    if (RESULT.test(token)) {
      const last = tokens.indexOf(token) === tokens.length - 1;
      if (!last) warning = "Several games pasted, so only the first was analyzed.";
      break;
    }
    const san = token.replace(/^[0O]-[0O]-[0O]/, "O-O-O").replace(/^[0O]-[0O]/, "O-O");
    const [, turn, , , , num] = chess.fen().split(" ");
    try {
      chess.move(san);
    } catch {
      warning = `Stopped at ${num}${turn === "w" ? "." : "..."} ${token}, which isn't a legal move. Only the moves before it were analyzed.`;
      break;
    }
  }
  if (more && !warning) warning = "Several games pasted, so only the first was analyzed.";

  const moves = chess.history();
  if (moves.length === 0) {
    throw new Error("Could not parse PGN — paste a valid game.");
  }
  return { startFen, moves, headers, warning };
}
