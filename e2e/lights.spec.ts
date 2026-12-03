import { expect, test } from "@playwright/test";

/**
 * The lights.
 *
 * Three things are worth holding still here, and none of them is a colour:
 * that the page follows the device until somebody says otherwise, that the pip
 * flips what is on the screen, and that the answer survives a reload - and
 * survives it without a frame of the wrong light on the way in, which is the
 * whole reason the deciding happens in a script in `index.html` rather than
 * in React.
 */
test.describe("the lights", () => {
  test("follow the device until a player answers", async ({ browser }) => {
    const context = await browser.newContext({ colorScheme: "dark" });
    const page = await context.newPage();
    await page.goto("/");

    await expect(page.locator("html")).toHaveAttribute("data-mode", "dark");
    await expect(page.getByTestId("lights-button")).toHaveAttribute("data-light", "dark");

    await context.close();
  });

  test("flip, and stay flipped over a reload", async ({ browser }) => {
    const context = await browser.newContext({ colorScheme: "light" });
    const page = await context.newPage();
    await page.goto("/");

    await expect(page.locator("html")).toHaveAttribute("data-mode", "light");
    await page.getByTestId("lights-button").click();
    await expect(page.locator("html")).toHaveAttribute("data-mode", "dark");

    // The answer outranks the device, and it is in place before React is.
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-mode", "dark");

    await page.getByTestId("lights-button").click();
    await expect(page.locator("html")).toHaveAttribute("data-mode", "light");

    await context.close();
  });

  test("leave the cards printed, whatever the page is painted", async ({ browser }) => {
    const context = await browser.newContext({ colorScheme: "dark" });
    const page = await context.newPage();
    await page.goto("/");

    // The fan on the Home screen is made of the game's own card. Paper is
    // paper after dark: the one surface that does not follow the theme.
    await page.getByTestId("fan-card-0").click();
    const face = page.getByTestId("fan-card-0").locator(".card__face--front");
    await expect(face).toHaveCSS("background-color", "rgb(255, 255, 255)");

    await context.close();
  });
});
