import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { ADMIN_EMAIL, ADMIN_PASSWORD, login, waitForDemoTab } from "./helpers.ts";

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
            await page.goto("/find");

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
        await page.getByRole("button", { name: "Save", exact: true }).click();
        await expect(page.getByRole("heading", { name: "Handed Over" })).toBeVisible();
        await expect(page.locator(".chord", { hasText: "C" })).toBeVisible();
    });

    const staff = "e|--0-1-3-0-|\nB|--1-----1-|\nG|--0-----0-|\nD|--2-----2-|\nA|--3-----3-|\nE|----------|";
    const chords = "[Verse 1]\nG        C\nla la la la la";

    async function paste(page: Page, title: string, song: string) {
        await page.goto(`/songs/new#text=${encodeURIComponent(`Title: ${title}\nArtist: Traditional\n\n${song}`)}`);
        await expect(page.getByLabel("Title")).toHaveValue(title);
        await page.getByRole("button", { name: "Save", exact: true }).click();
    }

    async function switchBothWays(page: Page, title: string) {
        const parts = page.getByRole("navigation", { name: "Parts of this song" });
        await parts.getByRole("link", { name: "Tab" }).click();
        await expect(page).toHaveURL(/\/tab\/\d+$/);
        await expect(page.getByRole("heading", { name: title })).toBeVisible();
        await expect(parts.getByRole("link", { name: "Tab" })).toHaveAttribute("aria-current", "page");
        await parts.getByRole("link", { name: "Chords" }).click();
        await expect(page.locator(".chord", { hasText: "C" }).first()).toBeVisible();
    }

    test("a song with chords and a tab has both", async ({ page, request }) => {
        await waitForDemoTab(request);
        await login(page);
        await paste(page, "Both At Once", `[Intro]\n${staff}\n\n${chords}`);
        await switchBothWays(page, "Both At Once");
    });

    test("chords and tab saved one after the other belong together", async ({ page, request }) => {
        await waitForDemoTab(request);
        await login(page);
        await paste(page, "Saved Apart", staff);
        await expect(page).toHaveURL(/\/tab\/\d+$/);
        await paste(page, "Saved Apart", chords);
        await switchBothWays(page, "Saved Apart");
    });

    test("a video added to the chords is there for the tab too", async ({ page, request }) => {
        await waitForDemoTab(request);
        await login(page);
        await page.route(/youtube(-nocookie)?\.com/, (route) => route.fulfill({ contentType: "text/html", body: "" }));
        await paste(page, "With Video", `[Intro]\n${staff}\n\n${chords}`);
        await page.getByRole("button", { name: "Add a video" }).click();
        await expect(page.getByRole("link", { name: "Search YouTube" })).toHaveAttribute("href", "https://www.youtube.com/results?search_query=Traditional+With+Video");
        await page.getByLabel("YouTube link").fill("https://example.com/watch?v=M7lc1UVf-VE");
        await page.getByRole("button", { name: "Save", exact: true }).click();
        await expect(page.getByRole("alert")).toHaveText("This is not a link to a YouTube video.");
        await page.getByLabel("YouTube link").fill("https://youtu.be/M7lc1UVf-VE?si=x");
        await page.getByRole("button", { name: "Save", exact: true }).click();
        await expect(page.getByTitle("YouTube video")).toHaveAttribute("src", /embed\/M7lc1UVf-VE/);

        await page.getByRole("navigation", { name: "Parts of this song" }).getByRole("link", { name: "Tab" }).click();
        await page.getByRole("button", { name: "Audio" }).click();
        await expect(page.getByRole("button", { name: "Youtube: M7lc1UVf-VE" })).toBeVisible();

        await paste(page, "Without Video", chords);
        await expect(page.getByRole("button", { name: "Add a video" })).toBeVisible();
    });

    test("a song handed over survives the login", async ({ page, request }) => {
        await waitForDemoTab(request);
        await page.goto(`/songs/new#text=${encodeURIComponent("Title: Before Login\nArtist: Traditional\n\nG        C\nla la la la la")}`);
        await expect(page).toHaveURL("/login?next=/songs/new");
        await page.getByLabel("Email").fill(ADMIN_EMAIL);
        await page.getByLabel("Password").fill(ADMIN_PASSWORD);
        await page.getByRole("button", { name: "Log in", exact: true }).click();
        await expect(page.getByLabel("Title")).toHaveValue("Before Login");
    });

    test("the key can be picked, stepped and put back", async ({ page, request }) => {
        await waitForDemoTab(request);
        await login(page);
        await paste(page, "Any Key", chords);
        const key = page.locator("#song-key"), first = page.locator(".chord").first();
        await expect(key.locator("option")).toHaveCount(12);
        await key.selectOption("A");
        await expect(first).toHaveText(/^A\s*$/);
        await page.getByRole("button", { name: "Key up" }).click();
        await expect(first).toHaveText(/^Bb\s*$/);
        await page.reload();
        await expect(first).toHaveText(/^Bb\s*$/);
        await page.getByRole("button", { name: "Back to G" }).click();
        await expect(first).toHaveText(/^G\s*$/);
        await page.getByRole("button", { name: "Key down" }).click();
        await expect(first).toHaveText(/^(F#|Gb)\s*$/);
    });
});
