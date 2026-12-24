import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { login, waitForDemoTab } from "./helpers.ts";

test.describe("song editor", () => {
    test.beforeEach(async ({ page, request }) => {
        await waitForDemoTab(request);
        await login(page);
    });

    const view = (page: Page, name: string) => page.getByRole("group", { name: "What to edit" }).getByRole("button", { name }).click();

    /** Where a word stands on the screen: its first letter. */
    async function place(page: Page, word: string) {
        const at = await page.locator(".part .text", { hasText: word }).first().evaluate((el, word) => {
            const text = el.firstChild!, start = text.textContent!.indexOf(word), range = document.createRange();
            range.setStart(text, start);
            range.setEnd(text, start + 1);
            const { left, top, width, height } = range.getBoundingClientRect();
            return { x: left + width / 2, y: top + height / 2 };
        }, word);
        return at;
    }

    async function pick(page: Page, word: string) {
        const { x, y } = await place(page, word);
        await page.mouse.click(x, y);
    }

    async function source(page: Page) {
        await view(page, "ChordPro");
        const text = await page.getByLabel("Song text").inputValue();
        await view(page, "Chords");
        return text;
    }

    test("a song is written, given chords and saved", async ({ page }) => {
        await page.goto("/songs");
        await page.getByRole("link", { name: "Write a song" }).first().click();
        await page.getByLabel("Title").fill("Morning Train");
        await page.getByLabel("Words", { exact: true }).fill("The morning train is leaving slow\n\nThe evening rain is falling low\n\n");
        await page.getByRole("button", { name: "Chorus" }).click();
        await page.keyboard.type("Oh carry me home");
        await view(page, "Chords");

        const chords = page.getByRole("group", { name: "Chord", exact: true });
        await pick(page, "morning");
        await chords.getByRole("button", { name: "G", exact: true }).click();
        await pick(page, "slow");
        await chords.getByLabel("Another chord").fill("d/f#");
        await chords.getByLabel("Another chord").press("Enter");
        expect(await source(page)).toContain("The [G]morning train is leaving [D/F#]slow\n");

        // Drag the second chord to another word
        const chord = (await page.locator(".chord", { hasText: "D/F#" }).boundingBox())!, to = await place(page, "leaving");
        await page.mouse.move(chord.x + 5, chord.y + chord.height / 2);
        await page.mouse.down();
        await page.mouse.move(to.x + 20, to.y, { steps: 4 });
        await page.mouse.move(to.x, to.y, { steps: 4 });
        await page.mouse.up();
        await page.getByRole("button", { name: /^Same chords as/ }).click();
        expect(await source(page)).toContain("The [G]morning train is [D/F#]leaving slow\n\nThe [G]evening rain is [D/F#]falling low\n\n{start_of_chorus: Chorus}\nOh carry me home\n");

        await page.getByRole("button", { name: "Undo" }).click();
        expect(await source(page)).toContain("\nThe evening rain is falling low\n");

        await page.getByRole("button", { name: "Save", exact: true }).click();
        await expect(page.getByRole("heading", { name: "Morning Train" })).toBeVisible();
        await expect(page.locator(".chord", { hasText: "D/F#" })).toBeVisible();
    });

    test("chords are placed with the keyboard, and stay while the words change", async ({ page }) => {
        await page.goto("/songs/write");
        await page.getByLabel("Words", { exact: true }).fill("Down in the valley");
        await view(page, "Chords");
        await page.getByRole("application", { name: "Words and chords" }).focus();
        await page.keyboard.press("ArrowDown");
        await page.keyboard.press("Alt+ArrowRight");
        await page.keyboard.type("am");
        await page.keyboard.press("Enter");
        expect(await source(page)).toContain("Down [Am]in the valley");
        await view(page, "Words");
        await page.getByLabel("Words", { exact: true }).press("Home");
        await page.keyboard.type("Deep ");
        expect(await source(page)).toContain("Deep Down [Am]in the valley");
    });

    test("the chorus is repeated with one button, and opens in the song", async ({ page }) => {
        await page.goto("/songs/write");
        await page.getByLabel("Title").fill("Twice Around");
        await page.getByLabel("Words", { exact: true }).fill("[Refrén]\nCarry me home\n\nThe morning train");
        await page.getByRole("button", { name: "Repeat the chorus" }).click();
        await expect(page.getByLabel("Words", { exact: true })).toHaveValue("[Refrén]\nCarry me home\n\nThe morning train\n\n{chorus}\n\n");
        await page.getByRole("group", { name: "Insert" }).getByRole("button", { name: "Note" }).click();
        await page.keyboard.type("Slowly");
        await expect(page.getByLabel("Words", { exact: true })).toHaveValue(/\{chorus\}\n\n\{comment: Slowly\}\n$/);
        await page.getByRole("button", { name: "Save", exact: true }).click();
        const again = page.locator("details", { hasText: "Refrén" });
        await expect(again.getByText("Carry")).toBeHidden();
        await again.locator("summary").click();
        await expect(again.getByText("Carry")).toBeVisible();
    });

    test("something that is no chord is not added", async ({ page }) => {
        await page.goto("/songs/write");
        await page.getByLabel("Words", { exact: true }).fill("Down in the valley");
        await view(page, "Chords");
        await pick(page, "valley");
        await page.getByLabel("Another chord").fill("banana");
        await page.getByLabel("Another chord").press("Enter");
        await expect(page.getByRole("alert")).toContainText("is not a chord");
        await expect(page.locator(".chord")).toHaveCount(0);
    });

    test("leaving with unsaved words asks first", async ({ page }) => {
        await page.goto("/songs/write");
        await page.getByLabel("Words", { exact: true }).fill("Down in the valley");
        page.once("dialog", (d) => d.dismiss());
        await page.getByRole("link", { name: "Cancel" }).click();
        await expect(page).toHaveURL("/songs/write");
        page.once("dialog", (d) => d.accept());
        await page.getByRole("link", { name: "Cancel" }).click();
        await expect(page).toHaveURL(/\/songs$/);
    });
});
