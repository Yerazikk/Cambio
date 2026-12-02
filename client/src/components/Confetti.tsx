import { useEffect, useMemo, useState } from "react";
import type { Celebration } from "@cambio/shared";

/** One burst, and the number that tells a second burst from a repeat of the first. */
export type Burst = { id: number; kind: Celebration };

/** How many pieces come down. Enough to read as a shower, few enough to be free. */
const PIECES = 44;
/**
 * How long the overlay stays mounted. Past the slowest fall by a margin: the
 * window is empty by then, and what the margin buys is that a screen which
 * was busy when the cards went over has not already thrown the paper away.
 */
const LIFE_MS = 5200;

type Piece = {
  key: number;
  glyph: string | null;
  style: React.CSSProperties;
};

/**
 * The colours a celebration is allowed.
 *
 * This interface spends colour on three states and nothing else, so confetti
 * borrows rather than invents: the accent that marks what is live, the ember
 * that asks for you, the gold off the host's crown, and ink. Four things the
 * eye already knows, thrown in the air.
 */
const TINTS = ["var(--active)", "var(--needs)", "var(--gl-gold)", "var(--ink)"];

/** Sixes and sevens, in the order they fall. Nothing else is printed. */
const SIX_SEVEN = ["6", "7"];

function makePieces(kind: Celebration): Piece[] {
  return Array.from({ length: PIECES }, (_, index) => ({
    key: index,
    glyph: kind === "sixSeven" ? (SIX_SEVEN[index % SIX_SEVEN.length] ?? "6") : null,
    style: {
      "--x": `${Math.random() * 100}%`,
      // Sideways travel is signed, so the shower spreads instead of leaning.
      "--drift": `${(Math.random() - 0.5) * 28}vw`,
      "--spin": `${Math.round((Math.random() - 0.5) * 1080)}deg`,
      "--fall": `${(2 + Math.random() * 1.2).toFixed(2)}s`,
      "--delay": `${(Math.random() * 0.5).toFixed(2)}s`,
      "--tint": TINTS[index % TINTS.length] ?? "var(--ink)",
    } as React.CSSProperties,
  }));
}

/**
 * A shower of paper over the whole window.
 *
 * It is decoration and says so: nothing in it can be pointed at, nothing in
 * it is read out, and it clears itself up. Anyone who has asked for less
 * movement gets none of it at all - the global reduced-motion rule would
 * otherwise run the whole fall in a millisecond, which is a flash rather
 * than a celebration.
 *
 * The burst is handed in rather than worked out here, because what is worth
 * celebrating is a rule about the round and this is a pile of paper.
 */
export function Confetti({ burst }: { burst: Burst | null }): React.JSX.Element | null {
  const [shown, setShown] = useState<Burst | null>(null);

  useEffect(() => {
    if (burst === null) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setShown(burst);
    const timer = setTimeout(() => setShown(null), LIFE_MS);
    return () => clearTimeout(timer);
  }, [burst]);

  const pieces = useMemo(() => (shown === null ? [] : makePieces(shown.kind)), [shown]);
  if (shown === null) return null;

  return (
    <div className="confetti" aria-hidden="true" data-testid={`confetti-${shown.kind}`}>
      {pieces.map((piece) => (
        <span
          key={piece.key}
          className={`confetti__bit${piece.glyph === null ? "" : " confetti__bit--num"}`}
          style={piece.style}
        >
          {piece.glyph}
        </span>
      ))}
    </div>
  );
}
