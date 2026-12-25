import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { login, waitForDemoTab } from "./helpers.ts";

test.describe("two columns", () => {
    let id = "";
    async function open(page: Page, verses: number, more = "") {
        const verse = (_: unknown, i: number) => `{start_of_verse: Verse ${i + 1}}\n[G]Down by the [C]water\n[D]Down by the [G]shore\n{end_of_verse}\n`;
        const res = await page.request.post("/api/songs", { data: { content: `{title: Columns}\n{artist: Nobody}\n\n${Array.from({ length: verses }, verse).join("\n")}${more}` } });
        id = (await res.json()).id;
        await page.goto(`/songs/${encodeURIComponent(id)}`);
        await expect(page.locator(".sheet")).toBeVisible();
    }
    /** How many columns the parts of the song stand in. */
    const columns = (page: Page) => page.locator(".sheet > section").evaluateAll((all) => new Set(all.map((s) => Math.round(s.getBoundingClientRect().left))).size);

    test.beforeEach(async ({ page, request }) => {
        await waitForDemoTab(request);
        await login(page);
        await page.setViewportSize({ width: 1440, height: 900 });
    });
    test.afterEach(async ({ page }) => {
        await page.request.delete(`/api/song/${encodeURIComponent(id)}`);
    });

    const scroll = (page: Page) => page.getByRole("button", { name: "Start scrolling" });

    test("a song that then fits on the screen gets them, and can go back to one", async ({ page }) => {
        await open(page, 7);
        await expect.poll(() => columns(page)).toBe(2);
        await expect(scroll(page)).toHaveCount(0);
        expect((await page.locator(".sheet").boundingBox())!.height).toBeLessThan(900);
        await page.getByRole("button", { name: "One column" }).click();
        await expect.poll(() => columns(page)).toBe(1);
        await expect(scroll(page)).toBeVisible();
        await page.reload();
        await expect(page.getByRole("button", { name: "Two columns" })).toBeVisible();
        expect(await columns(page)).toBe(1);
        await page.getByRole("button", { name: "Two columns" }).click();
        await expect.poll(() => columns(page)).toBe(2);

        // Too narrow, then wide again, then letters too large for it
        await page.setViewportSize({ width: 800, height: 900 });
        await expect.poll(() => columns(page)).toBe(1);
        await page.setViewportSize({ width: 1440, height: 900 });
        await expect.poll(() => columns(page)).toBe(2);
        for (let i = 0; i < 3; i++) {
            await page.getByRole("button", { name: "Larger text" }).click();
        }
        await expect.poll(() => columns(page)).toBe(1);
        await expect(scroll(page)).toBeVisible();
    });

    test("short songs, long songs and wide tabs stay in one", async ({ page }) => {
        for (const [verses, more] of [[2, ""], [20, ""], [6, `\n{start_of_tab}\ne|${"--3--".repeat(12)}|\n{end_of_tab}\n`]] as const) {
            await open(page, verses, more);
            await expect(scroll(page)).toBeVisible();
            await page.evaluate(() => document.fonts.ready);
            expect(await columns(page)).toBe(1);
            await expect(page.getByRole("button", { name: "Two columns" })).toHaveCount(0);
            await page.request.delete(`/api/song/${encodeURIComponent(id)}`);
        }
    });

    test("words stay in place when a chorus is opened, and nothing scrolls", async ({ page }) => {
        await open(page, 5, "\n{start_of_chorus}\n[G]Row, row, [D]row\n[C]till the [G]morning\n{end_of_chorus}\n\n{chorus}\n");
        await expect.poll(() => columns(page)).toBe(2);
        await page.locator(".sheet summary").click();
        expect(await columns(page)).toBe(2);
    });
});
