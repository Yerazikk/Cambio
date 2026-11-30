import { sidesOf, type Card, type CardId, type PlayerId, type TeamId } from "@cambio/shared";
import type { GameState, Seat } from "./state.js";

/** A hand's points. Holes - places a card has left - are worth nothing. */
export function handScore(hand: readonly (CardId | null)[], cards: ReadonlyMap<CardId, Card>): number {
  let total = 0;
  for (const id of hand) {
    if (id === null) continue;
    const card = cards.get(id);
    if (card !== undefined) total += card.points;
  }
  return total;
}

export function rawScores(state: GameState): Map<PlayerId, number> {
  const out = new Map<PlayerId, number>();
  for (const seat of state.seats) out.set(seat.id, handScore(seat.hand, state.cards));
  return out;
}

export type Settlement = {
  scores: Map<PlayerId, number>;
  winnerId: PlayerId;
  /** The side that took the round, or null when the table was not playing teams. */
  winningTeam: TeamId | null;
  /**
   * True when the Cambio caller did not hold the lowest hand at the table.
   *
   * It costs them no points - calling is free - but it does cost them the
   * tiebreak, which is the whole of what the call is worth when it comes off.
   */
  callerMissed: boolean;
};

/**
 * Settle a finished round.
 *
 * A hand is worth what is in it and nothing else. Calling Cambio adds nothing
 * to the caller's score - the call is free, and being wrong about it is its
 * own answer, since a caller who was not lowest has simply ended the round on
 * a hand that loses.
 *
 * The round is won by a side rather than by a hand. At a table nobody has
 * picked partners at, every player is their own side and this is the plain
 * game: lowest hand wins. Where two players share a letter their hands are
 * added, and the lowest total takes it.
 *
 * What the call *is* worth is the tiebreak, and only if the bet came off:
 * calling is a bet on your own hand being the lowest at the table, so a
 * caller who missed settles ties by seat order like anyone else - whether or
 * not a partner's hand saved the side. That keeps the outcome off map
 * iteration order too.
 */
export function settle(state: GameState): Settlement {
  const scores = rawScores(state);
  const caller = state.cambioCallerId;
  const lowest = Math.min(...scores.values());

  const callerScore = caller === null ? undefined : scores.get(caller);
  const callerMissed = callerScore !== undefined && callerScore > lowest;

  // A tiebreak the caller has not forfeited by being wrong about their hand.
  const favoured = callerMissed ? null : caller;

  const totals = sidesOf(state.seats).map((side) => ({
    side,
    total: side.members.reduce((sum, seat) => sum + (scores.get(seat.id) ?? 0), 0),
  }));

  let best = totals[0];
  if (best === undefined) throw new Error("cannot settle a round with no seats");
  for (const entry of totals) {
    const lower = entry.total < best.total;
    const tiedAndFavoured =
      entry.total === best.total && favoured !== null && entry.side.members.some((m) => m.id === favoured);
    if (lower || tiedAndFavoured) best = entry;
  }

  return {
    scores,
    winnerId: bestHandIn(best.side.members, scores, favoured).id,
    winningTeam: best.side.team,
    callerMissed,
  };
}

/**
 * Who, within the winning side, actually held the winning hand - the seat the
 * crown goes on. For a side of one that is the player; for a team it is their
 * lowest hand, with the caller taking ties there too, and seat order deciding
 * the rest.
 */
function bestHandIn(
  members: readonly Seat[],
  scores: ReadonlyMap<PlayerId, number>,
  favoured: PlayerId | null,
): Seat {
  let best = members[0];
  if (best === undefined) throw new Error("cannot settle a round with an empty side");
  for (const seat of members) {
    const score = scores.get(seat.id) ?? 0;
    const bestScore = scores.get(best.id) ?? 0;
    if (score < bestScore || (score === bestScore && seat.id === favoured)) best = seat;
  }
  return best;
}
