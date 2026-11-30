import { describe, expect, it } from "vitest";
import { knows, learn, slapOpen, viewFor } from "../../src/engine/state.js";
import { addSeat, emptyState, startRound } from "../../src/engine/setup.js";
import { mulberry32 } from "../../src/rng.js";
import { fixture, slotFaces, slotKinds } from "../helpers.js";

describe("view redaction", () => {
  it("hides every hand from every viewer during play", () => {
    const state = fixture({
      hands: { ana: ["S7", "H13"], bo: ["C3", "D9"] },
      discard: ["S2"],
    });

    for (const viewer of ["ana", "bo"]) {
      const view = viewFor(state, viewer);
      expect(slotFaces(view, "ana"), `${viewer} looking at ana`).toEqual([null, null]);
      expect(slotFaces(view, "bo"), `${viewer} looking at bo`).toEqual([null, null]);
    }
  });

  it("still reports hand sizes so the table can be drawn", () => {
    const state = fixture({ hands: { ana: ["S7", "H13", "C3"], bo: ["D9"] } });
    const view = viewFor(state, "bo");
    expect(view.players.find((p) => p.id === "ana")?.slots).toHaveLength(3);
    expect(view.players.find((p) => p.id === "bo")?.slots).toHaveLength(1);
  });

  /**
   * The names cards are sent under must not be the names they are kept under.
   *
   * Internally a card is called `S7` or `H13`, which says outright what it is,
   * and a slot goes to every player at the table - so sending the real id
   * would hand the whole table's hands to anybody who opened a console, with
   * every face still dutifully redacted. This is that bug, kept shut.
   */
  it("names a slot by a handle that gives the card away to nobody", () => {
    const rng = mulberry32(7);
    let state = emptyState("TEST", "ana");
    state = addSeat(state, { id: "ana", name: "Ana" });
    state = addSeat(state, { id: "bo", name: "Bo" });
    state = startRound(state, rng);

    const payload = JSON.stringify(viewFor(state, "ana"));
    // Every card anybody is holding. The discard top is not among them: it is
    // face up on the table, so its real id travelling with it gives away
    // nothing that is not already lying there for everyone to read.
    const inHands = state.seats.flatMap((seat) => seat.hand);
    expect(inHands.length).toBeGreaterThan(0);
    for (const id of inHands) {
      expect(payload, `the view leaked the real id ${id}`).not.toContain(`"${id}"`);
    }

    for (const player of viewFor(state, "ana").players) {
      for (const slot of player.slots) {
        if (slot.kind !== "gap") expect(slot.id).toMatch(/^c\d+$/);
      }
    }
  });

  /** A hole is sent as a hole: a place, with no card and no handle. */
  it("sends a slapped-out slot as a gap rather than closing the hand up", () => {
    const state = fixture({ hands: { ana: ["S7", null, "C3"], bo: ["D9"] } });
    expect(slotKinds(viewFor(state, "bo"), "ana")).toEqual(["down", "gap", "down"]);
  });

  it("reveals every hand once the round is finished", () => {
    const state = fixture({ hands: { ana: ["S7"], bo: ["C3"] }, phase: "finished" });
    const view = viewFor(state, "ana");
    expect(slotFaces(view, "ana")).toEqual(["S7"]);
    expect(slotFaces(view, "bo")).toEqual(["C3"]);
  });

  it("keeps peeks out of the state view when the server is set to forget them", () => {
    const state = fixture({ hands: { ana: ["S7"], bo: ["C3"] } });
    learn(state, "S7", "ana");
    // The peek was legitimate, but a forgetful server never re-sends the face:
    // remembering it is the player's job.
    expect(slotFaces(viewFor(state, "ana"), "ana")).toEqual([null]);
  });

  it("folds peeks into the view when the server is set to remember them", () => {
    const state = fixture({
      hands: { ana: ["S7", "H13"], bo: ["C3"] },
      rules: { serverRemembersPeeks: true },
    });
    learn(state, "S7", "ana");

    expect(slotFaces(viewFor(state, "ana"), "ana")).toEqual(["S7", null]);
    // Knowledge is per-viewer: Bo learned nothing.
    expect(slotFaces(viewFor(state, "bo"), "ana")).toEqual([null, null]);
  });

  it("shows the held card only to the player holding it", () => {
    const state = fixture({ hands: { ana: ["S7"], bo: ["C3"] }, deck: ["D5"] });
    state.held = { cardId: "D5", fromDiscard: false };

    expect(viewFor(state, "ana").heldCard?.id).toBe("D5");
    expect(viewFor(state, "bo").heldCard).toBeNull();
  });

  it("tells everyone who is holding a card, if not what it is", () => {
    const state = fixture({ hands: { ana: ["S7"], bo: ["C3"] }, deck: ["D5"] });
    state.held = { cardId: "D5", fromDiscard: false };

    // A card leaving the pile is something the whole table watches happen.
    expect(viewFor(state, "ana").heldBy).toBe("ana");
    expect(viewFor(state, "bo").heldBy).toBe("ana");
    expect(viewFor(state, "bo").heldCard).toBeNull();
  });

  it("shows a card taken off the discard pile to the whole table", () => {
    const state = fixture({ hands: { ana: ["S7"], bo: ["C3"] }, discard: ["D5"] });
    state.discard = [];
    state.held = { cardId: "D5", fromDiscard: true };

    // It was face up on the pile a moment ago, so hiding it now would be a
    // fiction - and knowing it is exactly what makes taking one a decision.
    expect(viewFor(state, "bo").heldCard?.id).toBe("D5");
  });

  it("leaves heldBy null when nobody is holding anything", () => {
    const state = fixture({ hands: { ana: ["S7"], bo: ["C3"] } });

    expect(viewFor(state, "ana").heldBy).toBeNull();
  });

  it("shows a pending power only to the player who must resolve it", () => {
    const state = fixture({ hands: { ana: ["S7"], bo: ["C3"] } });
    state.pendingPower = "peekOther";

    expect(viewFor(state, "ana").pendingPower).toBe("peekOther");
    expect(viewFor(state, "bo").pendingPower).toBeNull();
  });

  it("publishes the discard top to everyone, since slapping depends on it", () => {
    const state = fixture({ hands: { ana: ["S7"], bo: ["C3"] }, discard: ["S2", "H9"] });
    for (const viewer of ["ana", "bo"]) {
      expect(viewFor(state, viewer).discardTop?.id).toBe("H9");
      expect(viewFor(state, viewer).discardCount).toBe(2);
    }
  });
});

describe("knowledge follows the card, not the slot", () => {
  it("carries a peeked card's knowledge into its new hand after a swap", () => {
    const state = fixture({
      hands: { ana: ["S7"], bo: ["C3", "D9"], cy: ["H4"] },
      rules: { serverRemembersPeeks: true },
    });

    // Ana peeks Bo's slot 1.
    learn(state, "D9", "ana");
    expect(slotFaces(viewFor(state, "ana"), "bo")).toEqual([null, "D9"]);

    // A jack or queen moves that card to Cy's slot 0.
    state.seats[1]!.hand[1] = "H4";
    state.seats[2]!.hand[0] = "D9";

    // Ana should now know Cy's slot 0 - the knowledge travelled with the card.
    // Slot-keyed knowledge would have wrongly left her "knowing" Bo's slot 1.
    expect(slotFaces(viewFor(state, "ana"), "cy")).toEqual(["D9"]);
    expect(slotFaces(viewFor(state, "ana"), "bo")).toEqual([null, null]);
  });

  it("tracks knowledge independently per player", () => {
    const state = fixture({ hands: { ana: ["S7"], bo: ["C3"] } });
    learn(state, "S7", "ana");

    expect(knows(state, "S7", "ana")).toBe(true);
    expect(knows(state, "S7", "bo")).toBe(false);
  });

  it("lets two players know the same card", () => {
    const state = fixture({ hands: { ana: ["S7"], bo: ["C3"] } });
    learn(state, "S7", "ana");
    learn(state, "S7", "bo");

    expect(knows(state, "S7", "ana")).toBe(true);
    expect(knows(state, "S7", "bo")).toBe(true);
  });
});

describe("who opens the round", () => {
  /**
   * Not the host, every time.
   *
   * Seat zero is whoever made the table, and opening is worth something: you
   * act on a table nobody has touched, and you can call Cambio before anyone
   * has improved a hand. Handing that to the host every round because they
   * clicked Create is an accident of how the room was built, not a rule.
   */
  it("draws a starting seat instead of always starting at the host", () => {
    const seen = new Set<number>();
    for (let seed = 0; seed < 40; seed++) {
      let state = emptyState("TEST", "ana");
      for (const id of ["ana", "bo", "cy", "di"]) state = addSeat(state, { id, name: id });
      state = startRound(state, mulberry32(seed));
      seen.add(state.turnIndex);
    }

    // Every seat gets a go across the seeds, and the host's is only one of them.
    expect([...seen].sort()).toEqual([0, 1, 2, 3]);
  });

  it("always draws a seat that exists", () => {
    for (let seed = 0; seed < 40; seed++) {
      let state = emptyState("TEST", "ana");
      for (const id of ["ana", "bo", "cy"]) state = addSeat(state, { id, name: id });
      state = startRound(state, mulberry32(seed));
      expect(state.seats[state.turnIndex]).toBeDefined();
    }
  });
});

describe("slap availability", () => {
  it("is open during play while a discard top exists", () => {
    const state = fixture({ hands: { ana: ["S7"], bo: ["C3"] }, discard: ["S2"] });
    expect(slapOpen(state)).toBe(true);
    expect(viewFor(state, "ana").slapOpen).toBe(true);
  });

  it("is closed with an empty discard pile", () => {
    const state = fixture({ hands: { ana: ["S7"], bo: ["C3"] }, discard: [] });
    expect(slapOpen(state)).toBe(false);
  });

  it("is closed in the lobby, the study phase, and once the cards are over", () => {
    for (const phase of ["lobby", "study", "showdown", "finished"] as const) {
      const state = fixture({ hands: { ana: ["S7"], bo: ["C3"] }, discard: ["S2"], phase });
      expect(slapOpen(state), phase).toBe(false);
    }
  });

  it("stays open through last call, which is the whole point of it", () => {
    const state = fixture({ hands: { ana: ["S7"], bo: ["C3"] }, discard: ["S2"], phase: "lastCall" });
    expect(slapOpen(state)).toBe(true);
    expect(viewFor(state, "ana").slapOpen).toBe(true);
  });

  it("is closed while a slapper still owes a card", () => {
    const state = fixture({ hands: { ana: ["S7"], bo: ["C3"] }, discard: ["S2"] });
    state.slapGiveFor = { slapperId: "ana", targetId: "bo" };
    expect(slapOpen(state)).toBe(false);
  });

  it("honours the rule flag for slapping after a Cambio call", () => {
    const base = { hands: { ana: ["S7"], bo: ["C3"] }, discard: ["S2"] };

    const live = fixture({ ...base, rules: { slapAfterCambio: true } });
    live.cambioCallerId = "ana";
    expect(slapOpen(live)).toBe(true);

    const closed = fixture({ ...base, rules: { slapAfterCambio: false } });
    closed.cambioCallerId = "ana";
    expect(slapOpen(closed)).toBe(false);
  });
});
