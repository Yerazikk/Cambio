import { describe, expect, it } from "vitest";
import { celebrationFor, isSixSeven } from "@cambio/shared";
import { viewFor } from "../../src/engine/state.js";
import { fixture } from "../helpers.js";

/**
 * What a screen throws in the air when the cards go over.
 *
 * Both celebrations are read off the showdown view, which is the one moment
 * every hand is face up - so these go through `viewFor` rather than poking at
 * the state, because a hand nobody can see is a hand nobody celebrates.
 */
function showdown(spec: Parameters<typeof fixture>[0], winnerId: string | null = null) {
  const state = fixture({ ...spec, phase: "showdown" });
  state.winnerId = winnerId;
  return state;
}

describe("celebrating the end of a round", () => {
  it("showers the player who won", () => {
    const state = showdown({ hands: { ana: ["S2", "S3"], bo: ["C9", "D10"] }, discard: ["D2"] }, "ana");

    expect(celebrationFor(viewFor(state, "ana"), "ana")).toBe("win");
    expect(celebrationFor(viewFor(state, "bo"), "bo")).toBeNull();
  });

  it("showers everybody on the winning side", () => {
    const state = showdown({
      hands: { ana: ["S2", "S3"], bo: ["C9", "D10"], cy: ["H4", "H5"] },
      discard: ["D2"],
      teams: { ana: "A", cy: "A" },
    });
    state.winningTeam = "A";

    expect(celebrationFor(viewFor(state, "cy"), "cy")).toBe("win");
    expect(celebrationFor(viewFor(state, "bo"), "bo")).toBeNull();
  });

  it("gives nobody anything while the round is still being played", () => {
    const state = showdown({ hands: { ana: ["S6", "S7"], bo: ["C9", "D10"] }, discard: ["D2"] });
    state.phase = "awaitingAction";

    expect(celebrationFor(viewFor(state, "ana"), "ana")).toBeNull();
  });

  /*
   * The table's own joke, and the one celebration that is not about winning:
   * it belongs to the player holding the hand and is shown to them alone.
   */
  it("showers a six and a seven, win or lose", () => {
    const state = showdown({ hands: { ana: ["S9", "S10"], bo: ["C6", "D7"] }, discard: ["D2"] }, "ana");

    expect(celebrationFor(viewFor(state, "bo"), "bo")).toBe("sixSeven");
    // And it is the holder's own: Ana's screen knows nothing of it.
    expect(celebrationFor(viewFor(state, "ana"), "ana")).toBe("win");
  });

  it("prefers the six and seven to the win, for the player who did both", () => {
    const state = showdown({ hands: { ana: ["S6", "S7"], bo: ["C9", "D10"] }, discard: ["D2"] }, "ana");

    expect(celebrationFor(viewFor(state, "ana"), "ana")).toBe("sixSeven");
  });

  it("keeps the joke to fun mode, and the win to every table", () => {
    const state = showdown({ hands: { ana: ["S9", "S10"], bo: ["C6", "D7"] }, discard: ["D2"] }, "ana");
    state.funMode = false;

    expect(celebrationFor(viewFor(state, "bo"), "bo")).toBeNull();
    expect(celebrationFor(viewFor(state, "ana"), "ana")).toBe("win");
  });

  it("needs both cards, and reads them off the hand that is showing", () => {
    const sixOnly = showdown({ hands: { ana: ["S6", "S9"], bo: ["C2", "D3"] }, discard: ["D2"] }, "bo");
    expect(celebrationFor(viewFor(sixOnly, "ana"), "ana")).toBeNull();

    // Face down is not showing, so mid-round the hand says nothing either way.
    const playing = fixture({ hands: { ana: ["S6", "S7"], bo: ["C2", "D3"] }, discard: ["D2"] });
    expect(isSixSeven(viewFor(playing, "ana").players[0]!.slots)).toBe(false);
  });
});
