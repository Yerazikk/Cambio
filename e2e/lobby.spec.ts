import { expect, test } from "@playwright/test";
import { Player, currentPlayer, seatTable, startRound } from "./fixtures.js";

test.describe("the lobby", () => {
  test("creates a table and shows a shareable code", async ({ browser }) => {
    const host = await Player.open(browser, "Ana");
    const code = await host.createTable();

    expect(code).toMatch(/^[A-Z2-9]{4}$/);
    await expect(host.page.getByTestId("lobby-player-Ana")).toBeVisible();
    await expect(host.page.getByTestId("start-button")).toBeVisible();
    await host.close();
  });

  test("will not start a table of one", async ({ browser }) => {
    const host = await Player.open(browser, "Ana");
    await host.createTable();

    await expect(host.page.getByTestId("start-button")).toBeDisabled();
    await expect(host.page.getByTestId("start-button")).toContainText("Waiting for");
    await host.close();
  });

  test("lets a second player join by code and shows both to each other", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    const [ana, bo] = players;

    await expect(ana!.page.getByTestId("lobby-player-Bo")).toBeVisible();
    await expect(bo!.page.getByTestId("lobby-player-Ana")).toBeVisible();
    // Only the creator is host, and only the host sees the start control.
    await expect(bo!.page.getByTestId("waiting-for-host")).toBeVisible();
    await expect(bo!.page.getByTestId("start-button")).toHaveCount(0);

    for (const player of players) await player.close();
  });

  test("rejects a code that belongs to no table", async ({ browser }) => {
    const player = await Player.open(browser, "Ana");
    await player.page.getByTestId("code-input").fill("ZZZZ");
    await player.page.getByTestId("join-button").click();

    await expect(player.page.getByTestId("toast")).toContainText(/no room/i);
    await player.close();
  });

  test("only the host sees the remove buttons", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    const [ana, bo] = players;

    await expect(ana!.page.getByTestId("kick-Bo")).toBeVisible();
    await expect(bo!.page.getByTestId("kick-Ana")).toHaveCount(0);

    for (const player of players) await player.close();
  });

  test("kicking removes the player and tells them so", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo", "Cy"]);
    const [ana, bo, cy] = players;

    await ana!.page.getByTestId("kick-Bo").click();

    // The kicked tab is ejected back to the start, with an explanation.
    await expect(bo!.page.getByTestId("kicked-banner")).toBeVisible();
    await expect(bo!.page.getByTestId("kicked-banner")).toContainText(/host/i);
    await expect(bo!.page.getByTestId("name-input")).toBeVisible();

    // Everyone still at the table sees them gone.
    await expect(ana!.page.getByTestId("lobby-player-Bo")).toHaveCount(0);
    await expect(cy!.page.getByTestId("lobby-player-Bo")).toHaveCount(0);
    await expect(cy!.page.getByTestId("lobby-player-Cy")).toBeVisible();

    for (const player of players) await player.close();
  });

  test("a kicked player cannot get back in by reloading", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    const [ana, bo] = players;

    await ana!.page.getByTestId("kick-Bo").click();
    await expect(bo!.page.getByTestId("kicked-banner")).toBeVisible();

    await bo!.page.reload();
    // Their token was revoked with the seat, so a reload lands on the start screen.
    await expect(bo!.page.getByTestId("name-input")).toBeVisible();
    await expect(bo!.page.getByTestId("room-code")).toHaveCount(0);

    for (const player of players) await player.close();
  });

  test("promotes a new host when the host leaves", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    const [ana, bo] = players;

    // Bo is a player, so Bo has the table's rules in words rather than in
    // controls.
    await expect(bo!.page.getByTestId("game-rules")).toBeVisible();

    await ana!.page.getByTestId("leave-button").click();

    // Bo inherits the table, including the ability to start it - and the
    // rules they were reading turn back into the controls that set them.
    await expect(bo!.page.getByTestId("lobby-player-Ana")).toHaveCount(0);
    await expect(bo!.page.getByTestId("start-button")).toBeVisible();
    await expect(bo!.page.getByTestId("game-rules")).toHaveCount(0);
    await expect(bo!.page.getByTestId("decks-2")).toBeEnabled();

    for (const player of players) await player.close();
  });

  test("lets the host pick the number of decks, and shows it to everyone", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    const [ana, bo] = players;

    // One deck to begin with. Ana chooses it on the control; Bo, who does not
    // get to choose it, reads the same answer off the table's rules.
    await expect(ana!.page.getByTestId("decks-1")).toHaveAttribute("aria-pressed", "true");
    await expect(ana!.page.getByTestId("decks-hint")).toContainText("54 cards");
    await expect(bo!.page.getByTestId("rule-decks")).toHaveText("1 (54 cards)");

    await ana!.page.getByTestId("decks-3").click();

    await expect(ana!.page.getByTestId("decks-3")).toHaveAttribute("aria-pressed", "true");
    await expect(ana!.page.getByTestId("decks-1")).toHaveAttribute("aria-pressed", "false");
    await expect(ana!.page.getByTestId("decks-hint")).toContainText("162 cards");
    await expect(bo!.page.getByTestId("rule-decks")).toHaveText("3 (162 cards)");

    // The choice is the host's alone, so the control is not on Bo's screen at
    // all - a player's lobby holds only what a player gets to press.
    await expect(bo!.page.getByTestId("decks-2")).toHaveCount(0);
    await expect(ana!.page.getByTestId("decks-2")).toBeEnabled();

    for (const player of players) await player.close();
  });

  test("lets the host pick the card back, and deals it to every screen", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    const [ana, bo] = players;

    await expect(ana!.page.getByTestId("back-navy-geometric")).toHaveAttribute("aria-pressed", "true");
    // The choice is the host's alone, so the picker is on no other screen.
    await expect(bo!.page.getByTestId("back-red-grid")).toHaveCount(0);
    await expect(ana!.page.getByTestId("back-red-grid")).toBeEnabled();

    await ana!.page.getByTestId("back-red-grid").click();

    await expect(ana!.page.getByTestId("back-red-grid")).toHaveAttribute("aria-pressed", "true");
    await expect(ana!.page.getByTestId("back-navy-geometric")).toHaveAttribute("aria-pressed", "false");

    // ...and it is the back the cards actually wear once they are dealt.
    await ana!.page.getByTestId("start-button").click();
    for (const player of players) {
      await expect(player.page.getByTestId("ready-button")).toBeVisible();
      const back = await player.slot(0).evaluate((card) => {
        const art = card.querySelector(".card__art");
        return art === null ? "" : getComputedStyle(art).backgroundImage;
      });
      expect(back).toContain("/backs/red-grid.svg");
    }

    for (const player of players) await player.close();
  });

  test("lets players join each other's teams, and shows the whole table who is on what", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo", "Cy"]);
    const [ana, bo, cy] = players;

    // Everyone starts solo, and it is nobody's choice but their own.
    for (const player of players) {
      await expect(player.page.getByTestId("team-solo")).toHaveAttribute("aria-pressed", "true");
      await expect(player.page.getByTestId("team-A")).toBeEnabled();
    }

    await bo!.page.getByTestId("team-A").click();
    // Cy reads Bo's letter off their row and joins it.
    await expect(cy!.page.getByTestId("team-of-Bo")).toHaveText("A");
    await cy!.page.getByTestId("team-A").click();

    for (const player of players) {
      await expect(player.page.getByTestId("team-of-Bo")).toHaveText("A");
      await expect(player.page.getByTestId("team-of-Cy")).toHaveText("A");
      await expect(player.page.getByTestId("team-of-Ana")).toHaveCount(0);
      await expect(player.page.getByTestId("team-hint")).toContainText("combined at the end");
    }

    // Ana is still solo, and her own picker says so.
    await expect(ana!.page.getByTestId("team-solo")).toHaveAttribute("aria-pressed", "true");
    await expect(bo!.page.getByTestId("team-solo")).toHaveAttribute("aria-pressed", "false");

    // ...and the sides are still there once the cards are out.
    await ana!.page.getByTestId("start-button").click();
    for (const player of players) {
      await expect(player.page.getByTestId("ready-button")).toBeVisible();
      await expect(player.page.getByTestId("seat-team-Bo")).toHaveText("A");
    }

    for (const player of players) await player.close();
  });

  test("lets each player deal themselves extra cards, and shows the table who did", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    const [ana, bo] = players;

    // Everyone starts on four, and nothing is spent until the deal.
    for (const player of players) {
      await expect(player.page.getByTestId("extra-count")).toHaveText("4 cards");
      await expect(player.page.getByTestId("extra-fewer")).toBeDisabled();
      await expect(player.page.getByTestId("extra-more")).toBeEnabled();
    }

    await bo!.page.getByTestId("extra-more").click();
    await bo!.page.getByTestId("extra-more").click();
    await expect(bo!.page.getByTestId("extra-count")).toHaveText("6 cards");

    // Ana can read Bo's handicap off their row without asking.
    for (const player of players) {
      await expect(player.page.getByTestId("extra-of-Bo")).toHaveText("+2");
      await expect(player.page.getByTestId("extra-of-Ana")).toHaveCount(0);
    }
    // It is a handicap, and the line behind the name says what it does.
    await expect(bo!.page.getByTestId("extra-hint")).toContainText("Adds more cards");

    // Given back, and the row stops saying so.
    await bo!.page.getByTestId("extra-fewer").click();
    await expect(ana!.page.getByTestId("extra-of-Bo")).toHaveText("+1");

    // And the deal is the hand that was asked for.
    await ana!.page.getByTestId("start-button").click();
    for (const player of players) {
      await expect(player.page.getByTestId("ready-button")).toBeVisible();
      await expect(player.page.locator('[data-testid^="slot-Bo-"]')).toHaveCount(5);
      await expect(player.page.locator('[data-testid^="slot-Ana-"]')).toHaveCount(4);
    }

    for (const player of players) await player.close();
  });

  test("lets each player choose how much of their hand they study", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    const [ana, bo] = players;

    // Two of four is the game as it is played, so nobody is marked for it.
    for (const player of players) {
      await expect(player.page.getByTestId("peeks-count")).toHaveText("2 cards");
      await expect(player.page.getByTestId("peeks-of-Ana")).toHaveCount(0);
    }

    // The ceiling is the hand you will be dealt, extras included.
    await bo!.page.getByTestId("peeks-more").click();
    await bo!.page.getByTestId("peeks-more").click();
    await expect(bo!.page.getByTestId("peeks-count")).toHaveText("4 cards");
    await expect(bo!.page.getByTestId("peeks-more")).toBeDisabled();

    // A fifth card in the hand is a fifth card that can be peeked at, so the
    // stepper that had run out has somewhere to go again.
    await bo!.page.getByTestId("extra-more").click();
    await expect(bo!.page.getByTestId("extra-count")).toHaveText("5 cards");
    await expect(bo!.page.getByTestId("peeks-more")).toBeEnabled();

    // And Ana can read what Bo picked off their row.
    await expect(ana!.page.getByTestId("peeks-of-Bo")).toHaveText("peeks 4");

    // Nothing at all is a legal answer, and it needs no study to be ready.
    await ana!.page.getByTestId("peeks-fewer").click();
    await ana!.page.getByTestId("peeks-fewer").click();
    await expect(ana!.page.getByTestId("peeks-count")).toHaveText("0 cards");
    await expect(ana!.page.getByTestId("peeks-fewer")).toBeDisabled();

    await ana!.page.getByTestId("start-button").click();
    await expect(ana!.page.getByTestId("ready-button")).toBeEnabled();
    await expect(bo!.page.getByTestId("ready-button")).toBeDisabled();

    for (const player of players) await player.close();
  });

  test("lets the host take the table's character off, for everyone", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    const [ana, bo] = players;

    // On is the table as it deals: portraits on the jacks, the jokers and the
    // red kings. It is the host's switch, so it is on the host's screen, and
    // Bo reads the word it is set to off the table's rules.
    await expect(ana!.page.getByTestId("fun-on")).toHaveAttribute("aria-pressed", "true");
    await expect(bo!.page.getByTestId("fun-off")).toHaveCount(0);
    await expect(bo!.page.getByTestId("rule-fun")).toHaveText("On");

    await ana!.page.getByTestId("fun-off").click();

    await expect(ana!.page.getByTestId("fun-off")).toHaveAttribute("aria-pressed", "true");
    await expect(ana!.page.getByTestId("fun-on")).toHaveAttribute("aria-pressed", "false");
    await expect(bo!.page.getByTestId("rule-fun")).toHaveText("Off");

    for (const player of players) await player.close();
  });

  test("gives a player the table's rules to read, and only the buttons they press", async ({
    browser,
  }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    const [ana, bo] = players;

    // The host sets the table, so the host gets the controls and no summary.
    await expect(ana!.page.getByTestId("game-rules")).toHaveCount(0);
    await expect(ana!.page.getByTestId("powers-optional")).toBeEnabled();

    // Bo gets the rules in words - including the two nothing else covers.
    await expect(bo!.page.getByTestId("rule-powers")).toHaveText("Required");
    await expect(bo!.page.getByTestId("rule-slaps")).toHaveText("Single");
    await expect(bo!.page.getByTestId("powers-optional")).toHaveCount(0);
    await expect(bo!.page.getByTestId("slaps-chain")).toHaveCount(0);

    // ...and keeps every control that is actually theirs to move.
    await expect(bo!.page.getByTestId("team-A")).toBeEnabled();
    await expect(bo!.page.getByTestId("extra-more")).toBeEnabled();
    await expect(bo!.page.getByTestId("peeks-more")).toBeEnabled();

    // What the host changes, Bo reads off the same four lines.
    await ana!.page.getByTestId("powers-optional").click();
    await ana!.page.getByTestId("slaps-chain").click();
    await expect(bo!.page.getByTestId("rule-powers")).toHaveText("Optional");
    await expect(bo!.page.getByTestId("rule-slaps")).toHaveText("Chained");

    for (const player of players) await player.close();
  });

  /*
   * The lobby is grouped rather than a flat run of settings: your own seat,
   * the rules of the table, and the look of it. A player gets the first group
   * and reads the rules off the second; the host gets all three.
   */
  test("groups the settings, and gives a player only the groups they can set", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    const [ana, bo] = players;

    for (const title of ["Your settings", "Game rules", "Appearance"]) {
      await expect(ana!.page.getByRole("region", { name: title })).toBeVisible();
    }

    // Bo sets their own settings and reads the rules. The look of the table
    // is not a group on their screen at all - there is nothing in it for them
    // to press.
    await expect(bo!.page.getByRole("region", { name: "Your settings" })).toBeVisible();
    await expect(bo!.page.getByRole("region", { name: "Game rules" })).toBeVisible();
    await expect(bo!.page.getByRole("region", { name: "Appearance" })).toHaveCount(0);

    for (const player of players) await player.close();
  });

  /*
   * Three groups and eight card backs is more screen than the list of players
   * they sit under, and most of it is settled after the first round - so a
   * group folds away. Open to begin with, because a setting nobody can see is
   * a setting nobody changes.
   */
  test("folds a group away, for the host and for a player alike", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    const [ana, bo] = players;

    for (const player of [ana, bo]) {
      const toggle = player!.page.getByTestId("group-yours-toggle");
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      await expect(player!.page.getByTestId("team-solo")).toBeVisible();

      await toggle.click();

      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      await expect(player!.page.getByTestId("team-solo")).toBeHidden();
      // Only that group: the one below it is still open.
      await expect(player!.page.getByTestId("group-rules-toggle")).toHaveAttribute(
        "aria-expanded",
        "true",
      );

      await toggle.click();
      await expect(player!.page.getByTestId("team-solo")).toBeVisible();
    }

    // And the host's own two fold as well.
    await ana!.page.getByTestId("group-appearance-toggle").click();
    await expect(ana!.page.getByTestId("back-red-grid")).toBeHidden();

    for (const player of players) await player.close();
  });

  /* A folded group that has been changed still says so, and still resets. */
  test("keeps a changed group's reset on the title while it is folded", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    const [ana] = players;

    await ana!.page.getByTestId("decks-3").click();
    await expect(ana!.page.getByTestId("reset-rules")).toBeVisible();

    await ana!.page.getByTestId("group-rules-toggle").click();
    await expect(ana!.page.getByTestId("decks-3")).toBeHidden();
    await expect(ana!.page.getByTestId("reset-rules")).toBeVisible();

    await ana!.page.getByTestId("reset-rules").click();
    await expect(ana!.page.getByTestId("reset-rules")).toHaveCount(0);

    for (const player of players) await player.close();
  });

  test("puts a player's own settings back to their defaults", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    const [ana, bo] = players;

    // Nothing to put back yet, so there is no button to put it back with.
    await expect(bo!.page.getByTestId("reset-seat")).toHaveCount(0);

    await bo!.page.getByTestId("team-A").click();
    await bo!.page.getByTestId("extra-more").click();
    await bo!.page.getByTestId("peeks-fewer").click();
    await expect(bo!.page.getByTestId("extra-count")).toHaveText("5 cards");
    await expect(bo!.page.getByTestId("reset-seat")).toBeVisible();

    await bo!.page.getByTestId("reset-seat").click();

    await expect(bo!.page.getByTestId("extra-count")).toHaveText("4 cards");
    await expect(bo!.page.getByTestId("peeks-count")).toHaveText("2 cards");
    await expect(bo!.page.getByTestId("team-solo")).toHaveAttribute("aria-pressed", "true");
    // ...and with nothing left to put back, the button goes with it.
    await expect(bo!.page.getByTestId("reset-seat")).toHaveCount(0);

    // Ana's row is where Bo's handicap was being read, so it clears there too
    // - and Ana's own settings are untouched, because they are one player's.
    await expect(ana!.page.getByTestId("extra-of-Bo")).toHaveCount(0);
    await expect(ana!.page.getByTestId("team-of-Bo")).toHaveCount(0);

    for (const player of players) await player.close();
  });

  test("puts the table's rules back in one press, and shows the table", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    const [ana, bo] = players;

    await expect(ana!.page.getByTestId("reset-rules")).toHaveCount(0);

    await ana!.page.getByTestId("decks-3").click();
    await ana!.page.getByTestId("powers-optional").click();
    await ana!.page.getByTestId("slaps-chain").click();
    await expect(bo!.page.getByTestId("rule-slaps")).toHaveText("Chained");

    await ana!.page.getByTestId("reset-rules").click();

    await expect(ana!.page.getByTestId("decks-1")).toHaveAttribute("aria-pressed", "true");
    await expect(ana!.page.getByTestId("powers-required")).toHaveAttribute("aria-pressed", "true");
    await expect(ana!.page.getByTestId("slaps-sealed")).toHaveAttribute("aria-pressed", "true");
    await expect(ana!.page.getByTestId("reset-rules")).toHaveCount(0);

    // Bo reads all three back off the same lines they read them off before.
    await expect(bo!.page.getByTestId("rule-decks")).toHaveText("1 (54 cards)");
    await expect(bo!.page.getByTestId("rule-powers")).toHaveText("Required");
    await expect(bo!.page.getByTestId("rule-slaps")).toHaveText("Single");

    for (const player of players) await player.close();
  });

  /*
   * The look of the table is its own group, so its reset is its own too: the
   * cards and the character go back, and what the table plays by does not
   * move.
   */
  test("puts the look of the table back without touching the rules", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    const [ana, bo] = players;

    await expect(ana!.page.getByTestId("reset-appearance")).toHaveCount(0);

    await ana!.page.getByTestId("decks-3").click();
    await ana!.page.getByTestId("fun-off").click();
    await ana!.page.getByTestId("back-red-grid").click();
    await expect(bo!.page.getByTestId("rule-fun")).toHaveText("Off");

    await ana!.page.getByTestId("reset-appearance").click();

    await expect(ana!.page.getByTestId("fun-on")).toHaveAttribute("aria-pressed", "true");
    await expect(ana!.page.getByTestId("back-navy-geometric")).toHaveAttribute("aria-pressed", "true");
    await expect(ana!.page.getByTestId("reset-appearance")).toHaveCount(0);
    // The rules were a different group, so they stayed where they were put -
    // and their own reset is still standing, because they are still changed.
    await expect(ana!.page.getByTestId("decks-3")).toHaveAttribute("aria-pressed", "true");
    await expect(ana!.page.getByTestId("reset-rules")).toBeVisible();

    for (const player of players) await player.close();
  });

  /*
   * One pack is the game up to four players. A fifth seat takes too much of it
   * at the deal, so the table starts on two - without the host having to know
   * that, which is what a default is for.
   */
  test("starts a table of five on two decks", async ({ browser }) => {
    const { players, code } = await seatTable(browser, ["Ana", "Bo", "Cy", "Di"]);
    const [ana] = players;

    await expect(ana!.page.getByTestId("decks-1")).toHaveAttribute("aria-pressed", "true");

    const fifth = await Player.open(browser, "Ed");
    await fifth.joinTable(code);

    await expect(ana!.page.getByTestId("decks-2")).toHaveAttribute("aria-pressed", "true");
    await expect(ana!.page.getByTestId("decks-hint")).toContainText("108 cards");
    // Which is the default for a table this size, so there is nothing to reset.
    await expect(ana!.page.getByTestId("reset-rules")).toHaveCount(0);

    await fifth.close();
    for (const player of players) await player.close();
  });

  /* And a count the host picked is theirs, whoever sits down afterwards. */
  test("leaves the host's own deck count alone as the table fills", async ({ browser }) => {
    const { players, code } = await seatTable(browser, ["Ana", "Bo", "Cy", "Di"]);
    const [ana] = players;

    await ana!.page.getByTestId("decks-4").click();
    await expect(ana!.page.getByTestId("decks-4")).toHaveAttribute("aria-pressed", "true");

    const fifth = await Player.open(browser, "Ed");
    await fifth.joinTable(code);

    await expect(ana!.page.getByTestId("lobby-player-Ed")).toBeVisible();
    await expect(ana!.page.getByTestId("decks-4")).toHaveAttribute("aria-pressed", "true");

    await fifth.close();
    for (const player of players) await player.close();
  });

  /*
   * Every setting whose name does not already say what it does keeps the
   * sentence behind the name, fun mode included - what it changes is a look,
   * which is the hardest kind of setting to name.
   */
  test("says what fun mode does when you point at it", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    const [ana] = players;

    const say = ana!.page.getByTestId("fun-hint");
    await expect(say).toHaveText("Adds visual chaos");

    // The capsule stands out of the flow and is faded rather than removed, so
    // what "shown" means here is opacity - it is painted either way.
    const opacity = () => say.evaluate((el) => getComputedStyle(el).opacity);
    expect(await opacity()).toBe("0");

    await ana!.page.getByRole("button", { name: /^Fun mode/ }).hover();
    await expect.poll(opacity).toBe("1");

    for (const player of players) await player.close();
  });

  test("lets a player rename themselves by clicking their own name", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    const [ana, bo] = players;

    // The name that opens is your own, and only your own.
    await expect(bo!.page.getByTestId("rename-open")).toHaveCount(1);
    await expect(bo!.page.getByTestId("rename-open")).toContainText("Bo");

    await bo!.page.getByTestId("rename-open").click();
    await bo!.page.getByTestId("rename-input").fill("Bobby");
    await bo!.page.getByTestId("rename-input").press("Enter");

    // The whole table reads the new name, not just the player who typed it.
    for (const player of players) {
      await expect(player.page.getByTestId("lobby-player-Bobby")).toBeVisible();
      await expect(player.page.getByTestId("lobby-player-Bo")).toHaveCount(0);
    }

    // Escape gives the name back rather than taking what was typed.
    await bo!.page.getByTestId("rename-open").click();
    await bo!.page.getByTestId("rename-input").fill("Nope");
    await bo!.page.getByTestId("rename-input").press("Escape");
    await expect(bo!.page.getByTestId("rename-input")).toHaveCount(0);
    await expect(bo!.page.getByTestId("lobby-player-Bobby")).toBeVisible();

    // A name somebody else is answering to is refused, and said so.
    await bo!.page.getByTestId("rename-open").click();
    await bo!.page.getByTestId("rename-input").fill("Ana");
    await bo!.page.getByTestId("rename-input").press("Enter");
    await expect(bo!.page.getByTestId("toast")).toContainText(/already called/i);
    await expect(bo!.page.getByTestId("lobby-player-Bobby")).toBeVisible();
    await expect(ana!.page.getByTestId("lobby-player-Ana")).toBeVisible();

    for (const player of players) await player.close();
  });

  test("prints the build in the corner of every screen", async ({ browser }) => {
    const host = await Player.open(browser, "Ana");
    await expect(host.page.getByTestId("app-version")).toHaveText("v1.0.3");

    await host.createTable();
    await expect(host.page.getByTestId("app-version")).toHaveText("v1.0.3");
    await host.close();
  });

  test("starts the round for everyone at once", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    await players[0]!.page.getByTestId("start-button").click();

    for (const player of players) {
      await expect(player.page.getByTestId("prompt")).toContainText(/study your 2 bottom cards/i);
      await expect(player.page.getByTestId("deck")).toBeVisible();
      // Four cards each, all face down.
      for (let slot = 0; slot < 4; slot++) {
        await expect(player.slot(slot)).toBeVisible();
      }
    }
    for (const player of players) await player.close();
  });

  test("lets each player study the bottom two cards and no more", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    const [ana] = players;
    await ana!.page.getByTestId("start-button").click();
    await expect(ana!.page.getByTestId("ready-button")).toBeVisible();

    /*
     * A hand is dealt in columns of two, so the bottom row is the odd slots:
     * 1 and 3, which are the cards labelled 2 and 4 and the two nearest the
     * player. The top row is not offered at all.
     */
    await expect(ana!.slot(0)).not.toHaveClass(/card--targetable/);
    await expect(ana!.slot(2)).not.toHaveClass(/card--targetable/);
    await expect(ana!.slot(1)).toHaveClass(/card--targetable/);
    await expect(ana!.slot(3)).toHaveClass(/card--targetable/);

    await ana!.slot(1).click();
    await ana!.slot(3).click();

    // Both are spent, so neither is offered any more.
    await expect(ana!.slot(1)).not.toHaveClass(/card--targetable/);
    await expect(ana!.slot(3)).not.toHaveClass(/card--targetable/);

    for (const player of players) await player.close();
  });

  /*
   * The two cards you start the round knowing are the hand you play from, so
   * declaring yourself ready without having looked is not allowed - and the
   * button says so rather than silently refusing.
   */
  test("will not let a player ready up before they have looked", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    const [ana] = players;
    await ana!.page.getByTestId("start-button").click();

    await expect(ana!.page.getByTestId("ready-button")).toBeDisabled();
    await expect(ana!.page.getByTestId("ready-button")).toContainText(/study your/i);

    await ana!.slot(1).click();
    await expect(ana!.page.getByTestId("ready-button")).toBeDisabled();

    await ana!.slot(3).click();
    await expect(ana!.page.getByTestId("ready-button")).toBeEnabled();

    for (const player of players) await player.close();
  });

  test("waits for every player to be ready before play begins", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    const [ana, bo] = players;
    await ana!.page.getByTestId("start-button").click();

    await expect(ana!.page.getByTestId("ready-button")).toBeVisible();
    await ana!.slot(1).click();
    await ana!.slot(3).click();
    await ana!.page.getByTestId("ready-button").click();
    await expect(ana!.page.getByTestId("prompt")).toContainText(/waiting for other players/i);

    await expect(bo!.page.getByTestId("ready-button")).toBeVisible();
    await bo!.slot(1).click();
    await bo!.slot(3).click();
    await bo!.page.getByTestId("ready-button").click();

    /*
     * Play begins - with whichever seat the deal drew to open, which is not
     * the host every time. What this test is about is that it begins at all,
     * and only once the last player is ready.
     */
    const opener = await currentPlayer(players);
    const waiting = players.find((p) => p !== opener)!;
    await expect(opener.page.getByTestId("table")).toHaveAttribute("data-my-turn", "");
    await expect(waiting.page.getByTestId("prompt")).toContainText(
      new RegExp(`${opener.name}'s turn`, "i"),
    );

    for (const player of players) await player.close();
  });
});

test.describe("refreshing the page", () => {
  test("keeps the player in the lobby", async ({ browser }) => {
    const { players, code } = await seatTable(browser, ["Ana", "Bo"]);
    const [, bo] = players;

    await bo!.page.reload();

    await expect(bo!.page.getByTestId("room-code")).toContainText(code);
    await expect(bo!.page.getByTestId("lobby-player-Ana")).toBeVisible();
    await expect(bo!.page.getByTestId("lobby-player-Bo")).toBeVisible();

    for (const player of players) await player.close();
  });

  test("keeps the player at the table mid-game", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    const [ana, bo] = players;
    await startRound(players);

    const before = await bo!.page.getByTestId("deck-count").innerText();
    // Who opens is drawn at the deal rather than being the host every time,
    // so the turn this refresh has to survive is whoever actually has it.
    const actor = await currentPlayer(players);

    await bo!.page.reload();

    // Back in the same seat, looking at the same board.
    await expect(bo!.page.getByTestId("deck")).toBeVisible();
    await expect(bo!.page.getByTestId("deck-count")).toHaveText(before);
    await expect(bo!.page.getByTestId("seat-Bo")).toBeVisible();
    if (actor === bo) {
      // Your own turn starting says nothing in the prompt - the piles light
      // up instead - so the table carries it as an attribute.
      await expect(bo!.page.getByTestId("table")).toHaveAttribute("data-my-turn", "");
    } else {
      await expect(bo!.page.getByTestId("prompt")).toContainText(new RegExp(`${actor.name}'s turn`, "i"));
    }

    // And still cannot see anyone's cards.
    await expect(bo!.page.locator(".card--up")).toHaveCount(1); // the discard top only

    for (const player of players) await player.close();
  });

  test("shows a player as away while they are gone", async ({ browser }) => {
    const { players } = await seatTable(browser, ["Ana", "Bo"]);
    const [ana, bo] = players;
    await startRound(players);

    await bo!.page.close();

    await expect(ana!.page.getByTestId("away-Bo")).toBeVisible();

    for (const player of players) await player.close();
  });
});
