import { expect, test } from "./fixtures.ts";
import type { Page } from "./fixtures.ts";
import { login, TAB_ID, waitForDemoTab } from "./helpers.ts";

test.describe("printing songs", () => {
    // Where the paper is A4
    test.use({ locale: "cs-CZ" });
    let ids: string[] = [], setId = "";
    const lines = (n: number) => Array.from({ length: n }, (_, i) => `[C]Line ${i + 1} by the [G]water`).join("\n");
    const songs = [
        ["Print first", `{key: C}\n\n{start_of_chorus: Chorus}\n[C]Sing it [G]loud\n{end_of_chorus}\n\n{chorus}`],
        ["Print long", Array.from({ length: 8 }, () => `{start_of_verse}\n${lines(4)}\n{end_of_verse}`).join("\n") + "\n{start_of_chorus}\n[C]Sing it out\n{end_of_chorus}"],
        ["Print tab", `{start_of_tab}\ne|${"-".repeat(160)}|\nB|${"-".repeat(160)}|\n{end_of_tab}`],
    ];
    const sheet = (page: Page, title: string) => page.locator(".song").filter({ has: page.getByRole("heading", { name: title }) });

    test.beforeEach(async ({ page, request }) => {
        await waitForDemoTab(request);
        await login(page);
        ids = [];
        for (const [title, words] of songs) {
            ids.push((await (await page.request.post("/api/songs", { data: { content: `{title: ${title}}\n{artist: Nobody}\n${words}` } })).json()).id);
        }
        const inSet = [{ songId: ids[0] }, { tabId: TAB_ID }, { songId: ids[2] }, { songId: ids[1] }];
        setId = (await (await page.request.post("/api/set-lists", { data: { name: "Friday", songs: inSet } })).json()).id;
    });
    test.afterEach(async ({ page }) => {
        await page.request.delete(`/api/set-lists/${setId}`);
        for (const id of ids) {
            await page.request.delete(`/api/song/${encodeURIComponent(id)}`);
        }
    });

    test("a set list with its contents, in the order it is played", async ({ page }) => {
        await page.goto(`/set-lists/${setId}`);
        await page.getByRole("link", { name: "Print", exact: true }).click();
        await expect(page).toHaveTitle("Friday");
        await expect(page.locator(".contents li")).toHaveCount(4);
        await expect(page.locator(".contents li").nth(1)).toContainText("only a tab");
        await expect(page.locator(".song h2 .number")).toHaveText(["1", "3", "4"]);
        await expect(page.getByText("1 song has only a tab")).toBeVisible();

        // The button opens the browser's print window
        await page.evaluate(() => {
            globalThis.print = () => document.body.dataset.printed = "yes";
        });
        await page.getByRole("button", { name: "Print or save as PDF" }).click();
        await expect(page.locator("body")).toHaveAttribute("data-printed", "yes");

        await page.getByLabel("Songs", { exact: true }).selectOption("All songs");
        await expect(page).toHaveURL(/\/print$/);
        await expect(page).toHaveTitle("Songs");
        await expect(page.locator(".contents")).toContainText("Print tab");
    });

    test("songs are printed in the key they are played in", async ({ page }) => {
        await page.request.post(`/api/song/${encodeURIComponent(ids[0])}/settings`, { data: { key: { value: 2, at: Date.now() } } });
        await page.goto(`/print?set=${setId}`);
        await expect(sheet(page, "Print first").locator("header")).toContainText("key D");
        await expect(sheet(page, "Print first").locator(".chord").first()).toHaveText("D");
        // A chorus that comes again is only named, there is nothing to unfold on paper
        await expect(sheet(page, "Print first").locator("details")).toHaveCount(0);
        await expect(sheet(page, "Print first").locator(".comment")).toHaveText("Chorus");
    });

    test("each song has its chord charts, in the shapes picked for it", async ({ page }) => {
        const shapes = { D: { value: "x 5 7 7 7 5", at: Date.now() } };
        await page.request.post(`/api/song/${encodeURIComponent(ids[0])}/settings`, { data: { key: { value: 2, at: Date.now() }, shapes } });
        await page.goto(`/print?set=${setId}`);
        const charts = sheet(page, "Print first").locator(".charts");
        await expect(charts.locator("svg")).toHaveCount(2);
        await expect(charts.getByRole("img").first()).toHaveAttribute("aria-label", "D, from the lowest string: x 5 7 7 7 5");
        await expect(charts.getByRole("img").last()).toHaveAttribute("aria-label", "A, from the lowest string: x 0 2 2 2 0");
        // A song without chords has none
        await expect(sheet(page, "Print tab").locator(".charts")).toHaveCount(0);

        await page.request.post(`/api/song/${encodeURIComponent(ids[0])}/settings`, { data: { instrument: { value: "ukulele", at: Date.now() } } });
        await page.reload();
        await expect(charts.getByRole("img").first()).toHaveAttribute("aria-label", /^D, from the G string: \d \d \d \d$/);
        await expect(sheet(page, "Print first").locator("header")).toContainText("charts for ukulele");

        // The choice is kept on the device
        await page.getByLabel("Chord charts").uncheck();
        await expect(page.locator(".charts")).toHaveCount(0);
        await page.reload();
        await expect(sheet(page, "Print first")).toBeVisible();
        await expect(page.locator(".charts")).toHaveCount(0);
    });

    test("only a song that is too long for a page goes into two columns, and tabs fit", async ({ page }) => {
        await page.goto(`/print?set=${setId}`);
        await expect(sheet(page, "Print long").locator(".sheet")).toHaveClass(/two/);
        await expect(sheet(page, "Print first").locator(".sheet")).not.toHaveClass(/two/);
        // Slightly smaller letters save it a second page
        expect(await sheet(page, "Print long").evaluate((el) => parseFloat(el.style.fontSize))).toBeLessThan(1);
        expect(await sheet(page, "Print tab").locator("pre").evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    });

    test("paper shows only the songs, dark on white", async ({ page, browserName }) => {
        await page.emulateMedia({ colorScheme: "dark" });
        await page.goto(`/print?set=${setId}`);
        await expect(sheet(page, "Print long")).toBeVisible();
        await page.emulateMedia({ media: "print", colorScheme: "dark" });
        await expect(page.getByRole("navigation")).toBeHidden();
        await expect(page.getByRole("button", { name: "Print or save as PDF" })).toBeHidden();
        await expect(sheet(page, "Print long")).toHaveCSS("color", "rgb(0, 0, 0)");
        if (browserName === "chromium") {
            await page.emulateMedia({ media: null, colorScheme: "dark" });
            const pages = async () => (await page.pdf({ format: "A4" })).toString("latin1").match(/\/Type\s*\/Page\b/g)!.length;
            // The contents and one page for each of the three songs
            expect(await pages()).toBe(4);
            await page.getByLabel("Start each song on a new page").uncheck();
            // The two short songs share one
            expect(await pages()).toBe(3);
        }
    });

    test("the preview fits on a phone", async ({ page }) => {
        await page.setViewportSize({ width: 375, height: 760 });
        await page.goto(`/print?set=${setId}`);
        await expect(sheet(page, "Print long")).toBeVisible();
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    });
});
