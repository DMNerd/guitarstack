import { expect, test } from "./fixtures.ts";
import type { Page } from "./fixtures.ts";
import { login, waitForDemoTab } from "./helpers.ts";

const TITLE = "Kept for later";
const songRow = (page: Page) => page.locator(".songs li").filter({ hasText: TITLE });

/** Waits until the app and the songs are on the device. */
async function kept(page: Page): Promise<void> {
    await page.evaluate(async () => {
        await navigator.serviceWorker.ready;
        while (!await caches.match("/offline-songs.json") || !await caches.match("/")) {
            await new Promise((r) => setTimeout(r, 100));
        }
    });
}

test.describe("without internet", () => {
    test.use({ serviceWorkers: "allow" });
    let id = "";

    test.beforeEach(async ({ page, request }) => {
        // Requests that fail are the point here
        test.info().annotations.push({ type: "expect-errors" });
        await waitForDemoTab(request);
        await login(page);
        const res = await page.request.post("/api/songs", { data: { content: `{title: ${TITLE}}\n{artist: Nobody}\n\n[Am]Down by the [G]water` } });
        id = (await res.json()).id;
        await page.goto("/songs");
        await expect(songRow(page)).toBeVisible();
        await kept(page);
        // No copy of this page may arrive after the reload below
        await page.waitForLoadState("networkidle");
        // The first page was opened before the service worker took over
        // Also waits for the copy that the reload makes, so that a test can change songs after it
        const copied = page.waitForResponse("**/api/library/copy*");
        await page.reload();
        await expect(songRow(page)).toBeVisible();
        await copied;
    });

    test.afterEach(async ({ page, context }) => {
        await context.setOffline(false);
        await page.request.delete(`/api/song/${encodeURIComponent(id)}`);
    });

    test("songs open, change key and scroll, and what needs internet is out of the way", async ({ page, context }) => {
        await context.setOffline(true);
        await page.goto("/");
        await expect(page.locator("header").getByRole("status")).toHaveText("Offline");
        await expect(page.getByRole("link", { name: "Write a song" })).toHaveCount(0);
        await expect(page.locator(".away").first()).toContainText("Tab, needs internet");
        await expect(page.getByRole("button", { name: `Favourite: ${TITLE}` })).toBeDisabled();

        await songRow(page).getByRole("link").click();
        await expect(page.getByRole("heading", { name: TITLE })).toBeVisible();
        await expect(page.getByText("water")).toBeVisible();
        await page.getByRole("button", { name: "Key up" }).click();
        await expect(page.getByRole("combobox", { name: "Key" })).toHaveValue("1");
        await page.locator(".sheet .chord").first().click();
        await expect(page.locator(".bubble svg")).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(page.getByText("Editing needs internet.")).toBeVisible();
        await expect(page.getByRole("button", { name: "Add a video" })).toHaveCount(0);

        // Straight to the address of a song, as after closing the app
        await page.reload();
        await expect(page.getByText("water")).toBeVisible();
        await page.goto("/find");
        await expect(page.getByText("Finding new songs needs internet.")).toBeVisible();
        await page.goto("/tab/1");
        await expect(page).toHaveURL("/songs");
    });

    test("a kept tab opens and plays, others stay away", async ({ page, context }) => {
        const keep = page.getByRole("button", { name: "Keep offline" });
        await page.goto("/tab/1");
        await expect(keep).toHaveAttribute("aria-pressed", "false");
        await keep.click();
        await expect(keep).toHaveAttribute("aria-pressed", "true", { timeout: 30_000 });
        // Its video can't play then, but it stays the choice
        await page.evaluate(() => localStorage.setItem("tab-1-audio", JSON.stringify("youtube-VuKSlOT__9s")));
        await page.waitForLoadState("networkidle");

        await context.setOffline(true);
        await page.goto("/songs");
        await page.locator('.songs a[href="/tab/1"]').click();
        await expect(page.locator(".at-surface svg, .at-surface canvas").first()).toBeVisible();
        await page.waitForFunction(() => (globalThis as any).api?.isReadyForPlayback);
        await expect(page.getByRole("button", { name: "Edit" })).toHaveCount(0);
        await expect(keep).toHaveCount(0);
        await page.locator(".toolbar").getByRole("button", { name: "Play" }).click();
        await expect.poll(() => page.evaluate(() => (globalThis as any).api.timePosition)).toBeGreaterThan(300);

        // Straight to its address, as after closing the app
        await page.reload();
        await page.waitForFunction(() => (globalThis as any).api?.isReadyForPlayback);
        await page.goto("/tab/2");
        await expect(page).toHaveURL("/songs");

        // Given back, it takes no more room
        await context.setOffline(false);
        await page.goto("/tab/1");
        await expect(keep).toHaveAttribute("aria-pressed", "true");
        await keep.click();
        await expect(keep).toHaveAttribute("aria-pressed", "false");
        expect(await page.evaluate(() => caches.has("guitarstack-tabs"))).toBe(false);
        await expect.poll(() => page.evaluate(async () => Boolean(await caches.match("/soundfont/sonivox.sf2")))).toBe(false);
    });

    test("logging out removes the tabs from the device", async ({ page }) => {
        await page.goto("/tab/1");
        const keep = page.getByRole("button", { name: "Keep offline" });
        await keep.click();
        await expect(keep).toHaveAttribute("aria-pressed", "true", { timeout: 30_000 });
        await page.goto("/settings");
        await expect(page.getByText("1 playable tab is saved too.")).toBeVisible();
        await page.getByRole("button", { name: "Log out" }).click();
        await expect(page).toHaveURL(/\/login/);
        expect(await page.evaluate(() => caches.has("guitarstack-tabs"))).toBe(false);
        await login(page);
    });

    test("a set list plays, without the tabs", async ({ page, context }) => {
        const { id: setId } = await (await page.request.post("/api/set-lists", { data: { name: "By the fire", songs: [{ tabId: "1" }, { songId: id }] } })).json();
        const copied = page.waitForResponse("**/api/library/copy*");
        await page.reload();
        await (await copied).finished();
        await page.waitForLoadState("networkidle");
        await context.setOffline(true);
        await page.goto(`/set-lists/${setId}`);
        await expect(page.locator(".away")).toContainText("Tab, needs internet");
        await expect(page.getByRole("button", { name: "Edit" })).toHaveCount(0);
        await page.getByRole("link", { name: "Start playing" }).click();
        await expect(page.getByText("water")).toBeVisible();
        const nav = page.getByRole("navigation", { name: "Set list" });
        await expect(nav).toContainText("2 of 2");
        await expect(nav.getByRole("link", { name: /^Previous/ })).toHaveCount(0);
        await context.setOffline(false);
        await page.request.delete(`/api/set-lists/${setId}`);
    });

    test("the offline state ends by itself, with the newest songs", async ({ page, context }) => {
        // Changed elsewhere, after this device made its copy
        await page.request.post(`/api/song/${encodeURIComponent(id)}`, { data: { content: `{title: ${TITLE}}\n\n[Am]Up on the [G]hill` } });
        await context.setOffline(true);
        await page.goto(`/songs/${encodeURIComponent(id)}`);
        await expect(page.getByText("water")).toBeVisible();
        await context.setOffline(false);
        await expect(page.getByText("hill")).toBeVisible();
        await expect(page.getByRole("link", { name: "Edit" })).toBeVisible();
        await expect(page.locator("header").getByRole("status")).toHaveText("");
    });

    test("a closed video stays closed after the connection returns", async ({ page, context }) => {
        const address = `/api/song/${encodeURIComponent(id)}`;
        await page.request.post(`${address}/youtube`, { data: { url: "https://youtu.be/VuKSlOT__9s" } });
        const copied = page.waitForResponse("**/api/library/copy*");
        await page.goto(`/songs/${encodeURIComponent(id)}`);
        await copied;
        await page.getByRole("button", { name: "Close video" }).click();
        await context.setOffline(true);
        await page.reload();
        await expect(page.getByText("Editing needs internet.")).toBeVisible();
        const again = page.waitForResponse((r) => r.url().endsWith(address));
        await context.setOffline(false);
        await again;
        await expect(page.getByRole("link", { name: "Edit" })).toBeVisible();
        await expect(page.getByRole("button", { name: "Show video" })).toBeVisible();
    });

    test("logging out while the songs are being saved still removes them", async ({ page }) => {
        // The list comes after Log out was pressed, and the copy before the logout is finished
        let pressed = () => {}, copied = () => {};
        const press = new Promise<void>((r) => pressed = r), copy = new Promise<void>((r) => copied = r);
        await page.route("**/api/library", async (route) => {
            await press;
            await route.continue();
        });
        await page.route("**/api/auth/sign-out", async (route) => {
            pressed();
            await copy;
            await route.continue();
        });
        page.on("response", (r) => r.url().includes("/api/library/copy") && copied());
        await page.reload();
        await page.getByRole("button", { name: "Log out" }).click();
        await expect(page).toHaveURL(/\/login/);
        expect(await page.evaluate(() => caches.has("guitarstack-songs"))).toBe(false);
        await login(page);
    });

    test("logging out works where the browser keeps nothing", async ({ page }) => {
        await page.addInitScript(() => caches.delete = () => Promise.reject(new DOMException("Blocked", "SecurityError")));
        await page.reload();
        await page.getByRole("button", { name: "Log out" }).click();
        await expect(page).toHaveURL(/\/login/);
        await login(page);
    });

    test("logging out removes the songs from the device", async ({ page, context }) => {
        await page.goto("/settings");
        await expect(page.getByText(/saved on this device and will open without internet/)).toBeVisible();
        await page.getByRole("button", { name: "Log out" }).click();
        await expect(page).toHaveURL(/\/login/);
        expect(await page.evaluate(() => caches.has("guitarstack-songs"))).toBe(false);
        await context.setOffline(true);
        await page.goto("/songs");
        await expect(page.getByRole("alert")).toContainText("can't be reached");
        await expect(songRow(page)).toHaveCount(0);
        // Needed to delete the song again
        await context.setOffline(false);
        await login(page);
    });
});
