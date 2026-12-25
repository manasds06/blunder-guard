import type { SquareControl } from "@/lib/chess/control";

/** Numbers and rings laid over a board. Clicks pass through to the pieces. */
export function DangerMap({ control, orientation }: { control: SquareControl[]; orientation: "white" | "black" }) {
  return (
    <div className="pointer-events-none absolute inset-0 z-10" data-testid="danger-map" aria-hidden>
      {control.map(({ square, balance, atRisk }) => {
        const file = square.charCodeAt(0) - 97;
        const rank = Number(square[1]) - 1;
        const [col, row] = orientation === "white" ? [file, 7 - rank] : [7 - file, rank];
        return (
          <div key={square} className="absolute h-[12.5%] w-[12.5%]" style={{ left: `${col * 12.5}%`, top: `${row * 12.5}%` }}>
            {atRisk && <span className="absolute inset-[4%] rounded-full border-[3px] border-dotted border-[var(--danger)]" />}
            {balance !== 0 && (
              <span className="absolute right-[7%] top-[1%] font-[family-name:var(--font-display)] text-[0.7rem] italic leading-tight text-[var(--fg)] sm:text-xs">
                {Math.abs(balance)}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Squares the other side controls, in the green charts use for ground that dries out */
export function controlStyles(control: SquareControl[]): Record<string, React.CSSProperties> {
  return Object.fromEntries(
    control.filter((s) => s.balance < 0).map((s) => [s.square, { backgroundColor: "var(--drying)" }]),
  );
}
