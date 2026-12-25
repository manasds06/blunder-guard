"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { loadCurrentGame } from "@/lib/storage/local";

/** The way in. An unfinished game is picked up where it was left. */
export function HomeActions() {
  const [unfinished, setUnfinished] = useState(false);
  useEffect(() => {
    loadCurrentGame()
      .then((g) => setUnfinished(Boolean(g?.history.length && !g.result)))
      .catch(() => undefined); // storage is blocked: nothing to continue
  }, []);

  return (
    <div className="mt-8 flex flex-wrap gap-3">
      <Link href="/play" className="btn btn-primary px-6 py-3 text-lg">
        {unfinished ? "Continue your game" : "Play a game"}
      </Link>
      <Link href="/puzzles" className="btn btn-ghost px-6 py-3 text-lg">Solve puzzles</Link>
    </div>
  );
}
