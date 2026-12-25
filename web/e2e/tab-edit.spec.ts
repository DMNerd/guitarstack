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

    test("a damaged tab file is refused in plain words, and the tab stays", async ({ page }) => {
        test.info().annotations.push({ type: "expect-errors" });
        const damaged = { name: "damaged.gp5", mimeType: "application/octet-stream", buffer: Buffer.from("not a tab") };
        const said = page.getByText("This file can't be read. It may be damaged, or not a Guitar Pro or MusicXML file.");
        const sent: string[] = [];
        page.on("request", (r) => r.method() === "POST" && sent.push(r.url()));

        await page.goto("/new-tab");
        await page.getByLabel("Choose files").setInputFiles(damaged);
        await expect(said).toBeVisible();
        await expect(page).toHaveURL("/new-tab");

        await page.goto(`/tab/${TAB_ID}/edit/tab-file`);
        page.on("dialog", (d) => d.accept());
        await page.getByLabel("Replace the file").setInputFiles(damaged);
        await expect(said).toBeVisible();
        expect(sent.filter((url) => /replace|new-tab/.test(url))).toEqual([]);
    });

    test("a tab that can't be loaded says so", async ({ page }) => {
        test.info().annotations.push({ type: "expect-errors" });
        await page.goto("/tab/999999/edit/info");
        await expect(page.getByRole("alert")).toHaveText("Tab not found");
        await page.getByRole("link", { name: "Back to the songs" }).click();
        await expect(page).toHaveURL("/songs");
    });

    test("an app that is still open after an update loads the new one", async ({ page }) => {
        test.info().annotations.push({ type: "expect-errors" });
        // The file of the older version is gone, and the server answers with the page instead
        let updated = false;
        await page.route(/\/assets\/TabNew-.*\.js/, (route) => updated ? route.continue() : route.fulfill({ contentType: "text/html", body: "<!DOCTYPE html>" }));
        page.on("request", (r) => updated ||= r.isNavigationRequest() && r.url().endsWith("/new-tab"));
        await page.getByRole("link", { name: "Upload tabs" }).click();
        await expect(page.getByRole("heading", { name: "Upload tabs" })).toBeVisible();
        expect(updated).toBe(true);
    });

    test("on a phone, a long track list can be closed", async ({ page }) => {
        // Low, so that the tracks of the demo tab don't fit
        await page.setViewportSize({ width: 375, height: 360 });
        await openTab(page, "synth");
        await page.getByRole("button", { name: "More" }).click();
        await page.locator(".track-selector button").first().click();
        await expect(page.locator(".track-list")).toBeInViewport({ ratio: 1 });
        await page.getByRole("button", { name: "Close" }).click();
        await expect(page.locator(".track-list")).toHaveCount(0);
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
