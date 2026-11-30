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
    expect(result.callerPenalised).toBe(false);
    expect(result.scores.get("ana")).toBe(-1);
    expect(result.scores.get("bo")).toBe(5);
  });

  it("gives ties to the caller, since calling carried the risk", () => {
    const state = fixture({ hands: { ana: ["S5"], bo: ["C5"] }, phase: "finished" });
    state.cambioCallerId = "ana";

    const result = settle(state);
    expect(result.winnerId).toBe("ana");
    expect(result.callerPenalised).toBe(false);
    expect(result.scores.get("ana")).toBe(5);
  });

  it("penalises a caller who was not lowest, and hands the win elsewhere", () => {
    const state = fixture({ hands: { ana: ["S5"], bo: ["S1"] }, phase: "finished" });
    state.cambioCallerId = "ana";

    const result = settle(state);
    expect(result.winnerId).toBe("bo");
    expect(result.callerPenalised).toBe(true);
    expect(result.scores.get("ana")).toBe(15); // 5 + the 10-point penalty
    expect(result.scores.get("bo")).toBe(1);
  });

  it("breaks a tie between non-callers by seat order, never by map order", () => {
    const state = fixture({
      hands: { ana: ["S13"], bo: ["S2"], cy: ["H2"] },
      phase: "finished",
    });
    state.cambioCallerId = "ana";

    const result = settle(state);
    expect(result.scores.get("ana")).toBe(20); // a black king's 10, and 10 more
    expect(result.winnerId).toBe("bo"); // bo seats before cy
  });

  it("honours a reconfigured penalty", () => {
    const state = fixture({
      hands: { ana: ["S5"], bo: ["S1"] },
      phase: "finished",
      rules: { cambioPenalty: 25 },
    });
    state.cambioCallerId = "ana";

    expect(settle(state).scores.get("ana")).toBe(30);
  });

  it("leaves no winning team at a table where nobody picked one", () => {
    const state = fixture({ hands: { ana: ["S5"], bo: ["S1"] }, phase: "finished" });
    expect(settle(state).winningTeam).toBeNull();
  });

  it("reports raw scores without any penalty applied", () => {
    const state = fixture({ hands: { ana: ["S5"], bo: ["S1"] }, phase: "finished" });
    state.cambioCallerId = "ana";

    const raw = rawScores(state);
    expect(raw.get("ana")).toBe(5);
    expect(raw.get("bo")).toBe(1);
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
    expect(result.callerPenalised).toBe(false);
    expect(result.winningTeam).toBe("B");
  });

  it("penalises a caller who was not lowest even when their side still wins", () => {
    const state = fixture({
      hands: { ana: ["S4"], bo: ["S1"], cy: ["S9"], dee: ["H9"] },
      teams: { ana: "A", bo: "A", cy: "B", dee: "B" },
      phase: "finished",
    });
    state.cambioCallerId = "ana";

    const result = settle(state);
    // Calling Cambio is a bet on your own hand, so bo's ace does not cover it.
    expect(result.callerPenalised).toBe(true);
    expect(result.scores.get("ana")).toBe(14);
    expect(result.winningTeam).toBe("A"); // 15 against 18, even so
    expect(result.winnerId).toBe("bo");
  });
});
