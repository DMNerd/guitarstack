import { expect, test } from "./fixtures.ts";
import { login, waitForDemoTab } from "./helpers.ts";

test.describe("pasting a song", () => {
    test.beforeEach(async ({ page, request }) => {
        await waitForDemoTab(request);
        await login(page);
        await page.goto("/songs/new");
    });

    test("chords in a smaller size than the words land on the right word", async ({ page }) => {
        const words = "Down in the valley where rivers run slowly";
        await page.getByLabel("Chords or tab, as text").evaluate((el, words) => {
            // As many spaces as someone would type in Word to get above the last word
            const pen = document.createElement("canvas").getContext("2d")!,
                width = (size: number, text: string) => {
                    pen.font = `${size * 10}px Arial, sans-serif`;
                    return pen.measureText(text).width;
                };
            let chords = "G";
            while (width(8, chords) < width(12, words.slice(0, words.indexOf("slowly")))) {
                chords += " ";
            }
            chords += "C";
            const line = (size: number, text: string) => `<p><span style="font-size:${size}.0pt;font-family:Arial,sans-serif">${text.replaceAll(" ", "&nbsp;")}</span></p>`;
            const data = new DataTransfer();
            data.setData("text/plain", `${chords}\n${words}`);
            data.setData("text/html", `<html><body>${line(8, chords)}${line(12, words)}</body></html>`);
            el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
        }, words);
        await expect(page.getByLabel("Chords or tab, as text")).toHaveValue("[G]Down in the valley where rivers run [C]slowly");
    });

    test("numbers, R: and a title become a song with its parts", async ({ page }) => {
        await page.getByLabel("Chords or tab, as text").fill("Boat (Old Boat)\n\n   G\n1. One little boat\n\n   C\nR: Row, row, over the river\n\n2. Two little birds\n\nR: Row, row...");
        await expect(page.getByLabel("Title")).toHaveValue("Boat");
        const preview = page.getByLabel("Preview");
        for (const name of ["Verse 1", "Verse 2"]) {
            await expect(preview.getByText(name)).toBeVisible();
        }
        await expect(preview.getByText("Chorus")).toHaveCount(2);
        await expect(preview.getByText("Row, row...")).toHaveCount(0);
        await expect(preview.getByText("Old Boat")).toBeVisible();
    });

    test("a page with a tab, words and remarks is taken apart, and opens at the tab", async ({ page }) => {
        const tab = ["e|--0-1-3-|-0-----|", "B|--1-----|---1---|", "G|--0-----|-----0-|", "D|--2-----|-------|", "A|--3-----|-------|", "E|--------|-------|"].join("\n");
        const verse = (place: string) => `Down by the ${place} the little boats go,\nup with the morning and home with the snow,\nrow, my darling, row.`;
        await page.getByLabel("Chords or tab, as text").fill(
            `Title: Mixed Boats\nArtist: Nobody\n\n[INTRO]\n\n${tab}\n\nPlay the INTRO twice.\n\n----------\n\n${verse("river")}\n\n${verse("valley")}`,
        );
        await expect(page.getByText("Has a tab, and the words of the song.")).toBeVisible();
        const preview = page.getByLabel("Preview");
        await expect(preview.getByText("Verse 2")).toBeVisible();
        await expect(preview.locator("pre")).toHaveCount(0);
        await preview.getByText("Notes").click();
        await expect(preview.getByText("Play the INTRO twice.")).toBeVisible();

        await page.getByRole("button", { name: "Save" }).click();
        await expect(page).toHaveURL(/\/tab\/\d+/);
        const parts = page.getByRole("navigation", { name: "Parts of this song" });
        await parts.getByRole("link", { name: "Words" }).click();
        await expect(page.locator(".sheet").getByText("Verse 2")).toBeVisible();
        await expect(page.locator(".sheet pre")).toHaveCount(0);
        await expect(parts.getByRole("link", { name: "Words" })).toHaveAttribute("aria-current", "page");
        const { songs } = await (await page.request.get("/api/library")).json();
        const { songId, tabId } = songs.find((s: { title: string }) => s.title === "Mixed Boats");
        // The tab follows when the song gets another name
        const url = `/api/song/${encodeURIComponent(songId)}`, { content } = await (await page.request.get(url)).json();
        expect((await (await page.request.post(url, { data: { content: content.replace("Mixed Boats", "Other Boats") } })).json()).tabId).toBe(tabId);
        const after = (await (await page.request.get("/api/library")).json()).songs.filter((s: { title: string }) => / Boats$/.test(s.title));
        expect(after.find((s: { songId: string }) => s.songId === songId)).toMatchObject({ title: "Other Boats", tabId });
        await page.request.delete(url);
        await page.request.delete(`/api/tab/${tabId}`);
    });
});
