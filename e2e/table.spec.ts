import { expect, test, type Page } from "@playwright/test";
import { currentPlayer, seatTable, startRound, type Player } from "./fixtures.js";

/**
 * Watch for a class to appear on an element, starting before the move that
 * causes it. The move animations are deliberately short-lived, so polling
 * after the fact would be racing them.
 */
function waitForClass(page: Page, testId: string, className: string): Promise<unknown> {
  return page.waitForFunction(
    ([id, cls]) => document.querySelector(`[data-testid="${id}"]`)?.className.includes(cls as string) ?? false,
    [testId, className],
    { polling: 25, timeout: 10_000 },
  );
}

/**
 * How far up the felt an element is currently sitting, in pixels.
 *
 * Read off the computed transform rather than the box, because a seat is
 * positioned by a percentage translate of its own height and the number that
 * matters is that translate.
 */
function liftOf(page: Page, testId: string): Promise<number> {
  return page.evaluate((id) => {
    const el = document.querySelector(`[data-testid="${id}"]`);
    if (el === null) throw new Error(`no ${id}`);
    return new DOMMatrixReadOnly(getComputedStyle(el).transform).f;
  }, testId);
}

/**
 * Where it comes to rest, having first left `from`.
 *
 * Both halves are needed. A seat glides, so reading it the moment a move
 * lands reads a number partway through a transition - true for one frame and
 * useless to assert against. But a glide also does not begin on the frame the
 * state changes, so waiting only for the number to hold still answers with
 * the number it started at, before it ever moved.
 */
async function liftAfterMove(page: Page, testId: string, from: number): Promise<number> {
  await page.waitForFunction(
    ([id, was]) => {
      const el = document.querySelector(`[data-testid="${id as string}"]`);
      if (el === null) return false;
      return Math.abs(new DOMMatrixReadOnly(getComputedStyle(el).transform).f - (was as number)) > 0.5;
    },
    [testId, from] as const,
    { polling: 25, timeout: 10_000 },
  );
  let last = await liftOf(page, testId);
  for (let i = 0; i < 40; i += 1) {
    await page.waitForTimeout(50);
    const now = await liftOf(page, testId);
    if (Math.abs(now - last) < 0.5) return now;
    last = now;
  }
  throw new Error(`${testId} never stopped moving`);
}

const log = (player: Player) => player.page.getByTestId("table-log");

test.describe("seating", () => {
  test("puts every player in their own bottom seat, with the rest round the table", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo", "Cy", "Di"]);
    await startRound(players);
    const [ana, bo, cy] = players;

    // Each player faces their own hand from the bottom of the table...
    for (const player of players) {
      await expect(player.page.getByTestId(`seat-${player.name}`)).toHaveClass(/seat--you/);
      await expect(player.page.getByTestId(`seat-${player.name}`)).toHaveClass(/seat--bottom/);
    }

    // ...and the others keep the order they sit in, so the player who plays
    // after you is on your left and the table runs clockwise from there.
    await expect(ana!.page.getByTestId("seat-Bo")).toHaveClass(/seat--left/);
    await expect(ana!.page.getByTestId("seat-Cy")).toHaveClass(/seat--top/);
    await expect(ana!.page.getByTestId("seat-Di")).toHaveClass(/seat--right/);

    // The same four people, seen from one seat further round.
    await expect(bo!.page.getByTestId("seat-Cy")).toHaveClass(/seat--left/);
    await expect(bo!.page.getByTestId("seat-Ana")).toHaveClass(/seat--right/);
    await expect(cy!.page.getByTestId("seat-Ana")).toHaveClass(/seat--top/);

    for (const player of players) await player.close();
  });
});

test.describe("watching the other players", () => {
  test("shows a drawn card sitting at the drawer's seat, face down to everyone else", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    await startRound(players);
    const actor = await currentPlayer(players);
    const other = players.find((p) => p !== actor)!;

    await actor.page.getByTestId("deck").click();

    // The drawer sees the face; the table sees only that a card is in hand.
    await expect(actor.page.getByTestId("held-card").locator(".card--up")).toHaveCount(1);
    const marker = other.page.getByTestId(`held-${actor.name}`);
    await expect(marker).toBeVisible();
    await expect(marker.locator(".card--down")).toHaveCount(1);
    await expect(other.page.getByTestId(`seat-${actor.name}`)).toHaveClass(/seat--holding/);

    // And it is gone from both screens once it goes into the hand.
    await actor.slot(0).click();
    await expect(other.page.getByTestId(`held-${actor.name}`)).toHaveCount(0);

    for (const player of players) await player.close();
  });

  test("shows a card taken off the discard pile to the whole table", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    await startRound(players);
    const actor = await currentPlayer(players);
    const other = players.find((p) => p !== actor)!;

    const top = await actor.page.getByTestId("discard").innerText();
    await actor.page.getByTestId("discard").click();

    // It was face up on the pile a moment ago, so everyone can still read it.
    const marker = other.page.getByTestId(`held-${actor.name}`);
    await expect(marker.locator(".card--up")).toHaveCount(1);
    await expect(marker).toContainText(top.trim().split("\n")[0]!);

    for (const player of players) await player.close();
  });

  test("flashes the card someone looks at on every screen, without showing its face", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    const [ana, bo] = players;
    await ana!.page.getByTestId("start-button").click();
    await expect(ana!.page.getByTestId("ready-button")).toBeVisible();

    // Slot 1 is the bottom row, which is the row a player may study.
    const seen = waitForClass(bo!.page, "slot-Ana-1", "card--did-peek");
    await ana!.slot(1).click();
    await seen;

    // Bo saw which card was picked up, and is told so in words - but the card
    // itself never turned over on their screen.
    await expect(log(bo!)).toContainText("Ana looks at their own card");
    await expect(bo!.slotOf("Ana", 1)).not.toHaveClass(/card--up/);

    for (const player of players) await player.close();
  });

  /*
   * The ring says a card was touched; the card crossing the felt says where
   * it went. In a game played face down that journey is most of what anyone
   * can actually see of another player's turn, so it is worth pinning down.
   */
  test("flies the cards across the table and clears them up when they land", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    await startRound(players);
    const actor = await currentPlayer(players);
    const other = players.find((p) => p !== actor)!;

    // Drawing sends one card: deck to hand.
    await actor.page.getByTestId("deck").click();
    await expect(other.page.locator(".flight")).toHaveCount(1);
    await expect(other.page.locator(".flight")).toHaveCount(0, { timeout: 4_000 });

    /*
     * Swapping it in sends two in opposite directions: the drawn card into
     * the slot, and the card it displaces out to the pile. The one going to
     * the pile is face up, because that is where it has landed - and it must
     * be the card that actually landed there, not the one that was on top
     * before it.
     */
    await actor.slot(1).click();
    const flying = other.page.locator(".flight");
    await expect(flying).toHaveCount(2);
    await expect(flying.locator(".card--up")).toHaveCount(1);

    // The pile's text is the rank over the suit, so the rank is its first line.
    const top = (await other.page.getByTestId("discard").innerText()).trim();
    await expect(flying.locator(".card--up")).toContainText(top.split("\n")[0]!);

    await expect(flying).toHaveCount(0, { timeout: 4_000 });

    for (const player of players) await player.close();
  });

  /*
   * The bug this pins down: a flight measures both its ends off the table as
   * it leaves, and the move that sends one is the same move that puts the
   * picked-up layout back - the drawer's seat down off its raised position,
   * the watcher's grown row away again. Settling on that state aimed the card
   * at a slot that was already sliding out from under it.
   *
   * So the places are held open until the cards land, at both seats: the
   * card's own box stays measurable (hidden, because the card is in the air
   * now) and the seat keeps the shape it had when the flight was measured.
   */
  test("holds the drawn card's place open until the cards it threw have landed", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    await startRound(players);
    const actor = await currentPlayer(players);
    const other = players.find((p) => p !== actor)!;

    const seat = `seat-${actor.name}`;
    const resting = await liftOf(actor.page, seat);

    await actor.page.getByTestId("deck").click();
    const hand = actor.page.getByTestId("held-card");
    const marker = other.page.getByTestId(`held-${actor.name}`);
    await expect(hand).toBeVisible();
    await expect(marker).toBeVisible();

    // The seat draws back up the felt to make room for the hand in front of it.
    const raised = await liftAfterMove(actor.page, seat, resting);
    expect(raised).toBeLessThan(resting);

    await actor.slot(1).click();

    /*
     * Mid-flight: the card is gone from both, but its place is not. Hidden
     * rather than removed is the whole point - a box that is not there is a
     * box the flight layer cannot measure, and the card would go back to
     * flying out of the middle of the hand.
     */
    await expect(other.page.locator(".flight")).toHaveCount(2);
    await expect(hand).toHaveAttribute("data-settling", "");
    await expect(marker).toHaveAttribute("data-settling", "");
    await expect(hand).toHaveCSS("opacity", "0");
    await expect(marker).toHaveCSS("opacity", "0");
    /*
     * Not merely "still high", but exactly where it was: the seat has not so
     * much as started back down, so the slot the card is flying to is still
     * the slot it was aimed at.
     */
    expect(await liftOf(actor.page, seat)).toBeCloseTo(raised, 0);

    // And once they have landed, the seat goes back to where it sits.
    await expect(other.page.locator(".flight")).toHaveCount(0, { timeout: 4_000 });
    await expect(hand).toHaveCount(0);
    await expect(marker).toHaveCount(0);
    expect(await liftAfterMove(actor.page, seat, raised)).toBeCloseTo(resting, 0);

    for (const player of players) await player.close();
  });

  test("flashes both ends of a swap, and names them in the log", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    await startRound(players);
    const actor = await currentPlayer(players);
    const other = players.find((p) => p !== actor)!;

    // Drawing and swapping is the one move always available; it replaces one
    // card in the actor's hand and sends the old one to the pile.
    await actor.page.getByTestId("deck").click();
    const landed = waitForClass(other.page, `slot-${actor.name}-1`, "card--did-replace");
    await actor.slot(1).click();
    await landed;

    await expect(log(other)).toContainText(`${actor.name} swaps it into their hand`);
    // And the same move reads as yours on your own screen.
    await expect(log(actor)).toContainText("You swap it into your hand");

    for (const player of players) await player.close();
  });
});
