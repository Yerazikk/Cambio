import type { GameView, PlayerId, SlotView } from "./protocol.js";

/**
 * What a player's screen celebrates when the cards go over.
 *
 * `win` is the round being won and is never switched off - it says who took
 * it, which is information. `sixSeven` is the table's own joke, belongs to
 * fun mode, and is shown to the one player holding the hand and to nobody
 * else: it is not a result, it is a thing that happened to them.
 */
export type Celebration = "win" | "sixSeven";

/** The ranks a hand is showing. A hole and a face-down card show nothing. */
function facesIn(slots: readonly SlotView[]): (number | "joker")[] {
  return slots.flatMap((slot) => (slot.kind === "up" ? [slot.card.rank] : []));
}

/** Whether a hand holds both a six and a seven, which is the whole joke. */
export function isSixSeven(slots: readonly SlotView[]): boolean {
  const ranks = facesIn(slots);
  return ranks.includes(6) && ranks.includes(7);
}

/**
 * Whether this player, or the side they played for, took the round.
 *
 * A team wins as a team: everybody on the letter gets the confetti, the same
 * way everybody on it shares the score.
 */
export function wonRound(view: GameView, viewerId: PlayerId): boolean {
  const me = view.players.find((p) => p.id === viewerId);
  if (me === undefined) return false;
  if (view.winningTeam !== null) return me.team === view.winningTeam;
  return view.winnerId === viewerId;
}

/**
 * What to throw at this player's screen, if anything.
 *
 * Only ever one burst: a player who won the round holding a six and a seven
 * gets the sixes and sevens, because that is the rarer of the two things to
 * have happened and the one they will want to point at.
 */
export function celebrationFor(view: GameView, viewerId: PlayerId): Celebration | null {
  // Nothing to celebrate until the round has a result.
  if (view.winnerId === null && view.winningTeam === null) return null;

  const me = view.players.find((p) => p.id === viewerId);
  if (me === undefined) return null;

  if (view.funMode && isSixSeven(me.slots)) return "sixSeven";
  return wonRound(view, viewerId) ? "win" : null;
}
