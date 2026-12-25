import { expect, test } from "./fixtures.ts";
import type { Page } from "./fixtures.ts";
import { login, TAB_ID, waitForDemoTab } from "./helpers.ts";

const DEMO_TAB_TITLE = "When the Saints Go Marching In";
const BACKING_TRACK_TITLE = "Backing Track Test";

interface Entry {
    title: string;
    artist: string;
    songId?: string;
    tabId?: string;
    key?: string;
    fav?: boolean;
    openedAt?: string;
}

/** Answers with a fixed list, whatever the other tests did on the shared server. */
async function mockList(page: Page, songs: Entry[]): Promise<void> {
    await page.route("**/api/library", (route) => route.fulfill({ json: { ok: true, songs } }));
}

const rows = (page: Page) => page.locator(".songs li");
const show = (page: Page, name: string) => page.getByRole("group", { name: "Show" }).getByRole("button", { name }).click();

test.describe("song list", () => {
    test.beforeEach(async ({ page, request }) => {
        await waitForDemoTab(request);
        await login(page);
    });

    test("songs come first, and old addresses still work", async ({ page }) => {
        await page.goto("/");
        await expect(page).toHaveURL("/songs");
        await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link")).toHaveText(["Songs", "Set lists", "Find"]);
        await page.goto("/tabs");
        await expect(page).toHaveURL("/songs");
        await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Find" }).click();
        await expect(page.getByLabel("Song or artist")).toBeVisible();
    });

    test("shows an error from the server", async ({ page }) => {
        test.info().annotations.push({ type: "expect-errors" });
        await page.route("**/api/library", (route) => route.fulfill({ status: 400, json: { ok: false, msg: "No list today" } }));
        await page.goto("/songs");
        await expect(page.getByRole("alert")).toHaveText("No list today");
        await expect(rows(page)).toHaveCount(0);
    });

    test("a login page in front of the app is not taken for being offline", async ({ page }) => {
        test.info().annotations.push({ type: "expect-errors" });
        await page.route("**/api/library", (route) => route.fulfill({ status: 302, headers: { location: "https://login.example.com/" } }));
        await page.goto("/songs");
        await expect(page.getByRole("alert")).toHaveText("Your login has run out. Reload the page to log in again.");
        await expect(page.locator("header").getByRole("status")).toHaveText("");
    });

    test("search looks through chords and tabs", async ({ page }) => {
        await expect(rows(page).filter({ hasText: DEMO_TAB_TITLE })).toBeVisible();
        await expect(rows(page).filter({ hasText: BACKING_TRACK_TITLE })).toBeVisible();
        await page.getByLabel("Search your songs").fill("Saints");
        await expect(rows(page).filter({ hasText: DEMO_TAB_TITLE })).toBeVisible();
        await expect(rows(page).filter({ hasText: BACKING_TRACK_TITLE })).toHaveCount(0);
    });

    test("favourites and opened last say when they are empty", async ({ page }) => {
        await mockList(page, [{ title: "One", artist: "A", tabId: "1", fav: false }]);
        await page.goto("/songs");
        await show(page, "Favourites");
        await expect(page.getByText("Songs you mark with the star show up here.")).toBeVisible();
        await show(page, "Opened last");
        await expect(page.getByText("Songs you open show up here.")).toBeVisible();
        await show(page, "All");
        await expect(rows(page)).toHaveCount(1);
    });

    test("what was opened last is on top", async ({ page }) => {
        await mockList(page, [
            { title: "Never", artist: "A", tabId: "1" },
            { title: "Newer", artist: "A", songId: "Newer", key: "G", openedAt: "2026-08-05T00:00:00Z" },
            { title: "Older", artist: "A", tabId: "2", openedAt: "2026-08-01T00:00:00Z" },
            { title: "Newest", artist: "A", tabId: "3", openedAt: "2026-08-06T00:00:00Z" },
        ]);
        await page.goto("/songs");
        await show(page, "Opened last");
        await expect(page.locator(".songs .title")).toHaveText(["Newest", "Newer", "Older"]);
    });

    test("opening a tab puts it into opened last", async ({ page }) => {
        await rows(page).filter({ hasText: DEMO_TAB_TITLE }).getByRole("link").click();
        await expect(page).toHaveURL(`/tab/${TAB_ID}`);
        await expect(page.getByRole("heading", { name: DEMO_TAB_TITLE })).toBeVisible();
        await page.goto("/songs");
        await show(page, "Opened last");
        await expect(rows(page).filter({ hasText: DEMO_TAB_TITLE })).toBeVisible();
    });

    test("a tab can be left before it has loaded", async ({ page }) => {
        // Errors on the page fail the test, see fixtures.ts
        let answer = () => {};
        const held = new Promise<void>((resolve) => answer = resolve);
        await page.route(`**/api/tab/${TAB_ID}`, async (route) => {
            await held;
            await route.continue();
        });
        const asked = page.waitForRequest(`**/api/tab/${TAB_ID}`);
        await rows(page).filter({ hasText: DEMO_TAB_TITLE }).getByRole("link").click();
        await asked;
        await page.goBack();
        await expect(page).toHaveURL(/\/songs$/);
        const answered = page.waitForResponse(`**/api/tab/${TAB_ID}`);
        answer();
        await answered;
        await page.waitForTimeout(500);
        await expect(rows(page).filter({ hasText: DEMO_TAB_TITLE })).toBeVisible();
        await expect(page).toHaveTitle(/^Songs/);
    });

    test("the star adds a song to the favourites", async ({ page }) => {
        await page.request.post("/api/library/fav", { data: { tabId: TAB_ID, fav: false } });
        await page.goto("/songs");
        const saved = page.waitForResponse("**/api/library/fav");
        await page.getByRole("button", { name: `Favourite: ${DEMO_TAB_TITLE}` }).click();
        await saved;
        await page.reload();
        await show(page, "Favourites");
        await expect(rows(page).filter({ hasText: DEMO_TAB_TITLE })).toBeVisible();
    });
});
