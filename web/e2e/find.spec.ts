import { expect, test } from "./fixtures.ts";
import { login, waitForDemoTab } from "./helpers.ts";

test.describe("find", () => {
    for (
        const [freetar, name, url] of [
            [null, "Ultimate Guitar", "https://www.ultimate-guitar.com/search.php?search_type=title&value=amazing+grace"],
            ["https://freetar.test", "Freetar", "https://freetar.test/search?search_term=amazing+grace"],
        ] as const
    ) {
        test(`the main search opens ${name} in a new tab`, async ({ page, context, request }) => {
            await waitForDemoTab(request);
            await login(page);
            await page.route("**/api/find/options", (route) => route.fulfill({ json: { ok: true, freetar } }));
            // Nothing is sent to the site itself
            await context.route(/ultimate-guitar\.com|freetar\.test/, (route) => route.fulfill({ contentType: "text/html", body: "" }));
            await page.goto("/");

            await expect(page.getByRole("button", { name })).toBeVisible();
            await page.getByLabel("Song or artist").fill("amazing grace");
            const opened = context.waitForEvent("page");
            await page.getByLabel("Song or artist").press("Enter");
            await expect(await opened).toHaveURL(url);
        });
    }

    test("a song handed over by Freetar is saved to Songs", async ({ page, request }) => {
        await waitForDemoTab(request);
        await login(page);
        const song = "Title: Handed Over\nArtist: Traditional\nCapo: 2\n\n[Verse 1]\nG        C\nla la la la la";
        await page.goto(`/songs/new#text=${encodeURIComponent(song)}`);
        await expect(page.getByLabel("Title")).toHaveValue("Handed Over");
        await page.getByRole("button", { name: "Save to Songs" }).click();
        await expect(page.getByRole("heading", { name: "Handed Over" })).toBeVisible();
        await expect(page.locator(".chord", { hasText: "C" })).toBeVisible();
    });
});
