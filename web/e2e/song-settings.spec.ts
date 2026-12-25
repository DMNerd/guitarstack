import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { login, waitForDemoTab } from "./helpers.ts";

test.describe("a song on two devices", () => {
    let id = "", other: Page;
    const long = Array.from({ length: 40 }, () => "[C]Down by the [G]water").join("\n");
    const address = () => `/songs/${encodeURIComponent(id)}`;
    const key = (page: Page) => page.getByRole("combobox", { name: "Key" });
    /** The answer to the next choice, so that the other device doesn't look too early. */
    const sent = (page: Page) => page.waitForResponse((r) => r.url().endsWith("/settings") && r.request().method() === "POST" && r.ok());

    test.beforeEach(async ({ page, browser, request }) => {
        await waitForDemoTab(request);
        await login(page);
        const res = await page.request.post("/api/songs", { data: { content: `{title: Shared}\n{artist: Nobody}\n\n${long}` } });
        id = (await res.json()).id;
        other = await (await browser.newContext()).newPage();
        await login(other);
    });
    test.afterEach(async ({ page }) => {
        await other.context().close();
        await page.request.delete(`/api/song/${encodeURIComponent(id)}`);
    });

    test("the key, the speed and a chord shape follow", async ({ page }) => {
        await page.goto(address());
        await expect(key(page)).toHaveValue("0");
        await other.goto(address());
        await expect(key(other)).toHaveValue("0");

        const list = page.locator(".chord-list");
        await page.getByText("Chords in this song").click();
        let done = sent(page);
        await list.getByText(/^1 of \d+ ›$/).first().click();
        await done;
        done = sent(page);
        await page.getByRole("button", { name: "Key up" }).click();
        await done;
        await page.getByRole("button", { name: "Start scrolling" }).click();
        done = sent(page);
        await page.getByRole("button", { name: "Faster" }).click();
        await done;

        // The page that was open in the background catches up when it is looked at again
        await other.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
        await expect(key(other)).toHaveValue("1");
        await other.getByRole("button", { name: "Back to C" }).click();
        await other.getByText("Chords in this song").click();
        await expect(other.locator(".chord-list").getByText(/^2 of \d+ ›$/)).toHaveCount(1);
        await other.getByRole("button", { name: "Start scrolling" }).click();
        await expect(other.locator("output").filter({ hasText: /^5$/ })).toBeVisible();

        // Going back to the song's own key counts as a choice too
        await page.reload();
        await expect(key(page)).toHaveValue("0");
    });

    test("choices made without internet are sent later, and newer ones win", async ({ page }) => {
        test.info().annotations.push({ type: "expect-errors" });
        await page.goto(address());
        await expect(key(page)).toHaveValue("0");
        await other.goto(address());
        // Without a service worker the charts can't load any more after this
        await other.getByText("Chords in this song").click();
        await expect(other.locator(".chord-list svg")).toHaveCount(2);
        await other.context().setOffline(true);
        await key(other).selectOption("3");
        await expect(other.locator("header").getByRole("status")).toHaveText("Offline");
        await other.locator(".chord-list").getByText(/^1 of \d+ ›$/).first().click();

        // Later than the other device, which only comes back after this
        let done = sent(page);
        await key(page).selectOption("5");
        await done;
        done = sent(other);
        await other.context().setOffline(false);
        await done;
        await expect(key(other)).toHaveValue("5");
        await page.reload();
        await expect(key(page)).toHaveValue("5");
        await page.getByText("Chords in this song").click();
        await expect(page.locator(".chord-list").getByText(/^2 of \d+ ›$/)).toHaveCount(0);
        await key(page).selectOption("3");
        await expect(page.locator(".chord-list").getByText(/^2 of \d+ ›$/)).toHaveCount(1);
    });

    test("what an older version kept on a device moves over", async ({ page }) => {
        await page.evaluate((song) => {
            localStorage.setItem(`song-key:${song}`, "4");
            localStorage.setItem(`song-speed:${song}`, "9");
        }, id);
        const done = sent(page);
        await page.goto("/songs");
        await done;
        await other.goto(address());
        await expect(key(other)).toHaveValue("4");
        await page.goto(address());
        await expect(key(page)).toHaveValue("4");
        expect(await page.evaluate((song) => localStorage.getItem(`song-key:${song}`), id)).toBeNull();
    });
});
