import { describe, expect, it } from "vitest";
import { handScore, rawScores, settle } from "../../src/engine/score.js";
import { ALL_CARDS, fixture } from "../helpers.js";

describe("hand scoring", () => {
  const score = (ids: string[]) => handScore(ids, ALL_CARDS);

  it("scores an empty hand as zero", () => {
    expect(score([])).toBe(0);
  });

  it("sums aces and pips", () => {
    expect(score(["S1", "S2", "S3"])).toBe(6);
    expect(score(["H10", "D4"])).toBe(14);
  });

  it("scores jacks and queens as ten each", () => {
    expect(score(["S11", "H12"])).toBe(20);
  });

  it("makes a pair of red kings the best possible hand", () => {
    expect(score(["H13", "D13"])).toBe(-2);
  });

  it("prices a black king as a court card, not as a disaster", () => {
    expect(score(["S13", "C13"])).toBe(20);
    expect(score(["S13"])).toBe(score(["S11"]));
  });

  it("scores jokers as zero", () => {
    expect(score(["X0", "X1"])).toBe(0);
  });

  it("lets red kings pull a hand below zero", () => {
    expect(score(["H13", "D13", "X0", "S1"])).toBe(-1);
  });
});

describe("settling a round", () => {
  it("awards the win to the Cambio caller when their hand is lowest", () => {
    const state = fixture({ hands: { ana: ["H13"], bo: ["S5"] }, phase: "finished" });
    state.cambioCallerId = "ana";

    const result = settle(state);
    expect(result.winnerId).toBe("ana");
    expect(result.callerMissed).toBe(false);
    expect(result.scores.get("ana")).toBe(-1);
    expect(result.scores.get("bo")).toBe(5);
  });

  it("gives ties to the caller, since calling carried the risk", () => {
    const state = fixture({ hands: { ana: ["S5"], bo: ["C5"] }, phase: "finished" });
    state.cambioCallerId = "ana";

    const result = settle(state);
    expect(result.winnerId).toBe("ana");
    expect(result.callerMissed).toBe(false);
    expect(result.scores.get("ana")).toBe(5);
  });

  /*
   * Calling costs nothing. A caller who was not lowest is answered by the
   * round itself - they ended it holding a hand that loses - and charging
   * them on top of that was punishing the only move that makes the game end.
   */
  it("charges a caller who was not lowest nothing, and hands the win elsewhere", () => {
    const state = fixture({ hands: { ana: ["S5"], bo: ["S1"] }, phase: "finished" });
    state.cambioCallerId = "ana";

    const result = settle(state);
    expect(result.winnerId).toBe("bo");
    expect(result.callerMissed).toBe(true);
    expect(result.scores.get("ana")).toBe(5); // the hand, and nothing added to it
    expect(result.scores.get("bo")).toBe(1);
  });

  it("breaks a tie between non-callers by seat order, never by map order", () => {
    const state = fixture({
      hands: { ana: ["S13"], bo: ["S2"], cy: ["H2"] },
      phase: "finished",
    });
    state.cambioCallerId = "ana";

    const result = settle(state);
    expect(result.scores.get("ana")).toBe(10); // a black king, and nothing more
    expect(result.winnerId).toBe("bo"); // bo seats before cy
  });

  it("leaves no winning team at a table where nobody picked one", () => {
    const state = fixture({ hands: { ana: ["S5"], bo: ["S1"] }, phase: "finished" });
    expect(settle(state).winningTeam).toBeNull();
  });

  it("scores a hand as what is in it, caller or not", () => {
    const state = fixture({ hands: { ana: ["S5"], bo: ["S1"] }, phase: "finished" });
    state.cambioCallerId = "ana";

    const raw = rawScores(state);
    expect(raw.get("ana")).toBe(5);
    expect(raw.get("bo")).toBe(1);
    // And the settled scores say the same: nothing is added anywhere.
    expect(settle(state).scores.get("ana")).toBe(5);
  });
});

describe("settling a round played as teams", () => {
  it("totals the hands per side, so the lowest total wins rather than the lowest hand", () => {
    const state = fixture({
      // Bo holds the best hand at the table, and still loses: ana's 10
      // outweighs cy's ace.
      hands: { ana: ["S10"], bo: ["H13"], cy: ["S1"], dee: ["S2"] },
      teams: { ana: "A", bo: "A", cy: "B", dee: "B" },
      phase: "finished",
    });

    const result = settle(state);
    expect(result.winningTeam).toBe("B");
    expect(result.winnerId).toBe("cy");
  });

  it("crowns the best hand inside the winning side", () => {
    const state = fixture({
      hands: { ana: ["S2"], bo: ["X0"], cy: ["S9"], dee: ["H9"] },
      teams: { ana: "A", bo: "A", cy: "B", dee: "B" },
      phase: "finished",
    });

    const result = settle(state);
    expect(result.winningTeam).toBe("A");
    expect(result.winnerId).toBe("bo"); // the joker, not the deuce
  });

  it("counts a player who picked no partner as a side of their own", () => {
    const state = fixture({
      hands: { ana: ["S6"], bo: ["H6"], cy: ["S5"] },
      teams: { ana: "A", bo: "A" },
      phase: "finished",
    });

    const result = settle(state);
    // Twelve between the pair of them, against cy's five.
    expect(result.winningTeam).toBeNull();
    expect(result.winnerId).toBe("cy");
  });

  it("treats a team of one as no team at all", () => {
    const state = fixture({
      hands: { ana: ["S1"], bo: ["S5"] },
      teams: { ana: "A" },
      phase: "finished",
    });

    const result = settle(state);
    expect(result.winningTeam).toBeNull();
    expect(result.winnerId).toBe("ana");
  });

  it("gives the caller's side the tiebreak, as it would the caller alone", () => {
    const state = fixture({
      hands: { ana: ["S3"], bo: ["S4"], cy: ["H3"], dee: ["H4"] },
      teams: { ana: "A", bo: "A", cy: "B", dee: "B" },
      phase: "finished",
    });
    state.cambioCallerId = "cy";

    const result = settle(state);
    expect(result.callerMissed).toBe(false);
    expect(result.winningTeam).toBe("B");
  });

  /*
   * Calling is still a bet on your own hand - a partner's ace does not make
   * the caller lowest - but what the bet costs is the tiebreak, not points.
   */
  it("costs a caller who was not lowest their side's tiebreak, and nothing else", () => {
    /*
     * Both sides total eight either way, so the tiebreak is the only thing
     * left to settle it - and the caller's side is seated second, so winning
     * the tie can only be the tiebreak and never seat order.
     */
    const landed = fixture({
      hands: { cy: ["C4"], dee: ["D4"], ana: ["S3"], bo: ["H5"] },
      teams: { cy: "B", dee: "B", ana: "A", bo: "A" },
      phase: "finished",
    });
    landed.cambioCallerId = "ana"; // lowest at the table on a three

    expect(settle(landed).callerMissed).toBe(false);
    expect(settle(landed).winningTeam).toBe("A");

    // The same eight apiece, with the call missed: bo's three is lower than
    // the caller's five, so the tiebreak is forfeit and seat order takes it.
    const missed = fixture({
      hands: { cy: ["C4"], dee: ["D4"], ana: ["S5"], bo: ["H3"] },
      teams: { cy: "B", dee: "B", ana: "A", bo: "A" },
      phase: "finished",
    });
    missed.cambioCallerId = "ana";

    const result = settle(missed);
    expect(result.callerMissed).toBe(true);
    // A partner's lower hand does not make the call right, and the caller is
    // still scored on exactly what they are holding.
    expect(result.scores.get("ana")).toBe(5);
    expect(result.winningTeam).toBe("B");
  });
});
