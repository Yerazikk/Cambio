import {
  isInitialPeekSlot,
  powerFor,
  type Card,
  type CardId,
  type EngineAction,
  type ErrorCode,
  type Phase,
  type PlayerId,
  type Power,
  type ServerEvent,
  type SlapOutcome,
  type SlotRef,
  type TableEventKind,
} from "@cambio/shared";
import type { Rng } from "../rng.js";
import { settle } from "./score.js";
import {
  discardTopCard,
  forgetCard,
  handCards,
  handIsEmpty,
  isLocked,
  learn,
  sameSide,
  seatOf,
  topIsSealed,
  turnSeat,
  type GameState,
  type Seat,
} from "./state.js";

export type ReduceCtx = { now: number; rng: Rng };

/** An event plus who is entitled to receive it. Peeks go to one player only. */
export type Outbound = { to: PlayerId | "all"; event: ServerEvent };

export type ReduceResult =
  | { ok: true; state: GameState; out: Outbound[] }
  | { ok: false; code: ErrorCode; message: string };

function fail(code: ErrorCode, message: string): ReduceResult {
  return { ok: false, code, message };
}

/**
 * The whole rule surface, as one pure function. It reads no clock and no
 * randomness of its own - both arrive in `ctx` - so every rule below is
 * reproducible in a test without a server, a socket, or a timer.
 */
export function reduce(
  prev: GameState,
  actorId: PlayerId,
  action: EngineAction,
  ctx: ReduceCtx,
): ReduceResult {
  const result = applyAction(prev, actorId, action, ctx);
  // One place to bump the version, so no rule branch can forget to.
  if (result.ok) result.state.version = prev.version + 1;
  return result;
}

function applyAction(
  prev: GameState,
  actorId: PlayerId,
  action: EngineAction,
  ctx: ReduceCtx,
): ReduceResult {
  const state = structuredClone(prev);
  const out: Outbound[] = [];

  // The arbiter speaks for the system rather than for a player, and names the
  // slapper in the payload, so this is settled before any actor check. A
  // slapper who has since left the table is voided inside resolveSlap.
  if (action.a === "slapResolve") return resolveSlap(state, out, action);
  if (action.a === "slapForfeit") return forfeitSlap(state, out, action);
  /*
   * Only the turn clock sends this, and it is the one thing that may walk away
   * from a power the rules say is compulsory. A seat nobody is sitting in
   * would otherwise hold the table for the rest of the round.
   */
  if (action.a === "powerTimeout") {
    if (state.pendingPower === null) return fail("illegalAction", "there is no power to time out");
    endTurn(state, out, ctx);
    return { ok: true, state, out };
  }
  /*
   * Last call is over. Sent by the ending clock, and only ever once: a slap
   * that is still being settled when it fires keeps the table a moment longer
   * rather than having the cards turned over out from under it.
   */
  if (action.a === "roundEnd") {
    if (state.phase !== "lastCall") return fail("illegalAction", "the round is not ending");
    if (isLocked(state)) return fail("illegalAction", "a slap is still being settled");
    settleRound(state, out);
    return { ok: true, state, out };
  }

  const actor = seatOf(state, actorId);
  if (!actor) return fail("sessionInvalid", "you are not seated at this table");

  /*
   * A slap stops the table. Nothing but another slap is legal until the queue
   * has emptied, which is what makes "the game pauses while you pick" a rule
   * rather than a hint - the slapper is not racing the turn they interrupted.
   */
  if (isLocked(state) && !SLAP_ACTIONS.has(action.a)) {
    return fail("illegalAction", "the table is stopped while a slap is settled");
  }

  switch (action.a) {
    /* ------------------------------------------------- pre-round study */

    case "initialPeek": {
      if (state.phase !== "study") return fail("illegalAction", "the study phase is over");
      if (actor.ready) return fail("illegalAction", "you already finished studying");
      if (actor.initialPeeked.length >= actor.initialPeeks) {
        return fail("illegalAction", `you may only study ${actor.initialPeeks} cards`);
      }
      const cardId = heldInSlot(actor, action.slot);
      if (cardId === null) return fail("badSlot", `you have no card in slot ${action.slot}`);
      /*
       * How many a player studies is theirs to set, but which ones is not:
       * the hand fills from the row nearest them, so two players who studied
       * the same number studied the same positions.
       */
      if (!isInitialPeekSlot(action.slot, actor.hand.length, actor.initialPeeks)) {
        return fail("badSlot", "that card is not one of yours to study");
      }
      if (actor.initialPeeked.includes(action.slot)) {
        return fail("illegalAction", "you have already studied that card");
      }

      actor.initialPeeked.push(action.slot);
      /*
       * No clock on this one. The opening two cards are the hand you play
       * the round from, and putting the same four seconds on them as on a
       * seven's peek meant the first card you looked at could flip back
       * while you were still choosing the second - and punished whoever was
       * slowest to find the table. They stay up until everyone is ready,
       * which is the moment the round actually starts.
       */
      reveal(state, out, actorId, actorId, action.slot, cardId, true, 0);
      return { ok: true, state, out };
    }

    case "readyUp": {
      if (state.phase !== "study") return fail("illegalAction", "the study phase is over");
      /*
       * You cannot call yourself ready without having looked at the cards you
       * asked to look at. What you start the round knowing is not an optional
       * extra, it is the hand you play from - so a player who hit Ready
       * before finding out what they held had thrown the round away before
       * the first turn. A player who asked for no study has nothing to do
       * here and is ready the moment the cards land.
       */
      if (actor.initialPeeked.length < actor.initialPeeks) {
        return fail("illegalAction", `look at your ${actor.initialPeeks} cards first`);
      }
      actor.ready = true;
      if (state.seats.every((s) => s.ready)) {
        state.phase = "awaitingAction";
        // Who opens was drawn when the round was dealt. Starting from seat
        // zero here would have thrown that away and handed every opening
        // back to the host.
        state.turnEndsAt = turnDeadline(state, ctx);
      }
      return { ok: true, state, out };
    }

    /* ----------------------------------------------------- turn start */

    case "drawDeck": {
      const guard = requireTurn(state, actorId, "awaitingAction");
      if (guard) return guard;
      /*
       * The deck is dealt once and never comes back. Reaching for a card that
       * is not there is what ends a round nobody called Cambio in - and what
       * ends is the round, not just the turn, so it goes through
       * `beginEnding` and the table gets its few seconds to slap.
       */
      const cardId = state.deck.pop();
      if (cardId === undefined) {
        beginEnding(state, out, ctx);
        return { ok: true, state, out };
      }

      state.held = { cardId, fromDiscard: false };
      state.phase = "holdingCard";
      // You see what you draw, so you know it from here on.
      learn(state, cardId, actorId);
      announce(out, "draw", actorId);
      extendTurn(state, ctx);
      return { ok: true, state, out };
    }

    case "drawDiscard": {
      const guard = requireTurn(state, actorId, "awaitingAction");
      if (guard) return guard;
      /*
       * A card off the pile has to be swapped into the hand, so an empty hand
       * has nowhere to put one - taking it would strand the turn holding a
       * card it had no legal move for. The deck is still open to them.
       */
      if (handIsEmpty(actor)) {
        return fail("illegalAction", "you have no cards to swap a taken card into");
      }
      const cardId = state.discard.pop();
      if (cardId === undefined) return fail("illegalAction", "the discard pile is empty");

      state.held = { cardId, fromDiscard: true };
      state.phase = "holdingCard";
      learn(state, cardId, actorId);
      announce(out, "take", actorId);
      extendTurn(state, ctx);
      return { ok: true, state, out };
    }

    case "callCambio": {
      const guard = requireTurn(state, actorId, "awaitingAction");
      if (guard) return guard;
      if (state.cambioCallerId !== null) return fail("illegalAction", "Cambio has already been called");

      state.cambioCallerId = actorId;
      actor.calledCambio = true;
      // Everyone else gets exactly one more turn. The count is seat count rather
      // than seat count minus one because ending the calling turn immediately
      // below spends one of them, and the caller does not get a final turn.
      state.finalTurnsRemaining = state.seats.length;
      announce(out, "cambio", actorId);
      endTurn(state, out, ctx);
      return { ok: true, state, out };
    }

    /* -------------------------------------------------- holding a card */

    case "swapWithSlot": {
      const guard = requireTurn(state, actorId, "holdingCard");
      if (guard) return guard;
      const held = state.held;
      if (held === null) return fail("illegalAction", "you are not holding a card");
      const displaced = heldInSlot(actor, action.slot);
      if (displaced === null) return fail("badSlot", `you have no card in slot ${action.slot}`);

      actor.hand[action.slot] = held.cardId;
      state.discard.push(displaced);
      // The displaced card is now face up for everyone, so per-player knowledge
      // of it stops being meaningful.
      forgetCard(state, displaced);
      state.held = null;
      announce(out, "replace", actorId, [{ ownerId: actorId, slot: action.slot }]);
      endTurn(state, out, ctx);
      return { ok: true, state, out };
    }

    case "discardDrawn": {
      const guard = requireTurn(state, actorId, "holdingCard");
      if (guard) return guard;
      const held = state.held;
      if (held === null) return fail("illegalAction", "you are not holding a card");
      if (held.fromDiscard) {
        return fail("illegalAction", "a card taken from the discard pile must be swapped into your hand");
      }

      state.discard.push(held.cardId);
      forgetCard(state, held.cardId);
      state.held = null;
      announce(out, "discard", actorId);

      const card = state.cards.get(held.cardId);
      const power = card ? powerFor(card.rank) : null;
      if (power === null || !powerHasTarget(state, actor, power)) {
        endTurn(state, out, ctx);
        return { ok: true, state, out };
      }

      // Only a card discarded straight from the deck triggers its power.
      state.pendingPower = power;
      state.kingPicks = [];
      state.phase = phaseForPower(power);
      // A power is a second decision, so it gets its own time to make it in.
      extendTurn(state, ctx);
      return { ok: true, state, out };
    }

    /* ------------------------------------------------------- powers */

    case "peekOwn": {
      const guard = requireTurn(state, actorId, "powerPeekOwn");
      if (guard) return guard;
      const cardId = heldInSlot(actor, action.slot);
      if (cardId === null) return fail("badSlot", `you have no card in slot ${action.slot}`);

      reveal(state, out, actorId, actorId, action.slot, cardId);
      endTurn(state, out, ctx);
      return { ok: true, state, out };
    }

    case "peekOther": {
      const guard = requireTurn(state, actorId, "powerPeekOther");
      if (guard) return guard;

      // A nine or ten must target an opponent.
      if (action.playerId === actorId) {
        return fail("badTarget", "this power looks at another player's card");
      }
      const target = seatOf(state, action.playerId);
      if (!target) return fail("badTarget", "no such player");
      const cardId = heldInSlot(target, action.slot);
      if (cardId === null) return fail("badSlot", `${target.name} has no card in slot ${action.slot}`);

      reveal(state, out, actorId, action.playerId, action.slot, cardId);
      endTurn(state, out, ctx);
      return { ok: true, state, out };
    }

    /* ---------------------------------------------------------------- king */

    /*
     * A king names two cards, is shown both at once, and only then decides
     * whether to trade them.
     *
     * Looking at one and having to commit before seeing the other was never
     * the bargain: the whole value of a king is that it gets to compare, and
     * comparing means both faces up at the same moment.
     */
    case "kingPick": {
      const guard = requireTurn(state, actorId, "powerKing");
      if (guard) return guard;
      if (state.kingPicks.length >= 2) return fail("illegalAction", "you have already named two cards");

      const target = seatOf(state, action.playerId);
      if (!target) return fail("badTarget", "no such player");
      const cardId = heldInSlot(target, action.slot);
      if (cardId === null) return fail("badSlot", `${target.name} has no card in slot ${action.slot}`);
      if (state.kingPicks.some((p) => p.ownerId === action.playerId && p.slot === action.slot)) {
        return fail("badTarget", "pick two different cards");
      }

      state.kingPicks.push({ ownerId: action.playerId, slot: action.slot });
      // Naming a card is public, the way any card being touched is. Nothing
      // is shown until both are named: the two faces go up together, or the
      // comparison the king is for does not happen.
      announce(out, "peek", actorId, [{ ownerId: action.playerId, slot: action.slot }]);

      if (state.kingPicks.length < 2) {
        extendTurn(state, ctx);
        return { ok: true, state, out };
      }

      /*
       * Both faces go up with no clock on them. A peek elsewhere is a glance
       * you have to remember, but a king's look is the input to a decision it
       * is still being asked to make - having the cards turn back over while
       * the swap-or-keep buttons are still on screen would be asking for the
       * comparison and then taking it away. They go down when the choice is
       * answered and the phase is over.
       */
      for (const pick of state.kingPicks) {
        const seat = seatOf(state, pick.ownerId);
        const id = seat === undefined ? null : heldInSlot(seat, pick.slot);
        if (id !== null) reveal(state, out, actorId, pick.ownerId, pick.slot, id, false, 0);
      }
      state.phase = "powerKingChoice";
      extendTurn(state, ctx);
      return { ok: true, state, out };
    }

    case "kingSwap": {
      const guard = requireTurn(state, actorId, "powerKingChoice");
      if (guard) return guard;
      const [a, b] = state.kingPicks;
      if (a === undefined || b === undefined) return fail("illegalAction", "name two cards first");
      return applySwap(state, out, ctx, actorId, a.ownerId, a.slot, b.ownerId, b.slot);
    }

    case "freeSwap": {
      // Jacks and queens only. A king swaps the two cards it looked at, which
      // it already knows, so it has its own move rather than naming them again.
      const guard = requireTurn(state, actorId, "powerFreeSwap");
      if (guard) return guard;

      // Neither end has to be the actor's: two of yours, two of theirs, or one
      // of each. The only pair that cannot be named is one card twice.
      if (action.aId === action.bId && action.aSlot === action.bSlot) {
        return fail("badTarget", "pick two different cards");
      }
      return applySwap(state, out, ctx, actorId, action.aId, action.aSlot, action.bId, action.bSlot);
    }

    case "forfeitPower": {
      /*
       * A power you triggered is a power you use. Discarding a seven from the
       * deck is a decision with a consequence, and being able to shrug it off
       * would take the consequence away - so declining is only a move at a
       * table whose host has chosen to allow it.
       */
      if (!state.rules.optionalPowers) {
        return fail("illegalAction", "this table plays powers out - you have to use it");
      }
      if (state.pendingPower === null) return fail("illegalAction", "you have no power to decline");
      if (turnSeat(state)?.id !== actorId) return fail("notYourTurn", "it is not your turn");
      endTurn(state, out, ctx);
      return { ok: true, state, out };
    }

    case "kingSkip": {
      const guard = requireTurn(state, actorId, "powerKingChoice");
      if (guard) return guard;
      /*
       * Keeping both cards is not declining the king's power - it is the
       * power. A king buys you a look at two cards and the right to decide
       * about them, and deciding to leave them is one of the two answers, so
       * it is legal at every table whatever the host set Powers to.
       */
      endTurn(state, out, ctx);
      return { ok: true, state, out };
    }

    /* --------------------------------------------------------- slapping */

    case "slap":
    case "slapClaim": {
      // Slaps never reach the reducer directly: the arbiter orders them into a
      // queue and feeds back a `slapResolve` for each one the queue reaches.
      return fail("illegalAction", "slaps are resolved by the arbiter");
    }

    case "slapGive": {
      if (state.phase !== "slapGiveCard" || state.slapGiveFor === null) {
        return fail("illegalAction", "you do not owe anyone a card");
      }
      if (state.slapGiveFor.slapperId !== actorId) {
        return fail("illegalAction", "you are not the player who owes a card");
      }
      const target = seatOf(state, state.slapGiveFor.targetId);
      if (!target) return fail("badTarget", "no such player");
      const cardId = heldInSlot(actor, action.slot);
      if (cardId === null) return fail("badSlot", `you have no card in slot ${action.slot}`);

      /*
       * The card goes into the hole the slap just made, rather than onto the
       * end of the hand. That is the place it is owed for, and it keeps every
       * other card in that hand where its owner last saw it.
       */
      const into = state.slapGiveFor.slot;
      actor.hand[action.slot] = null;
      target.hand[into] = cardId;
      // Both ends are worth watching: the hole one card left, and the hole
      // the other one filled.
      announce(out, "give", actorId, [
        { ownerId: actorId, slot: action.slot },
        { ownerId: target.id, slot: into },
      ]);
      state.slapGiveFor = null;
      // The slap interrupted a turn in progress; put the table back where it was.
      state.phase = phaseAfterSlapGive(state);
      return { ok: true, state, out };
    }

    default: {
      const never: never = action;
      return fail("malformed", `unknown action: ${JSON.stringify(never)}`);
    }
  }
}

/* --------------------------------------------------------------- helpers */

/** The only moves a stopped table still accepts. */
const SLAP_ACTIONS: ReadonlySet<string> = new Set(["slap", "slapClaim", "slapGive"]);

function requireTurn(state: GameState, actorId: PlayerId, phase: Phase): ReduceResult | null {
  if (state.phase !== phase) {
    return fail("illegalAction", `you cannot do that while the table is "${state.phase}"`);
  }
  if (turnSeat(state)?.id !== actorId) return fail("notYourTurn", "it is not your turn");
  return null;
}

/**
 * Tell the whole table what just happened, in the terms it would have seen
 * across a real one: the gesture, who made it, and which cards it touched.
 * Never a face - those still go only to whoever is entitled to them.
 */
function announce(out: Outbound[], kind: TableEventKind, byId: PlayerId, slots: SlotRef[] = []): void {
  out.push({ to: "all", event: { t: "table.event", kind, byId, slots } });
}

/**
 * Show one card to one player.
 *
 * `tell` is what the rest of the table is told. It is normally on - which card
 * you looked at is public even though its face is not, because everyone
 * watches you pick one up - and off only where the gesture has already been
 * announced, as it has for each of a king's two picks.
 */
function reveal(
  state: GameState,
  out: Outbound[],
  viewerId: PlayerId,
  ownerId: PlayerId,
  slot: number,
  cardId: CardId,
  tell = true,
  ttlMs: number = state.rules.peekMs,
): void {
  learn(state, cardId, viewerId);
  const card = state.cards.get(cardId);
  if (card) {
    out.push({
      to: viewerId,
      event: { t: "card.revealed", ownerId, slot, card, ttlMs },
    });
  }
  // What you saw stays yours to remember, and `PlayerView.peeked` still keeps
  // your study choices to yourself.
  if (tell) announce(out, "peek", viewerId, [{ ownerId, slot }]);
}

/**
 * Exchange two cards anywhere on the table. Every swapping power allows any
 * pair, so this only has to find both ends and move them.
 */
function applySwap(
  state: GameState,
  out: Outbound[],
  ctx: ReduceCtx,
  actorId: PlayerId,
  aId: PlayerId,
  aSlot: number,
  bId: PlayerId,
  bSlot: number,
): ReduceResult {
  const a = seatOf(state, aId);
  const b = seatOf(state, bId);
  if (!a || !b) return fail("badTarget", "no such player");

  const aCard = heldInSlot(a, aSlot);
  const bCard = heldInSlot(b, bSlot);
  if (aCard === null) return fail("badSlot", `${a.name} has no card in slot ${aSlot}`);
  if (bCard === null) return fail("badSlot", `${b.name} has no card in slot ${bSlot}`);

  // Knowledge is keyed on the card, so whoever knew these cards still knows
  // them in their new homes without any bookkeeping here.
  a.hand[aSlot] = bCard;
  b.hand[bSlot] = aCard;

  announce(out, "swap", actorId, [
    { ownerId: aId, slot: aSlot },
    { ownerId: bId, slot: bSlot },
  ]);
  endTurn(state, out, ctx);
  return { ok: true, state, out };
}

/**
 * Play out one slap.
 *
 * The arbiter feeds these in queue order and stops at the first that lands, so
 * this only ever sees a slap it is genuinely that player's turn to make.
 */
function resolveSlap(
  state: GameState,
  out: Outbound[],
  action: Extract<EngineAction, { a: "slapResolve" }>,
): ReduceResult {
  const { slapperId, targetId, slot, marginMs } = action;
  /*
   * `card` goes to the whole table, not just the slapper.
   *
   * Slapping is a card being turned face up in front of everybody, so the
   * whole table reads it - and that holds whether the slap was right or
   * wrong. A wrong slap puts the card back in the hand it came from, but it
   * does not put the secret back: everyone has seen it now, which is a good
   * deal more of a penalty than the extra card is.
   */
  const resolved = (outcome: SlapOutcome, card: Card | null = null): Outbound => ({
    to: "all",
    event: { t: "slap.resolved", slapperId, targetId, slot, outcome, card, endedById: null, marginMs },
  });

  const slapper = seatOf(state, slapperId);
  const target = seatOf(state, targetId);
  const top = discardTopCard(state);
  const cardId = target === undefined ? null : heldInSlot(target, slot);
  const card = cardId === null ? undefined : state.cards.get(cardId);

  if (!slapper || !target || !top || cardId === null || card === undefined) {
    out.push(resolved("noLongerValid"));
    return { ok: true, state, out };
  }

  /*
   * A card a slap put on the pile is not a target for the next one. The slap
   * that put it there answered the card underneath it, and this table does
   * not let a second player pile onto the same spot - see `topIsSealed`.
   */
  if (topIsSealed(state)) {
    out.push(resolved("sealedTop"));
    return { ok: true, state, out };
  }

  /*
   * You cannot slap your own partner with nothing in your hand.
   *
   * Slapping another player's card costs you one of yours, and an empty hand
   * pays that debt off the deck instead - which against an opponent is a
   * real price, since they get a card they did not have. Against a partner it
   * is not a price at all: the two of you are totalled as one side, so it
   * would be a way to shed your own side's points for nothing. The slap is
   * waved away rather than punished - it was never playable, and a card that
   * was never turned over gives nothing away.
   */
  if (handIsEmpty(slapper) && targetId !== slapperId && sameSide(slapper, target)) {
    out.push(resolved("cannotPayPartner"));
    return { ok: true, state, out };
  }

  if (card.rank !== top.rank) {
    // A wrong slap costs you a card off the deck, face down - you do not even
    // get to see what you were given - and hands the slap on to whoever is
    // next in the queue. The card you turned over stays yours, now that
    // everyone has read it.
    dealPenalty(state, out, slapper);
    out.push(resolved("wrongRankPenalty", card));
    return { ok: true, state, out };
  }

  // The card leaves a hole rather than closing the hand up behind it.
  target.hand[slot] = null;
  state.discard.push(cardId);
  forgetCard(state, cardId);
  // And it seals the pile behind it, so the next slap has to wait for a card
  // played off a turn.
  state.slapSealedId = cardId;

  if (targetId === slapperId) {
    out.push(resolved("ownCardDiscarded", card));
    /*
     * Emptying your hand does not end the round. Zero cards is the best hand
     * at the table - there is nothing left in it to score against you - but
     * the round runs until Cambio is called or the deck gives out, and an
     * empty-handed player keeps their seat in the order the whole way: they
     * draw, they discard, they play whatever power they turn up, and a slap
     * of theirs that misses puts a card straight back in their hand.
     */
    return { ok: true, state, out };
  }

  /*
   * Slapping someone else's card means handing one of yours over in its
   * place, and it goes into the hole this slap just made - but an empty hand
   * has nothing in it to hand over. The top of the deck pays instead, face
   * down into that same hole.
   *
   * It keeps the slap honest. A player with no cards is the one player a debt
   * could not touch, and letting them strip an opponent for free made zero
   * cards the best place in the round to slap from. Off the deck the target
   * still gets a card they did not have, and neither of them knows what it
   * is. Nobody has to pick it, so the table is never stopped for a payment
   * that was not a choice.
   *
   * A deck with nothing left in it pays nothing. The round is on its way out
   * by then, and there is nowhere else to take a card from.
   */
  if (handIsEmpty(slapper)) {
    out.push(resolved("otherCardDiscarded", card));
    const paid = state.deck.pop();
    if (paid !== undefined) {
      target.hand[slot] = paid;
      // Announced after the slap resolves, so the card leaves the hole on
      // screen before the one that replaces it arrives in it.
      announce(out, "penalty", targetId, [{ ownerId: targetId, slot }]);
    }
    return { ok: true, state, out };
  }

  state.slapGiveFor = { slapperId, targetId, slot };
  state.phase = "slapGiveCard";
  out.push(resolved("otherCardDiscarded", card));
  return { ok: true, state, out };
}

/**
 * The holder of the lock ran out of time without naming a card.
 *
 * It costs exactly what a wrong slap costs. Stopping the table is the slap's
 * privilege; keeping it stopped for nothing is not.
 */
function forfeitSlap(
  state: GameState,
  out: Outbound[],
  action: Extract<EngineAction, { a: "slapForfeit" }>,
): ReduceResult {
  const { slapperId } = action;
  const slapper = seatOf(state, slapperId);
  if (!slapper) {
    out.push({
      to: "all",
      event: {
        t: "slap.resolved",
        slapperId,
        targetId: slapperId,
        slot: 0,
        outcome: "noLongerValid",
        card: null,
        endedById: null,
        marginMs: null,
      },
    });
    return { ok: true, state, out };
  }

  dealPenalty(state, out, slapper);
  out.push({
    to: "all",
    event: {
      t: "slap.resolved",
      slapperId,
      targetId: slapperId,
      slot: 0,
      outcome: "noPickPenalty",
      card: null,
      endedById: null,
      marginMs: null,
    },
  });
  return { ok: true, state, out };
}

/** Whether a settled slap was right, and so ends the queue behind it. */
export function slapLanded(outcome: SlapOutcome): boolean {
  return outcome === "ownCardDiscarded" || outcome === "otherCardDiscarded";
}

/**
 * Whether a power has anything at all to point at.
 *
 * Hands empty mid-round now that running out of cards no longer ends one, so
 * a seven can come up for a player with nothing of their own left to look at,
 * and late in the deck there may not be two cards on the whole table for a
 * jack to trade. A power with no legal target is not a decision to make, and
 * leaving it pending left the turn sitting there until the clock walked it
 * off - which read, from every other seat, as the table having hung.
 */
function powerHasTarget(state: GameState, actor: Seat, power: Power): boolean {
  switch (power) {
    case "peekOwn":
      return !handIsEmpty(actor);
    case "peekOther":
      return state.seats.some((seat) => seat.id !== actor.id && !handIsEmpty(seat));
    case "freeSwap":
    case "king":
      // Either end of a trade may be anybody's, so all one needs is two cards
      // somewhere on the table.
      return state.seats.reduce((n, seat) => n + handCards(seat).length, 0) >= 2;
  }
}

/** The phase a power waits in while the player resolves it. */
function phaseForPower(power: Power): Phase {
  switch (power) {
    case "peekOwn":
      return "powerPeekOwn";
    case "peekOther":
      return "powerPeekOther";
    case "freeSwap":
      return "powerFreeSwap";
    case "king":
      return "powerKing";
  }
}

/** The card in a slot, or null for a hole or for no such slot at all. */
function heldInSlot(seat: Seat, slot: number): CardId | null {
  return seat.hand[slot] ?? null;
}

/**
 * Deal a card off the deck as a penalty, face down. It goes on the end of the
 * hand rather than into a hole: a penalty is a card you have been given, not
 * one you have got back, and the holes stay where they are.
 *
 * A deck with nothing left in it costs the slapper nothing. The round is on
 * its way out by then, and there is no pile to go back to for one.
 */
function dealPenalty(state: GameState, out: Outbound[], seat: Seat): void {
  const penalty = state.deck.pop();
  if (penalty === undefined) return;
  seat.hand.push(penalty);
  announce(out, "penalty", seat.id, [{ ownerId: seat.id, slot: seat.hand.length - 1 }]);
}

/**
 * Put more time on the current turn's clock.
 *
 * Called for each step of a turn that does not end it. The clock exists to
 * move along a seat nobody is sitting in, and somebody who has just drawn a
 * card and is deciding what to do with it is plainly not that seat - so the
 * decision they are in the middle of gets its own budget rather than eating
 * the one the turn started with.
 */
function extendTurn(state: GameState, ctx: ReduceCtx): void {
  if (state.turnEndsAt === null || state.rules.turnBonusMs <= 0) return;
  /*
   * Added to what is left, not set as a floor under it. A player who has
   * spent forty of their forty-five seconds deciding and then draws has
   * earned the fifteen as much as one who answered at once - more, if
   * anything - and a floor would quietly give them nothing.
   *
   * It cannot run away: a turn is at most a draw, what to do with it, and a
   * power, so there are only ever a few of these in a row.
   */
  state.turnEndsAt = Math.max(state.turnEndsAt, ctx.now) + state.rules.turnBonusMs;
}

/** Where the table returns to once a slapper has paid their card. */
function phaseAfterSlapGive(state: GameState): Phase {
  /*
   * Back to last call, not back to the game.
   *
   * A slap during last call takes the phase for itself while the card is
   * handed over, and the round has to be put back where it was afterwards -
   * otherwise paying the debt restarts a round that had already ended, and
   * the ending clock has nothing left to fire against.
   */
  if (state.endingAt !== null) return "lastCall";
  if (state.held !== null) return "holdingCard";
  if (state.pendingPower === null) return "awaitingAction";
  // A king that had already named both cards goes back to its choice, not to
  // the start of its picking.
  if (state.pendingPower === "king" && state.kingPicks.length >= 2) return "powerKingChoice";
  return phaseForPower(state.pendingPower);
}

function turnDeadline(state: GameState, ctx: ReduceCtx): number | null {
  return state.rules.turnMs > 0 ? ctx.now + state.rules.turnMs : null;
}

function endTurn(state: GameState, out: Outbound[], ctx: ReduceCtx): void {
  state.held = null;
  state.pendingPower = null;
  state.kingPicks = [];

  if (state.finalTurnsRemaining !== null) {
    state.finalTurnsRemaining -= 1;
    if (state.finalTurnsRemaining <= 0) {
      beginEnding(state, out, ctx);
      return;
    }
  }

  state.turnIndex = nextSeatIndex(state);
  state.phase = "awaitingAction";
  state.turnEndsAt = turnDeadline(state, ctx);
}

/** Skip players who have dropped, so a disconnect cannot stall the table. */
function nextSeatIndex(state: GameState): number {
  const count = state.seats.length;
  for (let step = 1; step <= count; step++) {
    const index = (state.turnIndex + step) % count;
    if (state.seats[index]?.connected === true) return index;
  }
  return state.turnIndex;
}

/**
 * Start the round ending, rather than ending it.
 *
 * Both ways a round finishes - the last turn after a Cambio call, a draw
 * against a deck with nothing left in it - come through here, and neither
 * settles anything yet. The table stops taking turns and gets `endGraceMs` to
 * slap, because the move that ended the round is the one most worth slapping
 * and settling in the same breath took it away from everybody.
 *
 * Idempotent: a second ending condition inside last call - the likely case,
 * since slapping is exactly what last call is for - leaves the first deadline
 * alone rather than extending the round every time somebody lands one.
 */
function beginEnding(state: GameState, out: Outbound[], ctx: ReduceCtx): void {
  if (state.phase === "showdown" || state.phase === "finished") return;
  // Already ending - including mid-slap, where the phase is the slap's but
  // the round is still on its way out. The deadline belongs to the round, so
  // a second ending condition inside the window must not push it back.
  if (state.endingAt !== null) return;

  // A grace of zero is "settle at once", which is what the engine tests and
  // any table that wants the old behaviour ask for.
  if (state.rules.endGraceMs <= 0) {
    settleRound(state, out);
    return;
  }

  state.phase = "lastCall";
  state.held = null;
  state.pendingPower = null;
  state.kingPicks = [];
  state.turnEndsAt = null;
  state.endingAt = ctx.now + state.rules.endGraceMs;
  announce(out, "lastCall", state.seats[state.turnIndex]?.id ?? state.hostId);
}

/** Turn every hand over and settle the scores. The table stays on screen. */
function settleRound(state: GameState, out: Outbound[]): void {
  state.phase = "showdown";
  state.held = null;
  state.pendingPower = null;
  state.kingPicks = [];
  state.slapGiveFor = null;
  state.slapLock = null;
  state.turnEndsAt = null;
  state.endingAt = null;

  const result = settle(state);
  state.scores = result.scores;
  state.winnerId = result.winnerId;
  state.winningTeam = result.winningTeam;

  out.push({
    to: "all",
    event: {
      t: "game.over",
      winnerId: result.winnerId,
      winningTeam: result.winningTeam,
      scores: [...result.scores.entries()].map(([playerId, score]) => ({ playerId, score })),
    },
  });
}
