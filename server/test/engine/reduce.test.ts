import { describe, expect, it } from "vitest";
import type { EngineAction, PlayerId } from "@cambio/shared";
import { reduce, type ReduceCtx } from "../../src/engine/reduce.js";
import { knows, type GameState } from "../../src/engine/state.js";
import { mulberry32 } from "../../src/rng.js";
import { fixture } from "../helpers.js";

const ctx: ReduceCtx = { now: 1_000, rng: mulberry32(1) };

/** Apply an action and insist it was legal, so tests read as a script of play. */
function ok(state: GameState, actor: PlayerId, action: EngineAction): GameState {
  const result = reduce(state, actor, action, ctx);
  if (!result.ok) throw new Error(`expected ${action.a} to be legal, got ${result.code}: ${result.message}`);
  return result.state;
}

/**
 * Run last call out, the way the server's ending clock does. A round no
 * longer settles on the move that ended it - it stops, gives the table a few
 * seconds to slap, and only then turns the cards over.
 */
function runOutLastCall(state: GameState): GameState {
  return ok(state, "ana", { a: "roundEnd" });
}

/** Apply an action and insist it was rejected, returning the error code. */
function rejected(state: GameState, actor: PlayerId, action: EngineAction): string {
  const result = reduce(state, actor, action, ctx);
  if (result.ok) throw new Error(`expected ${action.a} to be rejected, but it succeeded`);
  return result.code;
}

const twoHanded = () =>
  fixture({
    hands: { ana: ["S2", "S3", "S4", "S5"], bo: ["C2", "C3", "C4", "C5"] },
    discard: ["D2"],
    deck: ["H6", "H7"],
  });

describe("purity", () => {
  it("never mutates the state it was given", () => {
    const before = twoHanded();
    const snapshot = structuredClone(before);
    reduce(before, "ana", { a: "drawDeck" }, ctx);
    expect(before).toEqual(snapshot);
  });
});

describe("the study phase", () => {
  const studying = () =>
    fixture({
      hands: { ana: ["S2", "S3", "S4", "S5"], bo: ["C2", "C3", "C4", "C5"] },
      discard: ["D2"],
      phase: "study",
    });

  it("reveals a studied card to that player alone", () => {
    const state = studying();
    state.seats.forEach((s) => (s.ready = false));

    const result = reduce(state, "ana", { a: "initialPeek", slot: 1 }, ctx);
    if (!result.ok) throw new Error(result.message);

    const faces = result.out.filter((o) => o.event.t === "card.revealed");
    expect(faces).toHaveLength(1);
    expect(faces[0]?.to).toBe("ana");
    const event = faces[0]?.event;
    if (event?.t === "card.revealed") expect(event.card.id).toBe("S3");
  });

  it("tells the whole table which card was studied, but not what it is", () => {
    const state = studying();
    state.seats.forEach((s) => (s.ready = false));

    const result = reduce(state, "ana", { a: "initialPeek", slot: 1 }, ctx);
    if (!result.ok) throw new Error(result.message);

    // Everyone sees you pick a card up at a real table; only you see its face.
    const announced = result.out.filter((o) => o.event.t === "table.event");
    expect(announced).toHaveLength(1);
    expect(announced[0]?.to).toBe("all");
    const event = announced[0]?.event;
    if (event?.t === "table.event") {
      expect(event.kind).toBe("peek");
      expect(event.byId).toBe("ana");
      expect(event.slots).toEqual([{ ownerId: "ana", slot: 1 }]);
      expect(JSON.stringify(event)).not.toContain("S3");
    }
  });

  it("puts no clock on a studied card, so it holds until everyone is ready", () => {
    const state = studying();
    state.seats.forEach((s) => (s.ready = false));

    const result = reduce(state, "ana", { a: "initialPeek", slot: 1 }, ctx);
    if (!result.ok) throw new Error(result.message);

    /*
     * A ttl of zero is "no clock on this one". The opening cards are the
     * hand you play the round from, and on the ordinary peek timer the first
     * one could flip back while you were still choosing the second.
     */
    const event = result.out.find((o) => o.event.t === "card.revealed")?.event;
    if (event?.t !== "card.revealed") throw new Error("no reveal");
    expect(event.ttlMs).toBe(0);
    // An ordinary peek still has one, so this is the study phase's own rule.
    expect(state.rules.peekMs).toBeGreaterThan(0);
  });

  it("keeps the seat the deal drew to open, rather than restarting at seat zero", () => {
    const state = studying();
    state.seats.forEach((s) => (s.ready = false));
    // The deal drew Bo to open; readying up must not hand that back to Ana.
    state.turnIndex = 1;

    let after = ok(state, "ana", { a: "initialPeek", slot: 1 });
    after = ok(after, "ana", { a: "initialPeek", slot: 3 });
    after = ok(after, "ana", { a: "readyUp" });
    after = ok(after, "bo", { a: "initialPeek", slot: 1 });
    after = ok(after, "bo", { a: "initialPeek", slot: 3 });
    after = ok(after, "bo", { a: "readyUp" });

    expect(after.phase).toBe("awaitingAction");
    expect(after.turnIndex).toBe(1);
    expect(rejected(after, "ana", { a: "drawDeck" })).toBe("notYourTurn");
  });

  it("allows exactly the configured number of initial peeks", () => {
    let state = studying();
    state.seats.forEach((s) => (s.ready = false));

    state = ok(state, "ana", { a: "initialPeek", slot: 1 });
    state = ok(state, "ana", { a: "initialPeek", slot: 3 });
    expect(rejected(state, "ana", { a: "initialPeek", slot: 1 })).toBe("illegalAction");
  });

  /*
   * A hand is dealt in columns of two, so the bottom row is the odd slots -
   * the cards labelled 2 and 4 on screen, and the two nearest the player.
   */
  it("only lets you study the bottom row of your hand", () => {
    const state = studying();
    state.seats.forEach((s) => (s.ready = false));

    expect(rejected(state, "ana", { a: "initialPeek", slot: 0 })).toBe("badSlot");
    expect(rejected(state, "ana", { a: "initialPeek", slot: 2 })).toBe("badSlot");
  });

  /*
   * Past the bottom row the study carries on along the top one, in the same
   * order for everybody: a player studying three cards sees the two nearest
   * them and then the leftmost of the far row.
   */
  it("climbs into the top row for a player studying more than two", () => {
    const state = fixture({
      hands: { ana: ["S2", "S3", "S4", "S5"], bo: ["C2", "C3", "C4", "C5"] },
      discard: ["D2"],
      phase: "study",
      peeks: { ana: 3 },
    });
    state.seats.forEach((s) => (s.ready = false));

    let after = ok(state, "ana", { a: "initialPeek", slot: 1 });
    after = ok(after, "ana", { a: "initialPeek", slot: 3 });
    // Two in, and the third is the near end of the far row - not the far end.
    expect(rejected(after, "ana", { a: "initialPeek", slot: 2 })).toBe("badSlot");
    after = ok(after, "ana", { a: "initialPeek", slot: 0 });

    expect(after.seats[0]?.initialPeeked).toEqual([1, 3, 0]);
    ok(after, "ana", { a: "readyUp" });
  });

  it("refuses to study the same card twice", () => {
    const state = studying();
    state.seats.forEach((s) => (s.ready = false));

    const once = ok(state, "ana", { a: "initialPeek", slot: 1 });
    expect(rejected(once, "ana", { a: "initialPeek", slot: 1 })).toBe("illegalAction");
  });

  it("rejects studying a slot that does not exist", () => {
    const state = studying();
    state.seats.forEach((s) => (s.ready = false));
    expect(rejected(state, "ana", { a: "initialPeek", slot: 9 })).toBe("badSlot");
  });

  /** Looking at the bottom two is the price of being allowed to start. */
  const studied = (state: ReturnType<typeof studying>, who: string) => {
    let next = ok(state, who, { a: "initialPeek", slot: 1 });
    next = ok(next, who, { a: "initialPeek", slot: 3 });
    return next;
  };

  it("refuses to call you ready before you have looked at your cards", () => {
    const state = studying();
    state.seats.forEach((s) => (s.ready = false));

    expect(rejected(state, "ana", { a: "readyUp" })).toBe("illegalAction");

    const half = ok(state, "ana", { a: "initialPeek", slot: 1 });
    expect(rejected(half, "ana", { a: "readyUp" })).toBe("illegalAction");
  });

  it("starts play only once every player is ready", () => {
    let state = studying();
    state.seats.forEach((s) => (s.ready = false));
    state = studied(state, "ana");
    state = studied(state, "bo");

    state = ok(state, "ana", { a: "readyUp" });
    expect(state.phase).toBe("study");

    state = ok(state, "bo", { a: "readyUp" });
    expect(state.phase).toBe("awaitingAction");
    expect(state.turnIndex).toBe(0);
    expect(state.turnEndsAt).toBe(ctx.now + state.rules.turnMs);
  });
});

/*
 * A bigger hand is not a better-known hand. Extra cards are a handicap, and
 * the handicap is exactly this: the study does not grow with them, so a hand
 * of eight starts as six unknowns where a hand of four starts as two.
 */
describe("studying a hand that took extra cards", () => {
  const bigHand = () =>
    fixture({
      hands: { ana: ["S2", "S3", "S4", "S5", "S6", "S7"], bo: ["C2", "C3", "C4", "C5"] },
      discard: ["D2"],
      phase: "study",
      extraCards: { ana: 2 },
    });

  it("still only opens the two bottom cards nearest the player", () => {
    const state = bigHand();
    state.seats.forEach((seat) => (seat.ready = false));

    // The bottom row is the odd slots, and only the leftmost two of it.
    expect(rejected(state, "ana", { a: "initialPeek", slot: 5 })).toBe("badSlot");
    let after = ok(state, "ana", { a: "initialPeek", slot: 1 });
    after = ok(after, "ana", { a: "initialPeek", slot: 3 });
    expect(rejected(after, "ana", { a: "initialPeek", slot: 5 })).toBe("illegalAction");
  });

  it("calls the player ready on the same two looks as everybody else", () => {
    let state = bigHand();
    state.seats.forEach((seat) => (seat.ready = false));

    state = ok(state, "ana", { a: "initialPeek", slot: 1 });
    state = ok(state, "ana", { a: "initialPeek", slot: 3 });
    state = ok(state, "ana", { a: "readyUp" });

    expect(state.seats[0]?.ready).toBe(true);
    expect(state.seats[0]?.hand).toHaveLength(6);
  });
});

describe("drawing", () => {
  it("takes the top of the deck and shows it only to the drawer", () => {
    const state = ok(twoHanded(), "ana", { a: "drawDeck" });

    expect(state.phase).toBe("holdingCard");
    expect(state.held).toEqual({ cardId: "H7", fromDiscard: false });
    expect(state.deck).toEqual(["H6"]);
    expect(knows(state, "H7", "ana")).toBe(true);
    expect(knows(state, "H7", "bo")).toBe(false);
  });

  it("takes the discard top and removes it from the pile", () => {
    const state = ok(twoHanded(), "ana", { a: "drawDiscard" });

    expect(state.held).toEqual({ cardId: "D2", fromDiscard: true });
    expect(state.discard).toEqual([]);
  });

  it("refuses a draw from the player whose turn it is not", () => {
    expect(rejected(twoHanded(), "bo", { a: "drawDeck" })).toBe("notYourTurn");
  });

  it("refuses a second draw while already holding a card", () => {
    const state = ok(twoHanded(), "ana", { a: "drawDeck" });
    expect(rejected(state, "ana", { a: "drawDeck" })).toBe("illegalAction");
  });

  it("refuses a draw from an empty discard pile", () => {
    const state = fixture({
      hands: { ana: ["S2", "S3"], bo: ["C2", "C3"] },
      discard: [],
      deck: ["H6"],
    });
    expect(rejected(state, "ana", { a: "drawDiscard" })).toBe("illegalAction");
  });
});

describe("resolving a drawn card", () => {
  it("swaps the drawn card in and sends the displaced one to the discard", () => {
    let state = ok(twoHanded(), "ana", { a: "drawDeck" });
    state = ok(state, "ana", { a: "swapWithSlot", slot: 1 });

    expect(state.seats[0]?.hand).toEqual(["S2", "H7", "S4", "S5"]);
    expect(state.discard).toEqual(["D2", "S3"]);
    expect(state.held).toBeNull();
    expect(state.turnIndex).toBe(1); // the turn passed to Bo
  });

  it("discards a plain drawn card and simply ends the turn", () => {
    let state = ok(twoHanded(), "ana", { a: "drawDeck" }); // H7 is a power card
    state = ok(state, "ana", { a: "swapWithSlot", slot: 0 });

    // Bo draws the H6, which carries no power.
    state = ok(state, "bo", { a: "drawDeck" });
    state = ok(state, "bo", { a: "discardDrawn" });

    expect(state.phase).toBe("awaitingAction");
    expect(state.pendingPower).toBeNull();
    expect(state.discard.at(-1)).toBe("H6");
  });

  it("will not let a card taken from the discard pile be re-discarded", () => {
    // Otherwise a player could burn a turn without ever changing their hand.
    const state = ok(twoHanded(), "ana", { a: "drawDiscard" });
    expect(rejected(state, "ana", { a: "discardDrawn" })).toBe("illegalAction");
  });

  it("grants no power to a card taken from the discard pile", () => {
    const state = fixture({
      hands: { ana: ["S2", "S3"], bo: ["C2", "C3"] },
      discard: ["H7"], // a peek-own card, but it is coming from the pile
      deck: ["D4"],
    });
    const after = ok(ok(state, "ana", { a: "drawDiscard" }), "ana", { a: "swapWithSlot", slot: 0 });

    expect(after.pendingPower).toBeNull();
    expect(after.phase).toBe("awaitingAction");
  });

  it("rejects a swap into a slot that does not exist", () => {
    const state = ok(twoHanded(), "ana", { a: "drawDeck" });
    expect(rejected(state, "ana", { a: "swapWithSlot", slot: 9 })).toBe("badSlot");
  });
});

/*
 * A turn is a chain of decisions, not one of them, so each step of it buys
 * more time. The clock is there to move along a seat nobody is sitting in,
 * and somebody who is plainly playing is not that seat.
 */
describe("the turn clock", () => {
  const playing = (now: number) =>
    fixture({
      hands: { ana: ["S2", "S3", "S4", "S5"], bo: ["C2", "C3", "C4", "C5"] },
      discard: ["D2"],
      deck: ["H4", "S7"],
      turnEndsAt: now + 20_000,
    });

  it("adds to what is left rather than setting a floor under it", () => {
    const state = ok(playing(ctx.now), "ana", { a: "drawDeck" });
    expect(state.turnEndsAt).toBe(ctx.now + 20_000 + state.rules.turnBonusMs);
  });

  it("pays again for each step, so a turn with a power in it is not rushed", () => {
    let state = ok(playing(ctx.now), "ana", { a: "drawDeck" });
    const afterDraw = state.turnEndsAt;

    // Discarding a seven fires its power, which is a second decision.
    state = ok(state, "ana", { a: "discardDrawn" });
    expect(state.phase).toBe("powerPeekOwn");
    expect(state.turnEndsAt).toBe(afterDraw! + state.rules.turnBonusMs);
  });

  it("starts the next player's turn on a fresh clock, not an inherited one", () => {
    let state = ok(playing(ctx.now), "ana", { a: "drawDeck" });
    state = ok(state, "ana", { a: "swapWithSlot", slot: 0 });

    expect(state.seats[state.turnIndex]?.id).toBe("bo");
    expect(state.turnEndsAt).toBe(ctx.now + state.rules.turnMs);
  });

  it("leaves an untimed table untimed", () => {
    const untimed = fixture({
      hands: { ana: ["S2", "S3"], bo: ["C2", "C3"] },
      discard: ["D2"],
      deck: ["S7"],
      turnEndsAt: null,
    });
    expect(ok(untimed, "ana", { a: "drawDeck" }).turnEndsAt).toBeNull();
  });
});

describe("powers", () => {
  /** Draw `card` from the deck and discard it, so its power triggers. */
  function trigger(card: string, hands?: Record<PlayerId, string[]>) {
    const state = fixture({
      hands: hands ?? { ana: ["S2", "S3", "S4", "S5"], bo: ["C2", "C3", "C4", "C5"], cy: ["D6", "D7"] },
      discard: ["D2"],
      deck: [card],
    });
    return ok(ok(state, "ana", { a: "drawDeck" }), "ana", { a: "discardDrawn" });
  }

  /** The same, at a table whose host has made powers optional. */
  function triggerOptional(card: string) {
    const state = fixture({
      hands: { ana: ["S2", "S3", "S4", "S5"], bo: ["C2", "C3", "C4", "C5"], cy: ["D6", "D7"] },
      discard: ["D2"],
      deck: [card],
      rules: { optionalPowers: true },
    });
    return ok(ok(state, "ana", { a: "drawDeck" }), "ana", { a: "discardDrawn" });
  }

  /** Name the two cards a king looks at: one of Ana's, one of Bo's. */
  function kingPicks(state: ReturnType<typeof trigger>) {
    const once = ok(state, "ana", { a: "kingPick", playerId: "ana", slot: 0 });
    return ok(once, "ana", { a: "kingPick", playerId: "bo", slot: 0 });
  }

  describe("using one is not a choice", () => {
    it("refuses to let a power be declined", () => {
      expect(rejected(trigger("S7"), "ana", { a: "forfeitPower" })).toBe("illegalAction");
      expect(rejected(trigger("S12"), "ana", { a: "forfeitPower" })).toBe("illegalAction");
    });

    /*
     * A king is the exception, and deliberately. Its power is a look at two
     * cards and the right to decide about them - so keeping both is one of
     * the two answers the power asks for, not a way of ducking it, and it is
     * legal even where the host has made powers compulsory.
     */
    it("still lets a king keep both cards, because deciding is the power", () => {
      const picked = kingPicks(trigger("S13"));
      const state = ok(picked, "ana", { a: "kingSkip" });

      expect(state.seats[0]?.hand).toEqual(["S2", "S3", "S4", "S5"]);
      expect(state.phase).toBe("awaitingAction");
    });

    it("lets the turn clock walk away from one, because a clock is not a player", () => {
      const state = ok(trigger("S7"), "ana", { a: "powerTimeout" });
      expect(state.phase).toBe("awaitingAction");
      expect(state.turnIndex).toBe(1);
      expect(state.seats[0]?.hand).toEqual(["S2", "S3", "S4", "S5"]);
    });

    it("gives the choice back when the host asks for it", () => {
      const state = ok(triggerOptional("S7"), "ana", { a: "forfeitPower" });
      expect(state.phase).toBe("awaitingAction");
      expect(state.turnIndex).toBe(1);
    });
  });

  describe("seven and eight: look at your own card", () => {
    it("enters the peek-own phase", () => {
      for (const card of ["S7", "S8"]) {
        const state = trigger(card);
        expect(state.phase, card).toBe("powerPeekOwn");
        expect(state.pendingPower, card).toBe("peekOwn");
      }
    });

    it("reveals the chosen card to the player and ends the turn", () => {
      const state = trigger("S7");
      const result = reduce(state, "ana", { a: "peekOwn", slot: 2 }, ctx);
      if (!result.ok) throw new Error(result.message);

      expect(result.out[0]?.to).toBe("ana");
      const event = result.out[0]?.event;
      if (event?.t === "card.revealed") {
        expect(event.card.id).toBe("S4");
        expect(event.ownerId).toBe("ana");
      }
      expect(result.state.phase).toBe("awaitingAction");
      expect(result.state.turnIndex).toBe(1);
    });
  });

  describe("nine and ten: look at someone else's card", () => {
    it("enters the peek-other phase", () => {
      for (const card of ["S9", "S10"]) {
        expect(trigger(card).phase, card).toBe("powerPeekOther");
      }
    });

    it("reveals an opponent's card to the player alone", () => {
      const state = trigger("S9");
      const result = reduce(state, "ana", { a: "peekOther", playerId: "bo", slot: 3 }, ctx);
      if (!result.ok) throw new Error(result.message);

      expect(result.out[0]?.to).toBe("ana");
      const event = result.out[0]?.event;
      if (event?.t === "card.revealed") {
        expect(event.card.id).toBe("C5");
        expect(event.ownerId).toBe("bo");
      }
      expect(knows(result.state, "C5", "ana")).toBe(true);
      expect(knows(result.state, "C5", "bo")).toBe(false);
    });

    it("refuses to be aimed at your own hand", () => {
      const state = trigger("S9");
      expect(rejected(state, "ana", { a: "peekOther", playerId: "ana", slot: 0 })).toBe("badTarget");
    });

    it("refuses an unknown player or a missing slot", () => {
      const state = trigger("S9");
      expect(rejected(state, "ana", { a: "peekOther", playerId: "nobody", slot: 0 })).toBe("badTarget");
      expect(rejected(state, "ana", { a: "peekOther", playerId: "bo", slot: 9 })).toBe("badSlot");
    });
  });

  describe("jack and queen: swap any two cards", () => {
    it("enters the free-swap phase", () => {
      for (const card of ["S11", "S12"]) {
        expect(trigger(card).phase, card).toBe("powerFreeSwap");
        expect(trigger(card).pendingPower, card).toBe("freeSwap");
      }
    });

    it("carries existing knowledge along with the swapped cards", () => {
      let state = trigger("S11");
      // Pretend Cy had previously peeked Bo's slot 1.
      state.knownBy.set("C3", new Set(["cy"]));
      state = ok(state, "ana", { a: "freeSwap", aId: "ana", aSlot: 0, bId: "bo", bSlot: 1 });

      // That card now sits in Ana's slot 0, and Cy still knows it.
      expect(state.seats[0]?.hand[0]).toBe("C3");
      expect(knows(state, "C3", "cy")).toBe(true);
    });

    it("swaps one of yours for one of theirs", () => {
      const state = ok(trigger("S12"), "ana", {
        a: "freeSwap",
        aId: "ana",
        aSlot: 0,
        bId: "bo",
        bSlot: 1,
      });

      expect(state.seats[0]?.hand).toEqual(["C3", "S3", "S4", "S5"]);
      expect(state.seats[1]?.hand).toEqual(["C2", "S2", "C4", "C5"]);
      expect(state.phase).toBe("awaitingAction");
    });

    it("swaps two of your own cards", () => {
      const state = ok(trigger("S12"), "ana", {
        a: "freeSwap",
        aId: "ana",
        aSlot: 0,
        bId: "ana",
        bSlot: 3,
      });

      expect(state.seats[0]?.hand).toEqual(["S5", "S3", "S4", "S2"]);
      expect(state.phase).toBe("awaitingAction");
    });

    it("swaps two cards between other players, leaving your own hand alone", () => {
      const state = ok(trigger("S12"), "ana", {
        a: "freeSwap",
        aId: "bo",
        aSlot: 0,
        bId: "cy",
        bSlot: 1,
      });

      expect(state.seats[0]?.hand).toEqual(["S2", "S3", "S4", "S5"]);
      expect(state.seats[1]?.hand).toEqual(["D7", "C3", "C4", "C5"]);
      expect(state.seats[2]?.hand).toEqual(["D6", "C2"]);
    });

    it("swaps two cards in a single opponent's hand", () => {
      const state = ok(trigger("S12"), "ana", {
        a: "freeSwap",
        aId: "bo",
        aSlot: 0,
        bId: "bo",
        bSlot: 2,
      });

      expect(state.seats[1]?.hand).toEqual(["C4", "C3", "C2", "C5"]);
    });

    it("reveals nothing - it moves cards without showing them", () => {
      const result = reduce(
        trigger("S12"),
        "ana",
        { a: "freeSwap", aId: "ana", aSlot: 0, bId: "bo", bSlot: 1 },
        ctx,
      );
      if (!result.ok) throw new Error(result.message);

      expect(result.out.filter((o) => o.event.t === "card.revealed")).toHaveLength(0);
      expect(knows(result.state, "C3", "ana")).toBe(false);
    });

    it("refuses to swap a card with itself", () => {
      const state = trigger("S12");
      expect(rejected(state, "ana", { a: "freeSwap", aId: "bo", aSlot: 1, bId: "bo", bSlot: 1 })).toBe("badTarget");
    });

    it("refuses an unknown player or a missing slot", () => {
      const state = trigger("S12");
      expect(rejected(state, "ana", { a: "freeSwap", aId: "nobody", aSlot: 0, bId: "bo", bSlot: 0 })).toBe("badTarget");
      expect(rejected(state, "ana", { a: "freeSwap", aId: "ana", aSlot: 0, bId: "cy", bSlot: 9 })).toBe("badSlot");
    });

    it("is only one player's to resolve", () => {
      const state = trigger("S12");
      expect(rejected(state, "bo", { a: "freeSwap", aId: "bo", aSlot: 0, bId: "ana", bSlot: 0 })).toBe("notYourTurn");
    });

    it("may be declined like any other power, where the host allows it", () => {
      const state = ok(triggerOptional("S12"), "ana", { a: "forfeitPower" });
      expect(state.seats[0]?.hand).toEqual(["S2", "S3", "S4", "S5"]);
      expect(state.phase).toBe("awaitingAction");
      expect(state.turnIndex).toBe(1);
    });
  });

  describe("king: look at two, then choose", () => {
    it("enters the king phase with nothing named yet", () => {
      const state = trigger("S13");
      expect(state.phase).toBe("powerKing");
      expect(state.kingPicks).toEqual([]);
    });

    it("shows nothing on the first pick - the two go up together or not at all", () => {
      const result = reduce(trigger("S13"), "ana", { a: "kingPick", playerId: "bo", slot: 0 }, ctx);
      if (!result.ok) throw new Error(result.message);

      expect(result.state.phase).toBe("powerKing");
      expect(result.state.kingPicks).toEqual([{ ownerId: "bo", slot: 0 }]);
      expect(result.out.filter((o) => o.event.t === "card.revealed")).toHaveLength(0);
    });

    it("turns both faces up at once, to the king alone, on the second pick", () => {
      const once = ok(trigger("S13"), "ana", { a: "kingPick", playerId: "bo", slot: 0 });
      const result = reduce(once, "ana", { a: "kingPick", playerId: "ana", slot: 1 }, ctx);
      if (!result.ok) throw new Error(result.message);

      const faces = result.out.filter((o) => o.event.t === "card.revealed");
      expect(faces).toHaveLength(2);
      expect(faces.every((f) => f.to === "ana")).toBe(true);
      expect(faces.map((f) => (f.event.t === "card.revealed" ? f.event.card.id : null))).toEqual(["C2", "S3"]);
      expect(result.state.phase).toBe("powerKingChoice");
    });

    /*
     * A king is still being asked a question when its two cards go up, and
     * the ordinary peek timer would take the comparison away before the
     * swap-or-keep buttons had been answered.
     */
    it("puts no clock on either face, so they hold until the choice is answered", () => {
      const once = ok(trigger("S13"), "ana", { a: "kingPick", playerId: "bo", slot: 0 });
      const result = reduce(once, "ana", { a: "kingPick", playerId: "ana", slot: 1 }, ctx);
      if (!result.ok) throw new Error(result.message);

      const faces = result.out.flatMap((o) => (o.event.t === "card.revealed" ? [o.event] : []));
      expect(faces).toHaveLength(2);
      expect(faces.map((f) => f.ttlMs)).toEqual([0, 0]);
      // An ordinary peek still has one, so this is the king's own rule.
      expect(result.state.rules.peekMs).toBeGreaterThan(0);
    });

    it("tells the table which cards were named, but never what they are", () => {
      const once = ok(trigger("S13"), "ana", { a: "kingPick", playerId: "bo", slot: 0 });
      const result = reduce(once, "ana", { a: "kingPick", playerId: "ana", slot: 1 }, ctx);
      if (!result.ok) throw new Error(result.message);

      const announced = result.out.filter((o) => o.event.t === "table.event");
      expect(announced).toHaveLength(1);
      expect(announced[0]?.to).toBe("all");
      expect(JSON.stringify(announced)).not.toContain("C2");
      expect(JSON.stringify(announced)).not.toContain("S3");
    });

    it("may name your own cards, unlike a nine or ten", () => {
      let state = ok(trigger("S13"), "ana", { a: "kingPick", playerId: "ana", slot: 0 });
      state = ok(state, "ana", { a: "kingPick", playerId: "ana", slot: 3 });
      expect(state.phase).toBe("powerKingChoice");
    });

    it("swaps the two it looked at", () => {
      const state = ok(kingPicks(trigger("S13")), "ana", { a: "kingSwap" });

      expect(state.seats[0]?.hand).toEqual(["C2", "S3", "S4", "S5"]);
      expect(state.seats[1]?.hand).toEqual(["S2", "C3", "C4", "C5"]);
      expect(state.phase).toBe("awaitingAction");
      expect(state.turnIndex).toBe(1);
    });

    it("swaps two that are not yours at all", () => {
      let state = ok(trigger("S13"), "ana", { a: "kingPick", playerId: "bo", slot: 0 });
      state = ok(state, "ana", { a: "kingPick", playerId: "cy", slot: 1 });
      state = ok(state, "ana", { a: "kingSwap" });

      expect(state.seats[0]?.hand).toEqual(["S2", "S3", "S4", "S5"]);
      expect(state.seats[1]?.hand).toEqual(["D7", "C3", "C4", "C5"]);
      expect(state.seats[2]?.hand).toEqual(["D6", "C2"]);
    });

    it("keeps both where they are", () => {
      const state = ok(kingPicks(trigger("S13")), "ana", { a: "kingSkip" });

      expect(state.seats[0]?.hand).toEqual(["S2", "S3", "S4", "S5"]);
      expect(state.seats[1]?.hand).toEqual(["C2", "C3", "C4", "C5"]);
      expect(state.phase).toBe("awaitingAction");
      expect(state.turnIndex).toBe(1);
    });

    it("refuses to name the same card twice", () => {
      const once = ok(trigger("S13"), "ana", { a: "kingPick", playerId: "bo", slot: 0 });
      expect(rejected(once, "ana", { a: "kingPick", playerId: "bo", slot: 0 })).toBe("badTarget");
    });

    it("insists on two cards before it will answer either way", () => {
      const state = trigger("S13");
      expect(rejected(state, "ana", { a: "kingSwap" })).toBe("illegalAction");
      expect(rejected(state, "ana", { a: "kingSkip" })).toBe("illegalAction");

      const once = ok(state, "ana", { a: "kingPick", playerId: "bo", slot: 0 });
      expect(rejected(once, "ana", { a: "kingSwap" })).toBe("illegalAction");
    });

    it("names two and no more", () => {
      const picked = kingPicks(trigger("S13"));
      expect(rejected(picked, "ana", { a: "kingPick", playerId: "cy", slot: 0 })).toBe("illegalAction");
    });
  });

  it("refuses a power action from a player who is not resolving it", () => {
    const state = trigger("S7");
    expect(rejected(state, "bo", { a: "peekOwn", slot: 0 })).toBe("notYourTurn");
  });

  it("refuses a power action that does not match the pending power", () => {
    const state = trigger("S7"); // peek-own is pending
    expect(rejected(state, "ana", { a: "freeSwap", aId: "ana", aSlot: 0, bId: "bo", bSlot: 0 })).toBe("illegalAction");
  });
});

describe("turn order", () => {
  it("passes round the table and wraps", () => {
    let state = fixture({
      hands: { ana: ["S2", "S3"], bo: ["C2", "C3"], cy: ["D2", "D3"] },
      discard: ["H2"],
      deck: ["S4", "S5", "S6"],
    });

    for (const player of ["ana", "bo", "cy"]) {
      state = ok(state, player, { a: "drawDeck" });
      state = ok(state, player, { a: "swapWithSlot", slot: 0 });
    }
    expect(state.turnIndex).toBe(0); // wrapped back to Ana
  });

  it("skips a player who has dropped, so a disconnect cannot stall the table", () => {
    let state = fixture({
      hands: { ana: ["S2", "S3"], bo: ["C2", "C3"], cy: ["D2", "D3"] },
      discard: ["H2"],
      deck: ["S4", "S5"],
    });
    state.seats[1]!.connected = false;

    state = ok(state, "ana", { a: "drawDeck" });
    state = ok(state, "ana", { a: "swapWithSlot", slot: 0 });

    expect(state.seats[state.turnIndex]?.id).toBe("cy");
  });

  it("refreshes the turn deadline each turn", () => {
    let state = twoHanded();
    state = ok(state, "ana", { a: "drawDeck" });
    state = ok(state, "ana", { a: "swapWithSlot", slot: 0 });
    expect(state.turnEndsAt).toBe(ctx.now + state.rules.turnMs);
  });

  it("leaves the turn untimed when the clock is disabled", () => {
    let state = fixture({
      hands: { ana: ["S2", "S3"], bo: ["C2", "C3"] },
      discard: ["H2"],
      deck: ["S4"],
      rules: { turnMs: 0 },
    });
    state = ok(state, "ana", { a: "drawDeck" });
    state = ok(state, "ana", { a: "swapWithSlot", slot: 0 });
    expect(state.turnEndsAt).toBeNull();
  });
});

/*
 * Running out of cards does not put you out of the round. It is the best hand
 * at the table - nothing left in it to score - but the round runs until
 * Cambio is called or the deck gives out, and until then the player with
 * nothing takes their turns like everybody else.
 */
describe("a player with no cards left", () => {
  const emptyHanded = (deck: string[] = ["S4", "S5", "S6"]) =>
    fixture({
      hands: { ana: [null, null], bo: ["C2", "C3"] },
      discard: ["H2"],
      deck,
    });

  it("still gets their turn", () => {
    let state = emptyHanded();
    expect(state.seats[state.turnIndex]?.id).toBe("ana");

    state = ok(state, "ana", { a: "drawDeck" });
    expect(state.phase).toBe("holdingCard");
    state = ok(state, "ana", { a: "discardDrawn" });

    // The turn was played and passed on, and the round is still going.
    expect(state.seats[state.turnIndex]?.id).toBe("bo");
    expect(state.phase).toBe("awaitingAction");
    expect(state.endingAt).toBeNull();
  });

  it("cannot take the discard top, for want of anywhere to put it", () => {
    expect(rejected(emptyHanded(), "ana", { a: "drawDiscard" })).toBe("illegalAction");
  });

  it("may still call Cambio", () => {
    const state = ok(emptyHanded(), "ana", { a: "callCambio" });
    expect(state.cambioCallerId).toBe("ana");
  });

  /*
   * A seven has nothing to point at in an empty hand. Leaving the power
   * pending left the turn sitting on a look that could not be taken until the
   * clock walked it off, which read from every other seat as a hung table.
   */
  it("is passed over a power with nothing to point at", () => {
    let state = emptyHanded(["S4", "S5", "H7"]);
    state = ok(state, "ana", { a: "drawDeck" });
    state = ok(state, "ana", { a: "discardDrawn" });

    expect(state.pendingPower).toBeNull();
    expect(state.phase).toBe("awaitingAction");
    expect(state.seats[state.turnIndex]?.id).toBe("bo");
  });

  it("still plays a power that points at somebody else", () => {
    let state = emptyHanded(["S4", "S5", "H9"]);
    state = ok(state, "ana", { a: "drawDeck" });
    state = ok(state, "ana", { a: "discardDrawn" });

    // A nine reads an opponent, so there is something to do with it.
    expect(state.pendingPower).toBe("peekOther");
    expect(state.phase).toBe("powerPeekOther");
    state = ok(state, "ana", { a: "peekOther", playerId: "bo", slot: 0 });
    expect(state.seats[state.turnIndex]?.id).toBe("bo");
  });

  it("is dealt back in by a wrong slap", () => {
    const result = reduce(
      emptyHanded(),
      "ana",
      { a: "slapResolve", slapperId: "ana", targetId: "bo", slot: 1, marginMs: 0 },
      ctx,
    );
    if (!result.ok) throw new Error(result.message);

    // Bo's three against a two: wrong rank, so the penalty lands on the end
    // of Ana's hand and she has something to lose again.
    expect(result.state.seats[0]?.hand).toEqual([null, null, "S6"]);
  });
});

describe("calling Cambio", () => {
  const threeHanded = () =>
    fixture({
      hands: { ana: ["S1", "S2"], bo: ["C5", "C6"], cy: ["D7", "D8"] },
      discard: ["H2"],
      // Deliberately power-free, so a final turn ends on the discard itself.
      deck: ["D2", "D3", "D4", "D5"],
    });

  it("gives every other player exactly one final turn", () => {
    const state = ok(threeHanded(), "ana", { a: "callCambio" });

    expect(state.cambioCallerId).toBe("ana");
    expect(state.seats[0]?.calledCambio).toBe(true);
    expect(state.finalTurnsRemaining).toBe(2);
    expect(state.turnIndex).toBe(1);
  });

  it("ends the round after those final turns and settles the scores", () => {
    let state = ok(threeHanded(), "ana", { a: "callCambio" });

    state = ok(state, "bo", { a: "drawDeck" });
    state = ok(state, "bo", { a: "swapWithSlot", slot: 0 });
    expect(state.phase).toBe("awaitingAction");
    expect(state.finalTurnsRemaining).toBe(1);

    const last = reduce(state, "cy", { a: "drawDeck" }, ctx);
    if (!last.ok) throw new Error(last.message);
    const final = reduce(last.state, "cy", { a: "swapWithSlot", slot: 0 }, ctx);
    if (!final.ok) throw new Error(final.message);

    // The last final turn does not settle anything on its own: the table
    // gets its few seconds to slap first.
    expect(final.state.phase).toBe("lastCall");
    expect(final.state.endingAt).toBe(ctx.now + final.state.rules.endGraceMs);
    expect(final.state.scores).toBeNull();

    const over = reduce(final.state, "ana", { a: "roundEnd" }, ctx);
    if (!over.ok) throw new Error(over.message);
    expect(over.state.phase).toBe("showdown");
    expect(over.state.scores).not.toBeNull();
    expect(over.out.some((o) => o.event.t === "game.over")).toBe(true);
  });

  it("cannot be called twice", () => {
    const state = ok(threeHanded(), "ana", { a: "callCambio" });
    expect(rejected(state, "bo", { a: "callCambio" })).toBe("illegalAction");
  });

  it("cannot be called out of turn", () => {
    expect(rejected(threeHanded(), "bo", { a: "callCambio" })).toBe("notYourTurn");
  });

  it("cannot be called while holding a card", () => {
    const state = ok(threeHanded(), "ana", { a: "drawDeck" });
    expect(rejected(state, "ana", { a: "callCambio" })).toBe("illegalAction");
  });

  it("awards the win to the caller who really was lowest", () => {
    let state = ok(threeHanded(), "ana", { a: "callCambio" }); // Ana holds A+2 = 3
    state = ok(state, "bo", { a: "drawDeck" });
    state = ok(state, "bo", { a: "discardDrawn" });
    const result = reduce(state, "cy", { a: "drawDeck" }, ctx);
    if (!result.ok) throw new Error(result.message);
    const final = reduce(result.state, "cy", { a: "discardDrawn" }, ctx);
    if (!final.ok) throw new Error(final.message);

    expect(final.state.phase).toBe("lastCall");
    const over = runOutLastCall(final.state);
    expect(over.phase).toBe("showdown");
    expect(over.winnerId).toBe("ana");
  });
});

describe("running out of deck", () => {
  /*
   * The deck is dealt once. Shuffling the discard pile back in made the pool
   * recycle for ever - a turn puts a card back on the pile for every one it
   * takes off the deck - so "the deck ran out" could never actually fire and
   * a round nobody called Cambio in had no end at all.
   */
  it("does not shuffle the discard pile back in", () => {
    const state = fixture({
      hands: { ana: ["S2", "S3"], bo: ["C2", "C3"] },
      discard: ["H2", "H3", "H4", "H5"],
      deck: [],
    });

    const result = reduce(state, "ana", { a: "drawDeck" }, ctx);
    if (!result.ok) throw new Error(result.message);

    expect(result.state.discard).toEqual(["H2", "H3", "H4", "H5"]);
    expect(result.state.deck).toEqual([]);
    expect(result.state.held).toBeNull();
    // A fat discard pile is no longer a reason the round goes on.
    expect(result.state.phase).toBe("lastCall");
  });

  it("ends the round on a draw against an empty deck", () => {
    const state = fixture({
      hands: { ana: ["S2"], bo: ["C2"] },
      discard: ["H2"],
      deck: [],
    });

    const result = reduce(state, "ana", { a: "drawDeck" }, ctx);
    if (!result.ok) throw new Error(result.message);
    expect(result.state.phase).toBe("lastCall");
    expect(runOutLastCall(result.state).phase).toBe("showdown");
  });

  it("costs a wrong slap nothing once the deck is spent", () => {
    const state = fixture({
      hands: { ana: ["S2"], bo: ["C7"] },
      discard: ["H9"],
      deck: [],
    });

    const result = reduce(state, "ana", { a: "slapResolve", slapperId: "ana", targetId: "ana", slot: 0, marginMs: 0 }, ctx);
    if (!result.ok) throw new Error(result.message);
    // Wrong rank, so a penalty was owed - and there was no card to pay it with.
    expect(result.state.seats[0]?.hand).toEqual(["S2"]);
  });
});

describe("guards that apply everywhere", () => {
  it("rejects actions from someone who is not seated", () => {
    expect(rejected(twoHanded(), "stranger", { a: "drawDeck" })).toBe("sessionInvalid");
  });

  it("refuses a raw slap, which belongs to the arbiter", () => {
    expect(rejected(twoHanded(), "ana", { a: "slap", targetId: "ana", slot: 0 })).toBe("illegalAction");
  });

  it("refuses a slap payment from someone who owes nothing", () => {
    expect(rejected(twoHanded(), "ana", { a: "slapGive", slot: 0 })).toBe("illegalAction");
  });

  it("refuses play actions once the round is finished", () => {
    const state = twoHanded();
    state.phase = "finished";
    expect(rejected(state, "ana", { a: "drawDeck" })).toBe("illegalAction");
  });
});
