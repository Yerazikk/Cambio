import { expect, test } from "@playwright/test";
import {
  callCambio,
  currentPlayer,
  endRound,
  playSafeTurn,
  playUntilRoundEnds,
  seatTable,
  startRound,
} from "./fixtures.js";

test.describe("playing by clicking", () => {
  test("draws a card and swaps it into a chosen slot", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    await startRound(players);
    const actor = await currentPlayer(players);
    const other = players.find((p) => p !== actor)!;

    const deckBefore = Number(await actor.page.getByTestId("deck-count").innerText());

    await actor.page.getByTestId("deck").click();
    await expect(actor.page.getByTestId("held-card")).toBeVisible();
    await expect(actor.page.getByTestId("prompt")).toContainText(/swap it into your hand/i);
    // The drawn card is visible to the drawer only.
    await expect(other.page.getByTestId("held-card")).toHaveCount(0);

    await actor.slot(2).click();

    await expect(actor.page.getByTestId("held-card")).toHaveCount(0);
    await expect(actor.page.getByTestId("deck-count")).toHaveText(String(deckBefore - 1));
    // The turn moved on.
    await expect(actor.page.getByTestId("prompt")).not.toContainText(/your turn/i);

    for (const player of players) await player.close();
  });

  test("discards a drawn card instead of keeping it", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    await startRound(players);
    const actor = await currentPlayer(players);

    await actor.page.getByTestId("deck").click();
    await expect(actor.page.getByTestId("discard-drawn")).toBeVisible();
    const discardBefore = Number(await actor.page.getByTestId("discard-count").innerText());

    await actor.page.getByTestId("discard-drawn").click();

    await expect(actor.page.getByTestId("discard-count")).toHaveText(String(discardBefore + 1));

    for (const player of players) await player.close();
  });

  test("discards a drawn card by clicking the discard pile itself", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    await startRound(players);
    const actor = await currentPlayer(players);

    await actor.page.getByTestId("deck").click();
    await expect(actor.page.getByTestId("held-card")).toBeVisible();
    const discardBefore = Number(await actor.page.getByTestId("discard-count").innerText());

    await actor.page.getByTestId("discard").click();

    await expect(actor.page.getByTestId("discard-count")).toHaveText(String(discardBefore + 1));
    await expect(actor.page.getByTestId("held-card")).toHaveCount(0);

    for (const player of players) await player.close();
  });

  test("refuses to let a player act out of turn", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    await startRound(players);
    const actor = await currentPlayer(players);
    const waiting = players.find((p) => p !== actor)!;

    // The deck is not even clickable for the player without the turn.
    await expect(waiting.page.getByTestId("deck")).not.toHaveClass(/card--targetable/);
    await expect(waiting.page.getByTestId("cambio-button")).toHaveCount(0);

    for (const player of players) await player.close();
  });

  test("keeps both players' boards in step", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    const [ana, bo] = players;
    await startRound(players);

    await playSafeTurn(players);
    await playSafeTurn(players);

    const anaDeck = await ana!.page.getByTestId("deck-count").innerText();
    const boDeck = await bo!.page.getByTestId("deck-count").innerText();
    expect(anaDeck).toBe(boDeck);

    const anaDiscard = await ana!.page.getByTestId("discard-count").innerText();
    const boDiscard = await bo!.page.getByTestId("discard-count").innerText();
    expect(anaDiscard).toBe(boDiscard);

    for (const player of players) await player.close();
  });

  test("hides every hand from everyone during play", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    await startRound(players);
    await playSafeTurn(players);

    for (const player of players) {
      // Only the discard top is ever face up on the table.
      await expect(player.page.getByTestId("seat-Ana").locator(".card--up")).toHaveCount(0);
      await expect(player.page.getByTestId("seat-Bo").locator(".card--up")).toHaveCount(0);
    }
    for (const player of players) await player.close();
  });

  test("holds the studied cards up until the whole table is ready", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    const [ana, bo] = players;
    await ana!.page.getByTestId("start-button").click();
    for (const player of players) {
      await expect(player.page.getByTestId("ready-button")).toBeVisible();
    }

    await ana!.slot(1).click();
    await ana!.slot(3).click();
    // Both stay up while she reads them: these are the hand she plays the
    // round from, and they used to expire under whoever was slowest to look.
    await expect(ana!.slot(1)).toHaveClass(/card--up/);
    await expect(ana!.slot(3)).toHaveClass(/card--up/);

    await ana!.page.getByTestId("ready-button").click();
    // Still up - the table is waiting on Bo, and until he is done nothing
    // about the round has actually started.
    await ana!.page.waitForTimeout(6_000);
    await expect(ana!.slot(1)).toHaveClass(/card--up/);

    await bo!.slot(1).click();
    await bo!.slot(3).click();
    await bo!.page.getByTestId("ready-button").click();

    // Everyone is ready, so every studied card goes down at once - and from
    // here remembering them is the player's job, which is the game.
    await expect(ana!.slot(1)).not.toHaveClass(/card--up/, { timeout: 10_000 });
    await expect(ana!.slot(3)).not.toHaveClass(/card--up/);
    await expect(bo!.slot(1)).not.toHaveClass(/card--up/);

    for (const player of players) await player.close();
  });
});

test.describe("calling Cambio", () => {
  test("ends the round and shows everyone the same result", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    await startRound(players);

    await playSafeTurn(players);

    await callCambio(players);

    // Everyone else gets one last turn, then the table goes to last call.
    await playUntilRoundEnds(players);

    /*
     * The showdown: every hand face up on the table itself, scores already
     * settled, waiting on the host. This is the look at the cards that the
     * round used to take away the instant it ended.
     */
    for (const player of players) {
      await expect(player.page.getByTestId("seat-Ana").locator(".card--up")).toHaveCount(4);
      await expect(player.page.getByTestId("seat-Bo").locator(".card--up")).toHaveCount(4);
    }
    await endRound(players);

    for (const player of players) {
      await expect(player.page.getByTestId("game-over")).toBeVisible();
      // Final hands are revealed and scored for both seats.
      await expect(player.page.getByTestId("final-Ana")).toBeVisible();
      await expect(player.page.getByTestId("final-Bo")).toBeVisible();
    }

    const anaResult = await players[0]!.page.getByTestId("game-over").innerText();
    const boResult = await players[1]!.page.getByTestId("game-over").innerText();
    // Both see the same scores, even though the winner line is phrased per player.
    expect(anaResult.match(/-?\d+/g)).toEqual(boResult.match(/-?\d+/g));

    for (const player of players) await player.close();
  });

  /*
   * Winning is the one celebration every table gets, fun mode or not - it is
   * the result, not decoration. With fun mode off it is also the only one, so
   * exactly one screen should have paper on it: the winner's.
   */
  test("throws confetti on the winner's screen and nobody else's", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    await players[0]!.page.getByTestId("fun-off").click();
    await expect(players[0]!.page.getByTestId("fun-off")).toHaveAttribute("aria-pressed", "true");

    await startRound(players);
    await playSafeTurn(players);
    await callCambio(players);
    await playUntilRoundEnds(players);

    // The showdown: the cards are over, the result is settled, the paper is up.
    await expect(players[0]!.page.getByTestId("end-game")).toBeVisible({ timeout: 20_000 });
    const showering = await Promise.all(players.map((p) => p.page.locator(".confetti").count()));
    expect(showering.filter((count) => count > 0)).toHaveLength(1);

    // And it is the winner who got it, which the showdown says out loud.
    const winner = players[showering.findIndex((count) => count > 0)]!;
    await expect(winner.page.getByTestId("prompt")).toContainText(
      new RegExp(`(${winner.name}|you|your team) wins`, "i"),
    );

    for (const player of players) await player.close();
  });

  test("hides the Cambio button once it has been called", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo", "Cy"]);
    await startRound(players);

    await callCambio(players);

    const next = await currentPlayer(players);
    await expect(next.page.getByTestId("cambio-button")).toHaveCount(0);
    await expect(next.page.getByTestId("table")).toHaveAttribute("data-my-turn", "");

    for (const player of players) await player.close();
  });

  test("plays another round for the whole table from the result screen", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    const [ana, bo] = players;
    await startRound(players);

    await callCambio(players);
    await playUntilRoundEnds(players);
    await endRound(players);

    // Anyone may play again - the round is over, so there is nothing left to
    // disrupt, and a table whose host has gone should not be stuck here.
    await expect(ana!.page.getByTestId("play-again")).toBeVisible();
    await expect(bo!.page.getByTestId("play-again")).toBeVisible();

    await bo!.page.getByTestId("play-again").click();

    // It goes back to the lobby rather than dealing: between rounds is when a
    // table changes its pack, its cards, or who is sitting at it.
    for (const player of players) {
      await expect(player.page.getByTestId("game-over")).toHaveCount(0);
      await expect(player.page.getByTestId("room-code")).toBeVisible();
    }

    // And the host can deal again from there.
    await ana!.page.getByTestId("start-button").click();
    for (const player of players) {
      await expect(player.page.getByTestId("ready-button")).toBeVisible();
      await expect(player.page.getByTestId("prompt")).toContainText(/study your 2 bottom cards/i);
    }

    for (const player of players) await player.close();
  });

  test("returns to the start screen from the result", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    await startRound(players);

    await callCambio(players);
    await playUntilRoundEnds(players);
    await endRound(players);

    await players[0]!.page.getByTestId("over-leave").click();
    await expect(players[0]!.page.getByTestId("name-input")).toBeVisible();

    for (const player of players) await player.close();
  });
});
