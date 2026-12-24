import { expect, test } from "./fixtures.ts";
import { login, openTab, TAB_ID, waitForDemoTab } from "./helpers.ts";

test.describe("editing a tab", () => {
    test.beforeEach(async ({ page, request }) => {
        await waitForDemoTab(request);
        await login(page);
    });

    test("a sync change is saved, and typed details stay meanwhile", async ({ page }) => {
        await page.goto(`/tab/${TAB_ID}/edit/info`);
        const title = page.getByLabel("Title"), before = await title.inputValue();
        await title.fill("Not saved yet");
        const video = page.locator(".youtube-item").first(), start = video.getByLabel("The first bar starts at");
        await expect(video.getByRole("button", { name: "Save" })).toHaveCount(0);
        await start.fill("1.5");
        await start.press("Tab");
        await video.getByRole("button", { name: "Save" }).click();
        await expect(video.getByRole("button", { name: "Save" })).toHaveCount(0);
        await expect(title).toHaveValue("Not saved yet");

        await page.reload();
        await expect(start).toHaveValue("1.5");
        await expect(title).toHaveValue(before);
        await start.fill("0");
        await start.press("Tab");
        await video.getByRole("button", { name: "Save" }).click();
        await expect(video.getByRole("button", { name: "Save" })).toHaveCount(0);
    });

    test("a file of another kind is refused", async ({ page }) => {
        await page.goto(`/tab/${TAB_ID}/edit/audio`);
        await expect(page.getByRole("heading", { name: "Recordings to play along with" })).toBeInViewport();
        await page.getByLabel("Add an audio file").setInputFiles({ name: "words.txt", mimeType: "text/plain", buffer: Buffer.from("words") });
        await expect(page.getByRole("alert")).toContainText("can't be used");
    });

    test("on a phone, every player button can be reached", async ({ page }) => {
        await page.setViewportSize({ width: 375, height: 812 });
        await openTab(page, "synth");
        await expect(page.getByRole("button", { name: "Play" })).toBeInViewport({ ratio: 1 });
        await expect(page.getByRole("button", { name: "Metronome" })).toBeHidden();
        await page.getByRole("button", { name: "More" }).click();
        for (const name of ["Loop", "Count in", "Metronome"]) {
            await expect(page.getByRole("button", { name })).toBeInViewport({ ratio: 1 });
        }
        await expect(page.getByLabel("Speed in percent")).toBeInViewport({ ratio: 1 });
    });
});
