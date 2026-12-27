import { expect, test } from "@playwright/test";

test.describe("the legal pages", () => {
  test("says what playing agrees to on the same screen as the buttons", async ({ page }) => {
    await page.goto("/");
    const notice = page.getByTestId("legal-notice");
    await expect(notice).toBeInViewport({ ratio: 1 });
    await expect(notice).toContainText("By playing, you agree to our Terms");
    await expect(notice.getByRole("link", { name: "Terms" })).toHaveAttribute("href", "/terms");
    await expect(notice.getByRole("link", { name: "Privacy Policy" })).toHaveAttribute("href", "/privacy");
  });

  for (const [path, heading] of [
    ["/terms", "Terms of Use"],
    ["/privacy", "Privacy Policy"],
  ] as const) {
    test(`serves ${path} without JavaScript`, async ({ browser, baseURL }) => {
      const context = await browser.newContext({ javaScriptEnabled: false, baseURL: baseURL! });
      const page = await context.newPage();
      expect((await page.goto(path))!.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading);
      await expect(page.locator("#contact")).toBeVisible();
      await page.goto(`${path}.html`);
      expect(new URL(page.url()).pathname).toBe(path);
      await context.close();
    });
  }
});
