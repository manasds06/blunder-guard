/** The plain 2D board: a setting, and what browsers without 3D graphics get. */
export const boardTheme = {
  lightSquareStyle: { backgroundColor: "#e2e1dc" },
  darkSquareStyle: { backgroundColor: "#8f9896" },
  lightSquareNotationStyle: { color: "#4b5154", fontSize: "11px" },
  darkSquareNotationStyle: { color: "#20262a", fontSize: "11px" },
  dropSquareStyle: { boxShadow: "inset 0 0 0 4px #d79a1e" },
  boardStyle: { width: "100%", borderRadius: "6px", overflow: "hidden" },
};

const KEY = "blunder-guard-flat-board";
const watching = new Set<() => void>();
let value: boolean | undefined;

/** "Flat board" setting, shared by every page. */
export const flatBoard = {
  get(): boolean {
    if (value === undefined) {
      try {
        value = localStorage.getItem(KEY) === "1";
      } catch {
        value = false; // storage is blocked
      }
    }
    return value;
  },
  set(next: boolean) {
    value = next;
    try {
      localStorage.setItem(KEY, next ? "1" : "0");
    } catch {
      // still applies until the page closes
    }
    watching.forEach((f) => f());
  },
  subscribe(f: () => void) {
    watching.add(f);
    return () => void watching.delete(f);
  },
};
