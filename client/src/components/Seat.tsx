import type { Card, PlayerId, TeamId } from "@cambio/shared";
import { CardFace, type Flash } from "./Card.js";
import { handPlace, type Placement } from "../seating.js";

export type SeatProps = {
  placement: Placement;
  isTurn: boolean;
  /** Which slots can be clicked right now, and what the click means. */
  targetable: (slot: number) => "idle" | "targetable" | "selected" | "slap";
  onSlot: (slot: number) => void;
  /** A transient peek, if this player's slot is currently face up for us. */
  revealFor: (ownerId: PlayerId, slot: number) => Card | null;
  /** The move this slot is in the middle of, if any. */
  flashFor: (ownerId: PlayerId, slot: number) => Flash | null;
  /** The viewer's own side, so a partner's letter can be told from a rival's. */
  myTeam: TeamId | null;
  /**
   * Set while this player has a card off the pile in their hand - and while
   * the place for one they have just played is still being held open. See
   * `Held` in the store: the seat keeps its shape until the cards it threw
   * have landed, because a flight is measured against the table as it was
   * when the card left.
   */
  holding: boolean;
  /**
   * Set for the second half of that: the place is still held, but the card
   * has been played and is now the one crossing the table, so it is no longer
   * drawn here.
   */
  settling: boolean;
  /** The held card's face, where this viewer is entitled to it. */
  heldCard: Card | null;
  heldFromDiscard: boolean;
};

/**
 * One player's place at the table: their name plate, their hand, and the card
 * they are holding.
 *
 * The hand is turned to face whoever is sitting there, the way it would be on
 * a real table: upright for you at the bottom, sideways at the left and right
 * seats, upside down across from you. The name plate is not - it stays level
 * and on the outside, because a name read upside down is no use to anyone and
 * a plate is signage rather than something lying on the felt.
 *
 * Within that turned frame every seat is the same: the hand, and below it -
 * between the player and their cards - whatever they have just picked up.
 * Your own drawn card is the exception, and does not appear here at all; it
 * is held in front of you by the table itself, big enough to read.
 */
/**
 * The shape of a hand, as the numbers a flowed layout needs: how many columns
 * it spans, which column is its left edge, and - for each of the two ways a
 * phone lays a hand out - the fraction of the room it is given that one card
 * plus its gap may take.
 *
 * A hand grows sideways in columns of two and the first column never moves,
 * so a hand of five is three columns wide and a hand of nine starts a column
 * to the left of where it began. See `handPlace`. A phone held on its side
 * has height for one row rather than two and lays the same cards out flat,
 * which is the second fraction: the same sum over slots instead of columns.
 */
function handShape(slots: number): {
  cols: number;
  first: number;
  unit: number;
  flat: number;
} {
  if (slots === 0) return { cols: 1, first: 0, unit: 1, flat: 1 };
  let first = 0;
  let last = 0;
  for (let slot = 0; slot < slots; slot++) {
    const { col } = handPlace(slot);
    if (col < first) first = col;
    if (col > last) last = col;
  }
  const cols = last - first + 1;
  /* The gap between two cards is 0.22 of one - see `--hand-gap`. */
  const share = (across: number): number => Math.round((1 / (across + 0.22 * (across - 1))) * 1e4) / 1e4;
  return { cols, first, unit: share(cols), flat: share(slots) };
}

export function Seat({
  placement,
  isTurn,
  targetable,
  onSlot,
  revealFor,
  flashFor,
  myTeam,
  holding,
  settling,
  heldCard,
  heldFromDiscard,
}: SeatProps): React.JSX.Element {
  const { player, isYou, side } = placement;

  const classes = ["seat", `seat--${side}`];
  if (isYou) classes.push("seat--you");
  if (isTurn) classes.push("seat--turn");
  if (!player.connected) classes.push("seat--away");
  if (holding) classes.push("seat--holding");

  /*
   * What the seat needs in order to be dealt to: its place in the deal order,
   * and the direction the middle of the table lies in, so its cards arrive
   * from the piles rather than from nowhere in particular.
   *
   * A seat's footprint has to be square, so that turning the hand inside it
   * does not move the name plate - and it is the footprint of four cards
   * whatever the hand has grown to, because a hand grows sideways out of its
   * own box rather than pushing the seat about.
   */
  const span = handShape(player.slots.length);

  const style = {
    left: `${placement.x}%`,
    top: `${placement.y}%`,
    "--seat-order": placement.turnOffset,
    "--seat-angle": `${placement.angle}deg`,
    "--seat-held": holding && !isYou ? 1 : 0,
    "--deal-x": `${placement.inX * 46}px`,
    "--deal-y": `${placement.inY * 46}px`,
    /*
     * How wide this hand actually is, which the round table does not need and
     * a phone cannot do without. On the felt a hand grows out of its own box
     * and the room round it absorbs that; in a row of seats there is no room
     * round it, so the layout has to know how many columns this player is
     * holding and which one is on the left.
     *
     * `--hand-unit` and `--hand-flat` are the two that need arithmetic: the
     * share of the space a hand is given that one card may take, gaps
     * included, laid out in two rows and in one. CSS cannot divide by a
     * variable, so the division is done here and multiplied there.
     */
    "--hand-cols": span.cols,
    "--hand-col0": span.first,
    "--hand-unit": span.unit,
    "--hand-slots": player.slots.length,
    "--hand-flat": span.flat,
  } as React.CSSProperties;

  return (
    <section
      className={classes.join(" ")}
      style={style}
      data-testid={`seat-${player.name}`}
      /*
       * The seat itself is an anchor as well as each card in it: a card that
       * flies out of somewhere that has since stopped existing - the drawn
       * card, once it has been played - still has to come from the right
       * part of the table.
       */
      data-anchor={`seat:${player.id}`}
      aria-label={`${player.name}'s hand`}
    >
      <header className="seat__head">
        {/*
          No crown here, unlike the lobby. Who set the table up stops being
          worth knowing the moment it is dealt: in a round the host is just
          another player, and a mark on one name is one more thing to read
          past at every seat.
        */}
        <span className="seat__name">
          {player.name}
          {/*
            The side they are on, where the table has sides.

            The host's crown is deliberately not here - who set the table up
            stops mattering once it is dealt - but a partner does not: with
            the scores totalled per side, which letter a seat holds is part of
            reading the table, and there is nowhere else in a round to see it.
          */}
          {player.team !== null && (
            <span
              className={`chip chip--team${player.team === myTeam ? " chip--team-mine" : ""}`}
              data-testid={`seat-team-${player.name}`}
            >
              {player.team}
            </span>
          )}
          {isYou && <span className="chip chip--quiet">you</span>}
        </span>
        <span className="seat__meta">
          {!player.connected && (
            <span className="chip chip--quiet" data-testid={`away-${player.name}`}>
              away
            </span>
          )}
          {player.calledCambio && <span className="chip chip--red">Cambio</span>}
          {player.score !== null && (
            <span className="seat__score" data-testid={`score-${player.name}`}>
              {player.score}
            </span>
          )}
        </span>
      </header>

      <div className="seat__play">
        <div className="seat__cards">
          {player.slots.map((slot, index) => {
            // A slot shows a face from one of two sources: the authoritative
            // view at the final reveal, or a peek we are being shown now.
            const peek = revealFor(player.id, index);
            const face: Card | null = slot.kind === "up" ? slot.card : peek;

            /*
             * A hole in a hand is drawn rather than skipped: the place a card
             * used to be is information, and leaving it blank is what stops
             * the three cards beside it from sliding into new positions the
             * player has not memorised. It still turns a face up for the
             * moment a slap reveals what left it.
             */
            if (slot.kind === "gap" && peek === null) {
              return (
                <span
                  key={`gap-${index}`}
                  className="card card--hole"
                  data-testid={`slot-${player.name}-${index}`}
                  data-anchor={`slot:${player.id}:${index}`}
                  data-hole=""
                  aria-label="an empty place in the hand"
                  style={{ "--slot-i": index, "--col": handPlace(index).col, "--row": handPlace(index).row } as React.CSSProperties}
                />
              );
            }

            return (
              <CardFace
                key={slot.kind === "gap" ? `gap-${index}` : slot.id}
                card={face}
                state={slot.kind === "gap" ? "idle" : targetable(index)}
                flash={flashFor(player.id, index)}
                onClick={() => onSlot(index)}
                testId={`slot-${player.name}-${index}`}
                anchor={`slot:${player.id}:${index}`}
                dealIndex={index}
                place={handPlace(index)}
                {...(isYou && slot.kind !== "gap" ? { label: String(index + 1) } : {})}
              />
            );
          })}
          {player.slots.length === 0 && <span className="seat__empty">no cards</span>}
        </div>

        {/*
          Face up only for its owner - or for the whole table when it came off
          the discard pile, which everyone watched go face up on the way out.
          Your own goes to the table's hand instead, so it can be big.
        */}
        {holding && !isYou && (
          <div
            className="seat__held"
            data-testid={`held-${player.name}`}
            /*
             * Kept in place, and kept measurable, while the card it threw is
             * still crossing the table - but not drawn, because that card is
             * now in the air. The row it stands in stays open with it, so
             * nothing in this hand moves under a card in flight.
             */
            data-settling={settling ? "" : undefined}
          >
            <CardFace card={heldCard} anchor={`held:${player.id}`} />
            <span className="seat__heldTag">{heldFromDiscard ? "taken" : "drawn"}</span>
          </div>
        )}
      </div>
    </section>
  );
}
