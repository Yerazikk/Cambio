import { expect, test } from "@playwright/test";

test.describe("the legal pages", () => {
  test("says what playing agrees to before either button", async ({ page }) => {
    await page.goto("/");
    const notice = page.getByTestId("legal-notice");
    await expect(notice).toContainText("agree to the Terms of use");
    await expect(notice.getByRole("link", { name: "Terms of use" })).toHaveAttribute("href", "/terms");
    await expect(notice.getByRole("link", { name: "Privacy policy" })).toHaveAttribute("href", "/privacy");

    const top = async (id: string): Promise<number> => (await page.getByTestId(id).boundingBox())!.y;
    expect(await top("legal-notice")).toBeLessThan(await top("create-button"));
    expect(await top("legal-notice")).toBeLessThan(await top("join-button"));
  });

  for (const [path, heading] of [
    ["/terms", "Terms of use"],
    ["/privacy", "Privacy"],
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
