import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { login, waitForDemoTab } from "./helpers.ts";

test.describe("song editor", () => {
    test.beforeEach(async ({ page, request }) => {
        await waitForDemoTab(request);
        await login(page);
    });

    const words = (page: Page) => page.getByRole("textbox", { name: "Words", exact: true });
    const input = (page: Page) => page.getByRole("textbox", { name: /^Chord / });

    /** Where a word stands on the screen, or the place for a chord above it. */
    function place(page: Page, word: string, above = true) {
        return page.locator(".copy div", { hasText: word }).first().evaluate((el, { word, above }) => {
            const text = el.firstElementChild!.firstChild!, start = text.textContent!.indexOf(word), range = document.createRange();
            range.setStart(text, start);
            range.setEnd(text, start + 1);
            const { left, top, width, height } = range.getBoundingClientRect();
            return { x: left + width / 2, y: above ? top - 8 : top + height / 2 };
        }, { word, above });
    }

    async function pick(page: Page, word: string) {
        const { x, y } = await place(page, word);
        await page.mouse.click(x, y);
    }

    async function source(page: Page) {
        await page.getByRole("button", { name: "Edit as ChordPro" }).click();
        const text = await page.getByLabel("Song text").inputValue();
        await page.getByRole("button", { name: "Back to the song" }).click();
        return text;
    }

    test("a song is tidied up, and undo takes it back", async ({ page }) => {
        await page.goto("/songs/write");
        const button = page.getByRole("button", { name: "Tidy up" }), said = page.locator(".tidied");
        await expect(button).toBeDisabled();
        const messy = "One  little boat\non the water\n\n\nRow, row\nover the river\n\nTwo little birds\non the shore\n\nRow, row\nover the river";
        await words(page).fill(messy);
        await button.click();
        const tidy = "[Verse 1]\nOne little boat\non the water\n\n[Chorus]\nRow, row\nover the river\n\n[Verse 2]\nTwo little birds\non the shore\n\n{chorus}";
        await expect(words(page)).toHaveValue(tidy);
        await expect(said).toHaveText("Tidied up: named 4 parts, shortened 1 repeated chorus.");
        await button.click();
        await expect(said).toHaveText("Nothing to tidy up.");
        await page.getByRole("button", { name: "Undo" }).click();
        await expect(words(page)).toHaveValue(messy);
        await expect(said).toBeEmpty();
        await page.getByRole("button", { name: "Redo" }).click();
        await expect(words(page)).toHaveValue(tidy);
    });

    test("a song is written, given chords and saved", async ({ page }) => {
        await page.goto("/songs");
        await page.getByRole("link", { name: "Write a song" }).first().click();
        await page.getByLabel("Title").fill("Morning Train");
        await words(page).click();
        await page.keyboard.type("The morning train is leaving slow\n\nThe evening rain is falling low");
        await page.getByRole("button", { name: "Chorus", exact: true }).click();
        await page.keyboard.type("Oh carry me home");
        await expect(words(page)).toHaveValue("The morning train is leaving slow\n\nThe evening rain is falling low\n\n[Chorus]\nOh carry me home");

        await pick(page, "morning");
        await page.getByRole("group", { name: "Chords to choose from" }).getByRole("button", { name: "G", exact: true }).click();
        await pick(page, "slow");
        await input(page).fill("d/f#");
        await input(page).press("Enter");
        expect(await source(page)).toContain("The [G]morning train is leaving [D/F#]slow\n");

        // Drag the second chord to another word
        const chord = (await page.locator(".chord", { hasText: "D/F#" }).boundingBox())!, to = await place(page, "leaving");
        await page.mouse.move(chord.x + 5, chord.y + chord.height / 2);
        await page.mouse.down();
        await page.mouse.move(to.x + 20, to.y, { steps: 4 });
        await page.mouse.move(to.x, to.y, { steps: 4 });
        await page.mouse.up();
        const evening = await place(page, "evening", false);
        await page.mouse.click(evening.x, evening.y);
        await page.getByRole("button", { name: /^Use the chords of/ }).click();
        expect(await source(page)).toContain("The [G]morning train is [D/F#]leaving slow\n\nThe [G]evening rain is [D/F#]falling low\n\n{start_of_chorus: Chorus}\nOh carry me home\n");

        await page.getByRole("button", { name: "Undo" }).click();
        expect(await source(page)).toContain("\nThe evening rain is falling low\n");

        await page.getByRole("button", { name: "Save", exact: true }).click();
        await expect(page.getByRole("heading", { name: "Morning Train" })).toBeVisible();
        await expect(page.locator(".chord", { hasText: "D/F#" })).toBeVisible();
    });

    test("chords are placed with the keyboard, and stay while the words change", async ({ page }) => {
        await page.goto("/songs/write");
        await words(page).fill("Down in the valley");
        await words(page).press("Home");
        await page.keyboard.press("ControlOrMeta+k");
        await page.keyboard.press("Tab");
        await page.keyboard.type("am");
        await page.keyboard.press("Enter");
        await expect(words(page)).toBeFocused();
        expect(await source(page)).toContain("Down [Am]in the valley");
        await words(page).press("Home");
        await page.keyboard.type("Deep ");
        expect(await source(page)).toContain("Deep Down [Am]in the valley");
        await page.getByRole("button", { name: "Chord Am" }).press("ArrowRight");
        expect(await source(page)).toContain("Deep Down i[Am]n the valley");
    });

    test("two verses are joined by deleting what is between them", async ({ page }) => {
        await page.goto("/songs/write");
        await words(page).fill("[One]\n[Am]First line\n\n[Two]\n[G]Second line");
        await page.getByLabel("Title").click();
        await expect(page.locator(".chord")).toHaveText(["Am", "G"]);
        await words(page).evaluate((el: HTMLTextAreaElement) => {
            el.focus();
            el.setSelectionRange(el.value.indexOf("\n\n[Two]"), el.value.indexOf("\nSecond"));
        });
        await page.keyboard.press("Backspace");
        expect(await source(page)).toContain("{start_of_verse: One}\n[Am]First line\n[G]Second line\n{end_of_verse}");
        await page.getByRole("button", { name: "Undo" }).click();
        await expect(words(page)).toHaveValue("[One]\nFirst line\n\n[Two]\nSecond line");
    });

    test("a verse is moved with cut and paste, chords and all", async ({ page }) => {
        await page.goto("/songs/write");
        await words(page).fill("[One]\n[Am]First line\n\n[Two]\n[G]Second line\n\n");
        await page.getByLabel("Title").click();
        await expect(page.locator(".chord")).toHaveText(["Am", "G"]);
        await words(page).evaluate((el: HTMLTextAreaElement) => {
            el.focus();
            el.setSelectionRange(0, el.value.indexOf("[Two]"));
        });
        await page.keyboard.press("ControlOrMeta+x");
        await expect(words(page)).toHaveValue("[Two]\nSecond line\n\n");
        await words(page).press("ControlOrMeta+End");
        await page.keyboard.press("ControlOrMeta+v");
        expect(await source(page)).toContain("{start_of_verse: Two}\n[G]Second line\n{end_of_verse}\n\n{start_of_verse: One}\n[Am]First line\n{end_of_verse}");
    });

    test("a note and a repeated chorus go where the caret is, and the chorus opens in the song", async ({ page }) => {
        await page.goto("/songs/write");
        await page.getByLabel("Title").fill("Twice Around");
        await words(page).fill("[Refrén]\nCarry me home\n\nThe morning train");
        await words(page).press("ControlOrMeta+End");
        await page.getByRole("button", { name: "Refrén again" }).click();
        await page.getByRole("button", { name: "Note", exact: true }).click();
        await page.keyboard.type("Slowly, two times\nThe end");
        expect(await source(page)).toContain("The morning train\n\n{chorus}\n\n{comment: Slowly, two times}\nThe end\n");
        await page.getByRole("button", { name: "Save", exact: true }).click();
        const again = page.locator("details", { hasText: "Refrén" });
        await expect(again.getByText("Carry")).toBeHidden();
        await again.locator("summary").click();
        await expect(again.getByText("Carry")).toBeVisible();
    });

    test("an intro takes chords without words", async ({ page }) => {
        await page.goto("/songs/write");
        await words(page).click();
        await page.getByRole("button", { name: "Intro", exact: true }).click();
        await page.keyboard.press("ControlOrMeta+k");
        for (const chord of ["f", "c", "dm"]) {
            await expect(input(page)).toBeFocused();
            await page.keyboard.type(chord);
            await page.keyboard.press(chord === "dm" ? "Enter" : "Tab");
        }
        expect(await source(page)).toContain("{start_of_verse: Intro}\n[F] [C] [Dm]\n{end_of_verse}");
    });

    test("something that is no chord is not added", async ({ page }) => {
        await page.goto("/songs/write");
        await words(page).fill("Down in the valley");
        await pick(page, "valley");
        await input(page).fill("banana");
        await input(page).press("Enter");
        await expect(page.getByRole("alert")).toContainText("is not a chord");
        await expect(page.locator(".chord")).toHaveCount(0);
    });

    test("the key is guessed from the chords, and can be set", async ({ page }) => {
        await page.goto("/songs/write");
        await words(page).fill("[Dm]One [Bb]two [F]three [C]four");
        await page.getByLabel("Title").click();
        await expect(page.locator(".chord")).toHaveText(["Dm", "Bb", "F", "C"]);
        await expect(page.locator("#key option").first()).toHaveText("Guessed: F");
        await page.locator("#key").selectOption("Dm");
        expect(await source(page)).toContain("{key: Dm}");
    });

    test("leaving with unsaved words asks first", async ({ page }) => {
        await page.goto("/songs/write");
        await words(page).fill("Down in the valley");
        page.once("dialog", (d) => d.dismiss());
        await page.getByRole("link", { name: "Cancel" }).click();
        await expect(page).toHaveURL("/songs/write");
        page.once("dialog", (d) => d.accept());
        await page.getByRole("link", { name: "Cancel" }).click();
        await expect(page).toHaveURL(/\/songs$/);
    });
});
