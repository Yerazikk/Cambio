import { useEffect, useState } from "react";
import { cardLabel, isRed, rankLabel, suitSymbol, type Card } from "@cambio/shared";
import { useFun } from "../fun.js";

/**
 * A move this card is in the middle of, played as an animation. These are the
 * table's body language: everyone sees the same lift, trade or slap at the
 * same moment, which is the only way a face-down game stays legible.
 */
export type Flash = "peek" | "swap" | "replace" | "give" | "penalty" | "slap";

export type CardFaceProps = {
  card: Card | null;
  /** How this card should read: a live target, a chosen one, or just scenery. */
  state?: "idle" | "targetable" | "selected" | "slap";
  size?: "normal" | "small" | "large";
  label?: string;
  /** What just happened to this card, if anything. */
  flash?: Flash | null;
  onClick?: () => void;
  testId?: string;
  /**
   * A name for this card's place on the table, so a card flying between two
   * places can find both ends of its trip. See `Flights`.
   */
  anchor?: string;
  /** Where this card sits in its hand, which is the order it is dealt in. */
  dealIndex?: number;
  /** Which column and row of its owner's hand this card lies in. */
  place?: { col: number; row: number };
};

/**
 * How long the face a card is turning away from stays rendered. It has to
 * outlast the flip itself - a card whose face vanished the instant its peek
 * expired would turn over with nothing printed on it - and it must not outlast
 * it by much, because what is in the DOM is readable, and the whole game rests
 * on a peeked card being gone the moment its time is up.
 */
const FLIP_MS = 560;

/**
 * The cards that are printed rather than set in type. These are the cards you
 * want to know on sight: the red kings are the best in the deck at -1 apiece,
 * a joker is the 0 that ends a round, and a jack is the free hand that moves
 * any two cards on the table. A face you recognise across the table is worth
 * more than a letter and a pip.
 *
 * Each piece of art carries its own corner marks, so it stands in for the
 * whole front rather than sitting behind the rank and suit. A card with no
 * portrait falls through to the printed face, which is still every other
 * card in the deck - and so does every card at a table with fun mode off,
 * where the deck is set in type from end to end.
 */
function portraitFor(card: Card): string | null {
  if (card.rank === "joker") return "/faces/joker.png";
  if (card.rank === 13 && isRed(card.suit)) return "/faces/king-kevin.jpg";
  if (card.rank === 11) return "/faces/jack.png";
  return null;
}

/**
 * One card, as an object with two sides.
 *
 * Face up or face down is a class on the frame; the two faces sit back to back
 * inside it on a plane that turns. So a card is never swapped for a different
 * card - it is the same card, turned over - and every reveal in the game (your
 * own study, a seven, a nine played across the table, the final show) is the
 * same half-second flip.
 *
 * A null card is face down, which is the normal case in Cambio: you do not
 * know your own hand.
 */
export function CardFace({
  card,
  state = "idle",
  size = "normal",
  label,
  flash = null,
  onClick,
  testId,
  anchor,
  dealIndex,
  place,
}: CardFaceProps): React.JSX.Element {
  // Whether this table is wearing its character, which decides whether a
  // joker and a red king are printed or set in type.
  const fun = useFun();
  /*
   * The face to print on the front, which outlives the card by one flip. The
   * server shows a peeked card once and then takes it away; without this the
   * card would turn back over blank, and the turn is half the point of it.
   */
  const [printed, setPrinted] = useState<Card | null>(card);
  useEffect(() => {
    if (card !== null) {
      setPrinted(card);
      return;
    }
    const timer = setTimeout(() => setPrinted(null), FLIP_MS);
    return () => clearTimeout(timer);
  }, [card]);

  const face = card ?? printed;

  const classes = ["card", `card--${size}`, `card--${state}`, card === null ? "card--down" : "card--up"];
  if (face !== null && isRed(face.suit)) classes.push("card--red");
  if (flash !== null) classes.push(`card--did-${flash}`);

  const portrait = face === null || !fun ? null : portraitFor(face);
  const interactive = onClick !== undefined && (state === "targetable" || state === "slap" || state === "selected");
  const described = card === null ? "face-down card" : `${cardLabel(card)}, worth ${card.points}`;

  const inside = (
    <>
      <span className="card__inner">
        <span className="card__face card__face--front">
          {face === null ? null : portrait !== null ? (
            <img className="card__portrait" src={portrait} alt="" aria-hidden="true" />
          ) : (
            <>
              <span className="card__rank">{rankLabel(face.rank)}</span>
              <span className="card__suit">{face.suit ? suitSymbol(face.suit) : ""}</span>
            </>
          )}
        </span>
        <span className="card__face card__face--back">
          <span className="card__art" aria-hidden="true" />
        </span>
      </span>
      {label !== undefined && <span className="card__tag">{label}</span>}
    </>
  );

  // The deal runs round the table in turn order, so each card needs to know
  // where it sits in the hand to take its place in the queue - and the hand
  // lays itself out from the same two numbers.
  const style =
    dealIndex === undefined && place === undefined
      ? undefined
      : ({
          ...(dealIndex === undefined ? {} : { "--slot-i": dealIndex }),
          ...(place === undefined ? {} : { "--col": place.col, "--row": place.row }),
        } as React.CSSProperties);

  if (!interactive) {
    return (
      <div
        className={classes.join(" ")}
        data-testid={testId}
        data-anchor={anchor}
        aria-label={described}
        style={style}
      >
        {inside}
      </div>
    );
  }

  return (
    <button
      type="button"
      className={classes.join(" ")}
      data-testid={testId}
      data-anchor={anchor}
      onClick={onClick}
      style={style}
      aria-label={`${described} - ${state === "slap" ? "slap this card" : "choose this card"}`}
    >
      {inside}
    </button>
  );
}
