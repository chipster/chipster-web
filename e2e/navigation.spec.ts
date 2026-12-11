import { randomUUID } from "node:crypto";

import { expect, test } from "./fixtures";
import { ADMIN_STATE } from "./login";
import { createSession, getApi, getSession } from "./session-api";

/*
 * The Sessions entry of the navigation bar: the link to the session list and,
 * when logged in, the dropdown of the user's own sessions next to it.
 */

test.describe("logged out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("the Sessions link has no dropdown", async ({ page }) => {
    await page.goto("/home");

    await expect(page.locator("#navbar").getByRole("link", { name: "Sessions" })).toBeVisible();
    await expect(page.locator("#navbar").getByRole("button", { name: "Your sessions" })).toHaveCount(0);
  });
});

test.describe("sessions dropdown", () => {
  test("lists own sessions, most recently opened first, and opens them", async ({
    page,
    pageErrors,
    api,
    playwright,
    baseURL,
  }) => {
    // unique, so that the other tests' sessions of the same user don't matter
    const id = randomUUID();
    const first = `e2e nav first ${id}`;
    const second = `e2e nav second ${id}`;
    const shared = `e2e nav shared ${id}`;

    // a new connection for every request, see the api fixture
    const request = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { Connection: "close" } });
    const sharer = await getApi(request, ADMIN_STATE);
    const firstId = await createSession(api, first);
    const secondId = await createSession(api, second);
    const sharedId = await createSession(sharer, shared);
    try {
      const share = await sharer.post("session-db", `/sessions/${sharedId}/rules`, {
        username: api.userId,
        readWrite: false,
      });
      expect(share.ok(), `share: ${share.status()}`).toBe(true);

      // getting a session updates its access time
      await getSession(api, firstId);

      await page.goto("/home");
      const navbar = page.locator("#navbar");
      const toggle = navbar.getByRole("button", { name: "Your sessions" });
      const items = navbar.locator(".sessions-menu a");
      // the menu items of this test, in the order of the menu
      const ownItems = async () => (await items.allTextContents()).map((t) => t.trim()).filter((t) => t.includes(id));

      await toggle.click();
      await expect.poll(ownItems).toEqual([first, second]);
      // shared to the user, but not their own
      await expect(items.filter({ hasText: shared })).toHaveCount(0);

      // loaded again when opened again, so the new order shows
      await page.keyboard.press("Escape");
      await getSession(api, secondId);
      await toggle.click();
      await expect.poll(ownItems).toEqual([second, first]);

      await items.filter({ hasText: first }).click();
      await expect(page).toHaveURL(new RegExp(`/analyze/${firstId}$`));
      await expect(page.locator(".sessions-menu")).toBeHidden();

      // the link itself still goes to the session list
      await navbar.getByRole("link", { name: "Sessions" }).click();
      await expect(page).toHaveURL(/\/sessions$/);
    } finally {
      // close the page first, the app would react to the deletions otherwise
      await pageErrors.settle();
      await page.close();
      for (const sessionId of [firstId, secondId]) {
        const deleted = await api.delete("session-db", `/sessions/${sessionId}`);
        expect(deleted.ok(), `delete session: ${deleted.status()}`).toBe(true);
      }
      // the sharer's read-write rule deletes the session from everyone
      const deleted = await sharer.delete("session-db", `/sessions/${sharedId}`);
      expect(deleted.ok(), `delete shared session: ${deleted.status()}`).toBe(true);
      await request.dispose();
    }
  });
});
