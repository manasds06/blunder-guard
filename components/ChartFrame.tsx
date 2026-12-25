import type { ReactNode } from "react";

/** The graduated border of a nautical chart, one mark per square. It turns magenta in shallow water. */
export function ChartFrame({ danger = false, children }: { danger?: boolean; children: ReactNode }) {
  return (
    <div className="chart-frame" data-danger={danger || undefined}>
      <div className="relative aspect-square">{children}</div>
    </div>
  );
}
