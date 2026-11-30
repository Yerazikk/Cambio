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
  /** True when the Cambio caller failed to hold the lowest hand and was penalised. */
  callerPenalised: boolean;
};

/**
 * Settle a finished round.
 *
 * Two steps, in this order. First the hands are scored and the Cambio caller
 * is answered for individually: calling it is a bet on *your own* hand being
 * the lowest at the table, so a caller who was not lowest takes
 * `cambioPenalty` whether or not their partner saved the side.
 *
 * Then the round is won by a side rather than by a hand. At a table nobody has
 * picked partners at, every player is their own side and this is the plain
 * game: lowest hand wins. Where two players share a letter their hands are
 * added, and the lowest total takes it.
 *
 * The caller's side wins ties - taking the risk is what earns the tiebreak -
 * but only if the risk came off: a penalised caller's side settles ties by
 * seat order like anyone else's, so the outcome never depends on map
 * iteration order.
 */
export function settle(state: GameState): Settlement {
  const scores = rawScores(state);
  const caller = state.cambioCallerId;
  const lowest = Math.min(...scores.values());

  let callerPenalised = false;
  if (caller !== null) {
    const callerScore = scores.get(caller);
    if (callerScore !== undefined && callerScore > lowest) {
      scores.set(caller, callerScore + state.rules.cambioPenalty);
      callerPenalised = true;
    }
  }

  // A tiebreak the caller has not forfeited by being wrong about their hand.
  const favoured = callerPenalised ? null : caller;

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
    callerPenalised,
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
