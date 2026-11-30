import { describe, expect, it } from "vitest";
import type { SlapOutcome } from "@cambio/shared";
import { reduce, slapLanded, type ReduceCtx } from "../../src/engine/reduce.js";
import { slapOpen, topIsSealed, type GameState } from "../../src/engine/state.js";
import { mulberry32 } from "../../src/rng.js";
import { fixture } from "../helpers.js";

const ctx: ReduceCtx = { now: 2_000, rng: mulberry32(9) };

/** The discard top is a five, so any five in a hand is a legal slap target. */
function table(): GameState {
  return fixture({
    hands: { ana: ["S5", "S2", "S3"], bo: ["C5", "C7", "C8"], cy: ["D9", "D10"] },
    discard: ["H5"],
    deck: ["S13", "S12"],
  });
}

function resolve(
  state: GameState,
  slapperId: string,
  targetId: string,
  slot: number,
  marginMs: number | null = 12,
) {
  const result = reduce(state, slapperId, { a: "slapResolve", slapperId, targetId, slot, marginMs }, ctx);
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  const event = result.out.find((o) => o.event.t === "slap.resolved")?.event;
  if (event?.t !== "slap.resolved") throw new Error("no slap.resolved event was emitted");
  return { state: result.state, event, out: result.out };
}

function outcomeOf(state: GameState, slapperId: string, targetId: string, slot: number): SlapOutcome {
  return resolve(state, slapperId, targetId, slot).event.outcome;
}

describe("slapping your own card", () => {
  /*
   * The card goes, and its place stays. A hand that closed up behind a slap
   * would move every card the player had memorised, which is the one thing a
   * memory game must never do to them.
   */
  it("discards it and leaves a hole where it was", () => {
    const { state, event } = resolve(table(), "ana", "ana", 0);

    expect(event.outcome).toBe("ownCardDiscarded");
    expect(state.seats[0]?.hand).toEqual([null, "S2", "S3"]);
    expect(state.discard).toEqual(["H5", "S5"]);
  });

  /** The face goes to the whole table: it is on the pile now, so it is public. */
  it("shows the card it turned over to everyone", () => {
    const { event, out } = resolve(table(), "ana", "ana", 0);

    expect(event.card?.id).toBe("S5");
    expect(out.every((o) => o.to === "all")).toBe(true);
  });

  it("broadcasts the result to everyone, with the margin", () => {
    const { event, out } = resolve(table(), "ana", "ana", 0, 15);

    expect(out.every((o) => o.to === "all")).toBe(true);
    expect(event.slapperId).toBe("ana");
    expect(event.marginMs).toBe(15);
  });

  it("does not end the round when it empties your hand", () => {
    const state = fixture({
      hands: { ana: ["S5"], bo: ["C7", "C8"] },
      discard: ["H5"],
      deck: ["S2", "S3"],
    });
    const result = resolve(state, "ana", "ana", 0);

    /*
     * Zero cards is the best hand at the table - there is nothing left in it
     * to score - but it is not the end of the round. The round runs until
     * Cambio is called or the deck gives out, and the player with nothing
     * keeps their seat in the order the whole way.
     */
    // A hand of nothing but holes is a hand of no cards.
    expect(result.state.seats[0]?.hand).toEqual([null]);
    expect(result.state.phase).toBe("awaitingAction");
    expect(result.state.endingAt).toBeNull();
    expect(result.state.scores).toBeNull();

    // And the turn she is in the middle of is still hers to play.
    const drawn = reduce(result.state, "ana", { a: "drawDeck" }, ctx);
    if (!drawn.ok) throw new Error(drawn.message);
    expect(drawn.state.phase).toBe("holdingCard");
  });

  /**
   * A slap during last call takes the phase for itself while the card it owes
   * is handed over. Putting the table back to `awaitingAction` afterwards
   * restarted a round that had already ended - and left the ending clock
   * with nothing to fire against, so the round could never end at all.
   */
  it("goes back to last call after a slap debt is paid, not back to the game", () => {
    const state = fixture({
      hands: { ana: ["S5"], bo: ["C5", "C7"], cy: ["D5", "D7"] },
      discard: ["H5"],
      deck: [],
      rules: { chainSlaps: true },
    });
    // Ana reaches for a card that is not there, which is what ends a round
    // nobody called Cambio in.
    const started = reduce(state, "ana", { a: "drawDeck" }, ctx);
    if (!started.ok) throw new Error(started.message);
    const ending = started.state;
    expect(ending.phase).toBe("lastCall");
    const deadline = ending.endingAt;

    // Bo slaps Cy's five inside the window and owes Cy a card for it.
    const slapped = resolve(ending, "bo", "cy", 0).state;
    expect(slapped.phase).toBe("slapGiveCard");
    // The round is still on its way out, on its original deadline.
    expect(slapped.endingAt).toBe(deadline);

    const paid = reduce(slapped, "bo", { a: "slapGive", slot: 1 }, ctx);
    if (!paid.ok) throw new Error(paid.message);
    expect(paid.state.phase).toBe("lastCall");
    expect(paid.state.endingAt).toBe(deadline);

    // And the round can still actually end.
    const over = reduce(paid.state, "ana", { a: "roundEnd" }, ctx);
    if (!over.ok) throw new Error(over.message);
    expect(over.state.phase).toBe("showdown");
  });

  it("keeps slapping open through last call, which is what it is for", () => {
    const state = fixture({
      hands: { ana: ["S5"], bo: ["C5", "C8"] },
      discard: ["H5"],
      deck: [],
    });
    const started = reduce(state, "ana", { a: "drawDeck" }, ctx);
    if (!started.ok) throw new Error(started.message);
    const ending = started.state;
    expect(ending.phase).toBe("lastCall");
    expect(slapOpen(ending)).toBe(true);

    // Bo gets his five away inside the window, and is not scored for it.
    const late = resolve(ending, "bo", "bo", 0);
    expect(late.event.outcome).toBe("ownCardDiscarded");
    expect(late.state.seats[1]?.hand).toEqual([null, "C8"]);
  });
});

describe("slapping someone else's card", () => {
  it("discards their card and leaves you owing them one", () => {
    const { state, event } = resolve(table(), "ana", "bo", 0);

    expect(event.outcome).toBe("otherCardDiscarded");
    expect(state.seats[1]?.hand).toEqual([null, "C7", "C8"]);
    expect(state.discard).toEqual(["H5", "C5"]);
    expect(state.phase).toBe("slapGiveCard");
    // The debt remembers which hole it has to fill.
    expect(state.slapGiveFor).toEqual({ slapperId: "ana", targetId: "bo", slot: 0 });
  });

  /*
   * The card you owe goes into the hole you made, not onto the end of their
   * hand. It is the place it is owed for, and it leaves every other card in
   * that hand where its owner last saw it.
   */
  it("fills the hole it made with the card you choose, and resumes play", () => {
    const slapped = resolve(table(), "ana", "bo", 0).state;
    const result = reduce(slapped, "ana", { a: "slapGive", slot: 1 }, ctx);
    if (!result.ok) throw new Error(result.message);

    expect(result.state.seats[0]?.hand).toEqual(["S5", null, "S3"]);
    expect(result.state.seats[1]?.hand).toEqual(["S2", "C7", "C8"]);
    expect(result.state.slapGiveFor).toBeNull();
    expect(result.state.phase).toBe("awaitingAction");
  });

  it("will not let anyone else pay the debt", () => {
    const slapped = resolve(table(), "ana", "bo", 0).state;
    const result = reduce(slapped, "cy", { a: "slapGive", slot: 0 }, ctx);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("illegalAction");
  });

  it("blocks further play until the debt is paid", () => {
    const slapped = resolve(table(), "ana", "bo", 0).state;
    const result = reduce(slapped, "ana", { a: "drawDeck" }, ctx);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("illegalAction");
  });

  it("returns the table to the phase the slap interrupted", () => {
    // Ana is mid-turn holding a card when the slap lands.
    let state = table();
    const drawn = reduce(state, "ana", { a: "drawDeck" }, ctx);
    if (!drawn.ok) throw new Error(drawn.message);
    state = drawn.state;
    expect(state.phase).toBe("holdingCard");

    const slapped = resolve(state, "cy", "bo", 0).state;
    expect(slapped.phase).toBe("slapGiveCard");

    const paid = reduce(slapped, "cy", { a: "slapGive", slot: 0 }, ctx);
    if (!paid.ok) throw new Error(paid.message);

    // Ana is still holding her card and still owns the turn.
    expect(paid.state.phase).toBe("holdingCard");
    expect(paid.state.held).not.toBeNull();
  });

  it("does not end the round when paying the debt empties your hand", () => {
    const state = fixture({
      hands: { ana: ["S2"], bo: ["C5", "C7"] },
      discard: ["H5"],
      deck: ["S3"],
    });
    const slapped = resolve(state, "ana", "bo", 0).state;
    const result = reduce(slapped, "ana", { a: "slapGive", slot: 0 }, ctx);
    if (!result.ok) throw new Error(result.message);

    expect(result.state.seats[0]?.hand).toEqual([null]);
    expect(result.state.phase).toBe("awaitingAction");
    expect(result.state.endingAt).toBeNull();
  });

  /*
   * An empty-handed player is still in the round and still gets to slap -
   * that is most of what is left to them - but the card they owe cannot come
   * out of a hand with none in it. The deck pays it, so a player with nothing
   * to lose cannot strip an opponent for free.
   */
  it("pays the debt off the deck when the slapper has no cards left", () => {
    const state = fixture({
      hands: { ana: [null, null], bo: ["C5", "C7"] },
      discard: ["H5"],
      deck: ["S3"],
    });
    const { state: after, event } = resolve(state, "ana", "bo", 0);

    expect(event.outcome).toBe("otherCardDiscarded");
    // Bo's five went on the pile, and the top of the deck went into the hole
    // it left - face down, with nobody any the wiser about what it is.
    expect(after.discard).toEqual(["H5", "C5"]);
    expect(after.seats[1]?.hand).toEqual(["S3", "C7"]);
    expect(after.deck).toEqual([]);
    expect(after.seats[0]?.hand).toEqual([null, null]);
    // Nothing to pick, so the table is never stopped for the payment.
    expect(after.slapGiveFor).toBeNull();
    expect(after.phase).toBe("awaitingAction");
  });

  it("tells the table a card came off the deck, and whose hand it landed in", () => {
    const state = fixture({
      hands: { ana: [null, null], bo: ["C5", "C7"] },
      discard: ["H5"],
      deck: ["S3"],
    });
    const { out } = resolve(state, "ana", "bo", 0);

    const dealt = out.map((o) => o.event).filter((e) => e.t === "table.event" && e.kind === "penalty");
    expect(dealt).toHaveLength(1);
    const event = dealt[0];
    if (event?.t !== "table.event") throw new Error("no penalty event");
    expect(event.byId).toBe("bo");
    expect(event.slots).toEqual([{ ownerId: "bo", slot: 0 }]);
  });

  it("pays nothing once the deck is spent, rather than failing", () => {
    const state = fixture({
      hands: { ana: [null, null], bo: ["C5", "C7"] },
      discard: ["H5"],
      deck: [],
    });
    const { state: after, event } = resolve(state, "ana", "bo", 0);

    expect(event.outcome).toBe("otherCardDiscarded");
    expect(after.seats[1]?.hand).toEqual([null, "C7"]);
  });

  /*
   * Against a partner it is not a price at all. Two players on a letter are
   * totalled as one side, so an empty hand slapping its own partner would be
   * shedding the side's points for nothing - which is why the slap is not
   * playable rather than merely expensive.
   */
  it("will not let an empty hand slap its own partner", () => {
    const state = fixture({
      hands: { ana: [null, null], bo: ["C5", "C7"] },
      teams: { ana: "A", bo: "A" },
      discard: ["H5"],
      deck: ["S3"],
    });
    const { state: after, event } = resolve(state, "ana", "bo", 0);

    expect(event.outcome).toBe("cannotPayPartner");
    // Nothing moved, nothing was turned over, and nothing was paid.
    expect(after.seats[1]?.hand).toEqual(["C5", "C7"]);
    expect(after.discard).toEqual(["H5"]);
    expect(after.deck).toEqual(["S3"]);
    expect(event.card).toBeNull();
    // Not a landed slap, so the queue carries on to whoever is behind them.
    expect(slapLanded(event.outcome)).toBe(false);
  });

  it("still lets an empty hand slap a player on another letter", () => {
    const state = fixture({
      hands: { ana: [null, null], bo: ["C5", "C7"] },
      teams: { ana: "A", bo: "B" },
      discard: ["H5"],
      deck: ["S3"],
    });
    const { event } = resolve(state, "ana", "bo", 0);
    expect(event.outcome).toBe("otherCardDiscarded");
  });

  /*
   * A letter one player holds is not a team - it scores exactly as that
   * player does alone - so it cannot shelter anybody from a slap either.
   */
  it("does not treat a letter nobody shares as a partnership", () => {
    const state = fixture({
      hands: { ana: [null, null], bo: ["C5", "C7"], cy: ["D2"] },
      teams: { ana: "A" },
      discard: ["H5"],
      deck: ["S3"],
    });
    const { event } = resolve(state, "ana", "bo", 0);
    expect(event.outcome).toBe("otherCardDiscarded");
  });

  it("still makes a partner pay when the slapper has a card to pay with", () => {
    const state = fixture({
      hands: { ana: ["S2", "S4"], bo: ["C5", "C7"] },
      teams: { ana: "A", bo: "A" },
      discard: ["H5"],
      deck: ["S3"],
    });
    const { state: after, event } = resolve(state, "ana", "bo", 0);

    expect(event.outcome).toBe("otherCardDiscarded");
    expect(after.phase).toBe("slapGiveCard");
    expect(after.slapGiveFor).toEqual({ slapperId: "ana", targetId: "bo", slot: 0 });
  });
});

describe("a card that was slapped down", () => {
  it("seals the pile, so nobody can slap onto it", () => {
    // Ana slaps her five onto the five. Bo is holding one too.
    const after = resolve(table(), "ana", "ana", 0).state;

    expect(after.discard).toEqual(["H5", "S5"]);
    expect(after.slapSealedId).toBe("S5");
    expect(topIsSealed(after)).toBe(true);
    expect(slapOpen(after)).toBe(false);

    const second = resolve(after, "bo", "bo", 0);
    expect(second.event.outcome).toBe("sealedTop");
    // Bo keeps his card and takes no penalty: the slap was never playable.
    expect(second.state.seats[1]?.hand).toEqual(["C5", "C7", "C8"]);
    expect(second.state.discard).toEqual(["H5", "S5"]);
  });

  it("unseals the moment a card is played over it", () => {
    const after = resolve(table(), "ana", "ana", 0).state;
    // Cy draws and throws it away, which puts an ordinary card on top.
    const drawn = reduce({ ...after, turnIndex: 2 }, "cy", { a: "drawDeck" }, ctx);
    if (!drawn.ok) throw new Error(drawn.message);
    const played = reduce(drawn.state, "cy", { a: "discardDrawn" }, ctx);
    if (!played.ok) throw new Error(played.message);

    expect(topIsSealed(played.state)).toBe(false);
    expect(slapOpen(played.state)).toBe(true);
  });

  it("is a live target again at a table that has chained slaps on", () => {
    const chained = fixture({
      hands: { ana: ["S5", "S2"], bo: ["C5", "C7"] },
      discard: ["H5"],
      deck: ["S13", "S12"],
      rules: { chainSlaps: true },
    });
    const after = resolve(chained, "ana", "ana", 0).state;

    expect(topIsSealed(after)).toBe(false);
    expect(slapOpen(after)).toBe(true);
    expect(resolve(after, "bo", "bo", 0).event.outcome).toBe("ownCardDiscarded");
  });
});

describe("slapping the wrong card", () => {
  it("costs you a penalty card off the deck", () => {
    const { state, event } = resolve(table(), "ana", "ana", 1); // S2 against a five

    expect(event.outcome).toBe("wrongRankPenalty");
    expect(state.seats[0]?.hand).toEqual(["S5", "S2", "S3", "S12"]);
    expect(state.discard).toEqual(["H5"]); // nothing was discarded
  });

  it("still turns the card over for the whole table", () => {
    const { event, out } = resolve(table(), "ana", "ana", 1); // S2 against a five

    /*
     * Slapping is a card being flipped in front of everybody, and a wrong
     * slap is flipped just as publicly as a right one. The card goes back in
     * the hand, but the table has read it - which is the real cost.
     */
    expect(event.card?.id).toBe("S2");
    expect(out.every((o) => o.to === "all")).toBe(true);
  });

  it("gives you the penalty card face down, so you do not even know it", () => {
    const { state } = resolve(table(), "ana", "ana", 1);
    expect(state.knownBy.get("S12")).toBeUndefined();
  });

  it("penalises you for a wrong guess at someone else's card too", () => {
    const { state, event } = resolve(table(), "ana", "bo", 1); // C7 against a five

    expect(event.outcome).toBe("wrongRankPenalty");
    expect(state.seats[1]?.hand).toEqual(["C5", "C7", "C8"]); // Bo is untouched
    expect(state.seats[0]?.hand).toHaveLength(4); // Ana took the card
  });

  it("matches on rank alone, ignoring suit", () => {
    // C5 is a different suit from the H5 on the discard, and still a legal slap.
    expect(outcomeOf(table(), "bo", "bo", 0)).toBe("ownCardDiscarded");
  });

  it("lets a joker slap a joker but nothing else", () => {
    const jokers = fixture({
      hands: { ana: ["X0", "S2"], bo: ["S13", "C3"] },
      discard: ["X1"],
      deck: ["S4"],
    });
    expect(outcomeOf(jokers, "ana", "ana", 0)).toBe("ownCardDiscarded");
    // A king is not a joker, despite both being "high" cards.
    expect(outcomeOf(jokers, "bo", "bo", 0)).toBe("wrongRankPenalty");
  });
});

describe("slaps that are no longer playable", () => {
  it("voids a slap at a slot that no longer exists", () => {
    // Two slaps can be in flight at once; the second may target a gap the first
    // already created.
    const afterFirst = resolve(table(), "ana", "ana", 0).state;
    const { state, event } = resolve(afterFirst, "cy", "ana", 5);

    expect(event.outcome).toBe("noLongerValid");
    expect(state.seats[2]?.hand).toEqual(["D9", "D10"]);
  });

  it("voids a slap from a player who is no longer seated", () => {
    expect(outcomeOf(table(), "ghost", "ana", 0)).toBe("noLongerValid");
  });

  it("voids a slap against an empty discard pile", () => {
    const empty = fixture({
      hands: { ana: ["S5"], bo: ["C5"] },
      discard: [],
      deck: ["S4"],
    });
    expect(outcomeOf(empty, "ana", "ana", 0)).toBe("noLongerValid");
  });
});

describe("playing a queue of slaps out in order", () => {
  it("touches only the slapper and the target, never anyone else", () => {
    // One slap is one slap: Bo, who also slapped, is not touched by Ana's.
    const { state } = resolve(table(), "ana", "ana", 0);

    expect(state.seats[1]?.hand).toEqual(["C5", "C7", "C8"]);
  });

  it("lets the next slapper have their go after a wrong one", () => {
    // Ana slaps her two against a five and takes a penalty. The discard top is
    // untouched, so Bo's five behind her is still a legal slap.
    const first = resolve(table(), "ana", "ana", 1);
    expect(first.event.outcome).toBe("wrongRankPenalty");
    expect(first.state.discard).toEqual(["H5"]);

    const second = resolve(first.state, "bo", "bo", 0);
    expect(second.event.outcome).toBe("ownCardDiscarded");
    expect(second.state.seats[1]?.hand).toEqual([null, "C7", "C8"]);
    // Ana still carries the card her wrong slap cost her, on the end of her
    // hand: a penalty is a card you have been given, not one you got back.
    expect(second.state.seats[0]?.hand).toEqual(["S5", "S2", "S3", "S12"]);
  });

  it("penalises every wrong slapper in turn when nobody is right", () => {
    let state = table();
    for (const [slapper, slot] of [
      ["ana", 1],
      ["bo", 1],
    ] as const) {
      const played = resolve(state, slapper, slapper, slot);
      expect(played.event.outcome).toBe("wrongRankPenalty");
      state = played.state;
    }

    expect(state.seats[0]?.hand).toHaveLength(4);
    expect(state.seats[1]?.hand).toHaveLength(4);
    expect(state.discard).toEqual(["H5"]);
  });
});
