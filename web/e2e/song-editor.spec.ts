import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { login, waitForDemoTab } from "./helpers.ts";

test.describe("song editor", () => {
    test.beforeEach(async ({ page, request }) => {
        await waitForDemoTab(request);
        await login(page);
    });

    const words = (page: Page) => page.getByRole("textbox", { name: /^Words/ });
    const input = (page: Page) => page.getByRole("textbox", { name: /^Chord / });

    /** Where a word stands on the screen, or the place for a chord above it. */
    function place(page: Page, word: string, above = true) {
        return page.locator(".copy div", { hasText: word }).first().evaluate((el, { word, above }) => {
            const text = el.firstChild!, start = text.textContent!.indexOf(word), range = document.createRange();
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

    test("a song is written, given chords and saved", async ({ page }) => {
        await page.goto("/songs");
        await page.getByRole("link", { name: "Write a song" }).first().click();
        await page.getByLabel("Title").fill("Morning Train");
        // An empty line starts a new part, and the writing goes on there
        await words(page).click();
        await page.keyboard.type("The morning train is leaving slow\n\nThe evening rain is falling low");
        await expect(words(page)).toHaveCount(2);
        await expect(words(page).nth(1)).toHaveValue("The evening rain is falling low");
        await page.getByRole("button", { name: "Chorus", exact: true }).click();
        await page.keyboard.type("Oh carry me home");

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
        await page.getByRole("button", { name: /^Use the chords of/ }).first().click();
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

    test("parts are added, moved and renamed, and the chorus opens where it comes again", async ({ page }) => {
        await page.goto("/songs/write");
        await page.getByLabel("Title").fill("Twice Around");
        await words(page).fill("[Refrén]\nCarry me home\n\nThe morning train");
        const parts = page.getByRole("navigation", { name: "Parts of the song" });
        await expect(parts.getByRole("listitem")).toHaveText(["Refrén", "The morning train"]);
        await words(page).nth(1).click();
        await parts.getByRole("button", { name: "Refrén again" }).click();
        await parts.getByRole("button", { name: "Note" }).click();
        await page.keyboard.type("Slowly, two times");
        await parts.getByRole("button", { name: /^Move Slowly.* up$/ }).click();
        await page.getByLabel("Give this part a name").fill("Sloka 1");
        await page.getByLabel("Give this part a name").press("Enter");
        expect(await source(page)).toContain("{start_of_verse: Sloka 1}\nThe morning train\n{end_of_verse}\n\n{comment: Slowly, two times}\n\n{chorus}\n");
        await page.getByRole("button", { name: "Save", exact: true }).click();
        const again = page.locator("details", { hasText: "Refrén" });
        await expect(again.getByText("Carry")).toBeHidden();
        await again.locator("summary").click();
        await expect(again.getByText("Carry")).toBeVisible();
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
