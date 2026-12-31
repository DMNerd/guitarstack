import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { login, openTab, waitForDemoTab } from "./helpers.ts";

const board = "https://fretboard.test";

test.describe("links to Tuning Visualizer", () => {
    async function use(page: Page, tuningVisualizer: string | null) {
        await page.route("**/api/find/options", (route) => route.fulfill({ json: { ok: true, freetar: null, tuningVisualizer } }));
    }

    async function paste(page: Page, song: string) {
        await page.goto(`/songs/new#text=${encodeURIComponent(song)}`);
        await page.getByRole("button", { name: "Save", exact: true }).click();
        await expect(page.locator(".sheet")).toBeVisible();
    }

    const showLink = (page: Page) => page.getByRole("link", { name: "Show on fretboard" });

    test("a song links its tuning, capo and key, and each of its chords", async ({ page, context, request }) => {
        await waitForDemoTab(request);
        await login(page);
        await use(page, board);
        await context.route(/fretboard\.test/, (route) => route.fulfill({ contentType: "text/html", body: "" }));
        await paste(page, "Title: On The Board\nArtist: Traditional\nKey: Em\nCapo: 2\nTuning: D A D G B E\n\nEm       D/F#   Em\nla la la la la la la");

        const link = showLink(page);
        await expect(link).toHaveAttribute("href", `${board}/?v=1&str=6&tn=E.B.G.D.A.D&chs=Em+D%2FF%23&rt=F%23&sc=minor&cp=2`);
        await expect(link).toHaveAttribute("target", "tuning-visualizer");

        const chords = page.locator(".chord-list a");
        await expect(chords.first()).toBeHidden();
        await page.getByText("Chords in this song").click();
        await expect(chords).toHaveText(["Em", "D/F#"]);
        const opened = context.waitForEvent("page");
        await chords.nth(1).click();
        await expect(await opened).toHaveURL(`${board}/?v=1&str=6&tn=E.B.G.D.A.D&ch=D%2FF%23&chs=Em+D%2FF%23&rt=F%23&sc=minor&cp=2`);
        await expect(page.locator(".sheet a")).toHaveCount(0);

        // The links follow the key that is picked
        await page.locator("#song-key").selectOption("Am");
        await expect(link).toHaveAttribute("href", `${board}/?v=1&str=6&tn=E.B.G.D.A.D&chs=Am+G%2FB&rt=B&sc=minor&cp=2`);
        await expect(chords).toHaveText(["Am", "G/B"]);

        // With the capo elsewhere the shapes change, but not the key that sounds
        await page.locator("#song-capo").selectOption("0");
        await expect(link).toHaveAttribute("href", `${board}/?v=1&str=6&tn=E.B.G.D.A.D&chs=Bm+A%2FC%23&rt=B&sc=minor`);
    });

    test("an open fretboard follows the song", async ({ page, context, request }) => {
        await waitForDemoTab(request);
        await login(page);
        await use(page, board);
        // Reports like Tuning Visualizer and keeps what it is told. While it loads again there is nothing to read
        const body = `<script>
            window.told = [];
            addEventListener("message", (e) => told.push([e.origin, e.data.type, e.data.query]));
            opener.postMessage({ type: "tuning-visualizer:ready" }, "*");
        </script>`;
        await context.route(/fretboard\.test/, (route) => route.fulfill({ contentType: "text/html", body }));
        await paste(page, "Title: Followed\nArtist: Traditional\nKey: Am\nCapo: 3\n\nAm       F      Am\nla la la la la la la");

        const opened = context.waitForEvent("page");
        await showLink(page).click();
        const fretboard = await opened;
        const last = () => fretboard.evaluate(() => (globalThis as unknown as { told: string[][] }).told.at(-1)).catch(() => undefined);
        const std = "v=1&str=6&tn=E.B.G.D.A.E", from = new URL(page.url()).origin, type = "tuning-visualizer:link";
        await expect.poll(last).toEqual([from, type, `${std}&chs=Am+F&rt=C&sc=minor&cp=3`]);

        await page.locator("#song-capo").selectOption("0");
        await expect.poll(last).toEqual([from, type, `${std}&chs=Cm+Ab&rt=C&sc=minor`]);
        await page.locator(".sheet .chord", { hasText: "Ab" }).first().click();
        await expect.poll(last).toEqual([from, type, `${std}&ch=Ab&chs=Cm+Ab&rt=C&sc=minor`]);

        // The song page finds its fretboard again, and opens no second one
        await page.keyboard.press("Escape");
        await page.reload();
        await showLink(page).click();
        await expect.poll(last).toEqual([from, type, `${std}&chs=Cm+Ab&rt=C&sc=minor`]);
        expect(context.pages()).toHaveLength(2);
    });

    test("German names are shown, English ones are sent", async ({ page, request }) => {
        await waitForDemoTab(request);
        await login(page);
        await use(page, board);
        await page.evaluate(() => localStorage.setItem("userSetting", JSON.stringify({ germanNotes: true })));
        await paste(page, "Title: Sung In German\nArtist: Traditional\nKey: Bm\n\nBm       F#\nla la la la la");
        await expect(showLink(page)).toHaveAttribute("href", `${board}/?v=1&str=6&tn=E.B.G.D.A.E&chs=Bm+F%23&rt=B&sc=minor`);
        await page.getByText("Chords in this song").click();
        const chord = page.locator(".chord-list a").first();
        await expect(chord).toHaveText("Hm");
        await expect(chord).toHaveAttribute("href", `${board}/?v=1&str=6&tn=E.B.G.D.A.E&ch=Bm&chs=Bm+F%23&rt=B&sc=minor`);
    });

    test("without an address, a song has no links", async ({ page, request }) => {
        await waitForDemoTab(request);
        await login(page);
        await use(page, null);
        const options = page.waitForResponse("**/api/find/options");
        await paste(page, "Title: Off The Board\nArtist: Traditional\nKey: G\n\nG        C\nla la la la la");
        await options;
        await expect(page.locator("#song-key")).toBeVisible();
        await expect(showLink(page)).toHaveCount(0);
        await page.getByText("Chords in this song").click();
        await expect(page.locator(".chord-list li")).toHaveCount(2);
        await expect(page.locator(".chord-list a")).toHaveCount(0);
    });

    test("a tab links the strings of the selected track, but not for drums", async ({ page, request }) => {
        await waitForDemoTab(request);
        await login(page);
        await use(page, board);
        await openTab(page, "synth");

        const pick = async (name: string) => {
            await page.click(".track-selector .button");
            await page.locator(".track-list .name", { hasText: name }).click();
            // The list closes once the track is there; drums load the whole score again
            await expect(page.locator(".track-list")).toBeHidden();
        };
        await pick("Rhythm guitar");
        await expect(showLink(page)).toHaveAttribute("href", `${board}/?v=1&str=6&tn=E.B.G.D.A.E`);
        await pick("Bass");
        await expect(showLink(page)).toHaveAttribute("href", `${board}/?v=1&str=4&tn=G.D.A.E`);
        await pick("Drums");
        await expect(showLink(page)).toHaveCount(0);
        await pick("Melody guitar");
        await expect(showLink(page)).toBeVisible();
    });

    test("a tab has no link without an address or a login", async ({ page, request }) => {
        await waitForDemoTab(request);
        await use(page, board);
        await openTab(page, "synth");
        await expect(page.locator(".track-selector .button")).not.toHaveText("Loading...");
        await expect(showLink(page)).toHaveCount(0);

        await login(page);
        await use(page, null);
        const options = page.waitForResponse("**/api/find/options");
        await openTab(page, "synth");
        await options;
        await expect(page.locator(".track-selector .button")).not.toHaveText("Loading...");
        await expect(showLink(page)).toHaveCount(0);
    });
});
