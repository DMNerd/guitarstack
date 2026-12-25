import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { login, waitForDemoTab } from "./helpers.ts";

test.describe("chord charts", () => {
    test.beforeEach(async ({ page, request }) => {
        await waitForDemoTab(request);
        await login(page);
        await page.route("**/api/find/options", (route) => route.fulfill({ json: { ok: true, freetar: null, tuningVisualizer: null } }));
    });

    let id = "";
    async function open(page: Page, song: string) {
        const res = await page.request.post("/api/songs", { data: { content: `{title: Charted}\n{artist: Nobody}\n${song}` } });
        id = (await res.json()).id;
        await page.goto(`/songs/${encodeURIComponent(id)}`);
        await expect(page.locator(".sheet")).toBeVisible();
    }
    test.afterEach(async ({ page }) => {
        await page.request.delete(`/api/song/${encodeURIComponent(id)}`);
    });

    const bubble = (page: Page) => page.locator(".bubble");

    test("a tap on a chord shows where the fingers go, in the key that is picked", async ({ page }) => {
        await open(page, "\n[C]Down by the [G]water");
        await page.locator(".sheet .chord", { hasText: "C" }).click();
        await expect(bubble(page).getByRole("img")).toHaveAttribute("aria-label", "C, from the lowest string: x 3 2 0 1 0");
        await expect(bubble(page).locator("svg")).toBeVisible();
        await bubble(page).getByRole("button", { name: "Next shape for C" }).click();
        await expect(bubble(page).getByText(/^2 of \d+$/)).toBeVisible();
        await expect(bubble(page).getByRole("img")).not.toHaveAttribute("aria-label", "C, from the lowest string: x 3 2 0 1 0");
        const second = (await bubble(page).getByRole("img").getAttribute("aria-label"))!;
        await page.keyboard.press("Escape");
        await expect(bubble(page)).toBeHidden();
        // The shape is kept, and the list shows the same one
        await page.reload();
        await page.getByText("Chords in this song").click();
        await expect(page.locator(".chord-list").getByRole("button", { name: second })).toBeVisible();
        await page.locator(".chord-list").getByRole("button", { name: second }).click();
        await expect(page.locator(".chord-list").getByText(/^3 of \d+ ›$/)).toBeVisible();
        // Another song has its own
        const first = id;
        await open(page, "\n[C]Up the hill");
        await expect(page.locator(".chord-list").getByText(/^1 of \d+ ›$/)).toBeVisible();
        await page.goto(`/songs/${encodeURIComponent(first)}`);
        await expect(page.locator(".chord-list").getByText(/^3 of \d+ ›$/)).toBeVisible();

        await page.getByRole("button", { name: "Key up" }).click();
        await page.getByRole("button", { name: "Key up" }).click();
        await page.locator(".sheet .chord", { hasText: "D" }).click();
        await expect(bubble(page).getByRole("img")).toHaveAttribute("aria-label", "D, from the lowest string: x x 0 2 3 2");
        await page.request.delete(`/api/song/${encodeURIComponent(first)}`);
    });

    test("the list of chords stays open for the next song, with the song's own shapes", async ({ page }) => {
        await open(page, "{define: G frets 3 2 0 0 3 3}\n\n[G]Down by the [C/G]water [C13sus4]la");
        const list = page.locator(".chord-list");
        await expect(list.locator(".board")).toHaveCount(0);
        await page.getByText("Chords in this song").click();
        await expect(list.locator("svg")).toHaveCount(2);
        await expect(list.getByRole("img").first()).toHaveAttribute("aria-label", "G, from the lowest string: 3 2 0 0 3 3");
        await expect(list.getByText("No chart for this chord.")).toBeVisible();
        await page.reload();
        await expect(list.locator("svg")).toHaveCount(2);
    });

    test("the chart stays on a low screen, and a row of charts leaves the words in sight", async ({ page }) => {
        await page.setViewportSize({ width: 375, height: 420 });
        await open(page, "\n[C]Down [G]by [D]the [Em]water [Am]down [F]by [Bm]the [A]shore\n\n[G]More\n[C]and\n[G]more\n[D]to\n[G]sing");
        for (const chord of ["C", "Bm", "D"]) {
            await page.locator(".sheet .chord", { hasText: new RegExp(`^${chord} $`) }).last().click();
            await expect(bubble(page).locator("svg")).toBeVisible();
            await expect(bubble(page)).toBeInViewport({ ratio: 1 });
            await page.keyboard.press("Escape");
        }
        await page.getByText("Chords in this song").click();
        await expect(page.locator(".chord-list svg")).toHaveCount(8);
        expect((await page.locator(".chord-list").boundingBox())!.height).toBeLessThan(260);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });

    test("another tuning has no charts, because they would be wrong", async ({ page }) => {
        await open(page, "{comment: Tuning: D A D G A D}\n\n[C]Down by the [G]water");
        await page.locator(".sheet .chord", { hasText: "C" }).click();
        await expect(bubble(page)).toHaveCount(0);
        await page.getByText("Chords in this song").click();
        await expect(page.getByText("No guitar charts for the tuning D A D G A D.")).toBeVisible();
        // Another instrument has them, and the way back stays
        await page.getByLabel("Charts for").selectOption("mandolin");
        await expect(page.locator(".chord-list svg")).toHaveCount(2);
        await page.getByLabel("Charts for").selectOption("guitar");
        await expect(page.locator(".chord-list svg")).toHaveCount(0);
        await expect(page.getByLabel("Charts for")).toBeVisible();
    });

    test("ukulele and mandolin have their own charts, for one song or for all", async ({ page }) => {
        await open(page, "\n[C]Down by the [G]water");
        await page.getByText("Chords in this song").click();
        const list = page.locator(".chord-list"), first = list.getByRole("button").first();
        await expect(first).toHaveAttribute("aria-label", /^C, from the lowest string: x 3 2 0 1 0\./);
        await page.getByLabel("Charts for").selectOption("ukulele");
        await expect(first).toHaveAttribute("aria-label", /^C, from the G string: 0 0 0 3\./);
        await expect(list.locator("svg")).toHaveCount(2);
        await first.click();
        await expect(first).toHaveAttribute("aria-label", /Shape 2 of/);
        // The shape for the guitar is another one
        await page.getByLabel("Charts for").selectOption("guitar");
        await expect(first).toHaveAttribute("aria-label", /Shape 1 of/);
        await page.getByLabel("Charts for").selectOption("ukulele");
        await page.reload();
        await expect(first).toHaveAttribute("aria-label", /^C, from the G string: .*Shape 2 of/);
        await page.request.delete(`/api/song/${encodeURIComponent(id)}`);

        // The next song has the same name
        await page.evaluate(() => localStorage.clear());
        await page.goto("/settings");
        await page.getByLabel("Chord charts for").selectOption("mandolin");
        await open(page, "\n[D]Up the [G]hill");
        await page.getByText("Chords in this song").click();
        await expect(first).toHaveAttribute("aria-label", /^D, from the G string: 2 0 0 2\./);
        await page.request.delete(`/api/song/${encodeURIComponent(id)}`);
        // The song knows best what it is for
        await page.evaluate((song) => localStorage.removeItem(`song-settings:${song}`), id);
        await open(page, "{x_instrument: ukulele}\n\n[G]Down the [C]hill");
        await expect(first).toHaveAttribute("aria-label", /^G, from the G string: 0 2 3 2\./);
    });

    test("left-handed charts are the other way round", async ({ page }) => {
        const first = async () => {
            await page.locator(".sheet .chord", { hasText: "C" }).click();
            await expect(bubble(page).locator("svg")).toBeVisible();
            return await bubble(page).locator("svg").innerHTML();
        };
        await open(page, "\n[C]Down by the water");
        const right = await first();
        await page.goto("/settings");
        await page.getByLabel("Left-handed chord charts").check();
        await page.goto(`/songs/${encodeURIComponent(id)}`);
        expect(await first()).not.toBe(right);
    });
});
