import { expect, test } from "./fixtures.ts";
import type { Page } from "./fixtures.ts";
import { login, TAB_ID, waitForDemoTab } from "./helpers.ts";

test.describe("set lists", () => {
    let ids: string[] = [], setId = "";
    const titles = ["Set opener", "Set middle", "Set closer"];
    const rows = (page: Page) => page.locator(".song-side ol .title");
    const heading = (page: Page) => page.locator(".song-side h1");

    const make = async (page: Page, songs: { songId?: string; tabId?: string }[]) => {
        setId = (await (await page.request.post("/api/set-lists", { data: { name: "Friday", songs } })).json()).id;
        await page.goto(`/set-lists/${setId}`);
    };

    test.beforeEach(async ({ page, request }) => {
        await waitForDemoTab(request);
        await login(page);
        ids = [];
        for (const title of titles) {
            const res = await page.request.post("/api/songs", { data: { content: `{title: ${title}}\n{artist: Nobody}\n\n[C]Words of ${title}` } });
            ids.push((await res.json()).id);
        }
    });
    test.afterEach(async ({ page }) => {
        const { setLists } = await (await page.request.get("/api/library")).json();
        for (const { id } of setLists) {
            await page.request.delete(`/api/set-lists/${id}`);
        }
        for (const id of ids) {
            await page.request.delete(`/api/song/${encodeURIComponent(id)}`);
        }
    });

    test("make one, put songs in order, rename it and delete it", async ({ page }) => {
        await page.getByRole("link", { name: "Set lists" }).click();
        await page.getByLabel("New set list").fill("Friday");
        await page.getByRole("button", { name: "Create" }).click();
        await expect(heading(page)).toHaveText("Friday");
        for (const title of titles) {
            await page.getByLabel("Search your songs").fill(title);
            await page.getByRole("button", { name: `Add ${title}` }).click();
        }
        await expect(rows(page)).toHaveText(titles);
        await expect(page.getByText("Set closer was added as number 3.")).toBeAttached();

        await page.getByRole("button", { name: "Move up: Set closer" }).click();
        // The focus stays with the song
        await expect(page.getByRole("button", { name: "Move up: Set closer" })).toBeFocused();
        await page.keyboard.press("Enter");
        await expect(rows(page)).toHaveText(["Set closer", "Set opener", "Set middle"]);
        await page.getByRole("button", { name: "Take out: Set opener" }).click();
        const saved = page.waitForResponse((r) => r.url().includes("/api/set-lists/") && r.ok());
        await page.getByLabel("Name", { exact: true }).fill("Saturday");
        await page.getByLabel("Name", { exact: true }).press("Enter");
        await saved;
        await page.waitForLoadState("networkidle");
        await page.reload();
        await expect(heading(page)).toHaveText("Saturday");
        await expect(rows(page)).toHaveText(["Set closer", "Set middle"]);

        await page.getByRole("button", { name: "Edit" }).click();
        page.once("dialog", (d) => d.accept());
        await page.getByRole("button", { name: "Delete this set list" }).click();
        await expect(page).toHaveURL("/set-lists");
        await expect(page.getByRole("link", { name: /Saturday/ })).toHaveCount(0);
        expect((await page.request.get(`/api/song/${encodeURIComponent(ids[0])}`)).ok()).toBe(true);
    });

    test("drag a song to another place", async ({ page }) => {
        await make(page, ids.map((songId) => ({ songId })));
        await page.getByRole("button", { name: "Edit" }).click();
        const box = async (n: number) => (await page.locator(".handle").nth(n).boundingBox())!;
        const first = await box(0), last = await box(2);
        await page.mouse.move(first.x + 10, first.y + 20);
        await page.mouse.down();
        await page.mouse.move(first.x + 10, last.y + last.height - 4, { steps: 8 });
        const saved = page.waitForResponse((r) => r.url().endsWith(setId) && r.ok());
        await page.mouse.up();
        await saved;
        await expect(rows(page)).toHaveText(["Set middle", "Set closer", "Set opener"]);
        await page.reload();
        await expect(rows(page)).toHaveText(["Set middle", "Set closer", "Set opener"]);
    });

    test("play from one song to the next, through a tab too", async ({ page }) => {
        await make(page, [{ songId: ids[0] }, { tabId: TAB_ID }, { songId: ids[2] }]);
        const nav = page.getByRole("navigation", { name: "Set list" });
        await page.getByRole("link", { name: "Start playing" }).click();
        await expect(page.getByText("Words of Set opener")).toBeVisible();
        await expect(nav).toContainText("1 of 3");
        await expect(nav.getByRole("link", { name: /^Previous/ })).toHaveCount(0);
        await nav.getByRole("link", { name: /^Next/ }).click();
        await expect(page).toHaveURL(new RegExp(`/tab/${TAB_ID}\\?set=`));
        await expect(nav).toContainText("2 of 3");
        await nav.getByRole("link", { name: "Next: Set closer" }).click();
        await expect(page.getByText("Words of Set closer")).toBeVisible();
        await expect(page.getByText("That was the last song in Friday.")).toBeVisible();
        await expect(nav.getByRole("button", { name: "Next" })).toBeDisabled();
        // Back leaves the songs, however many were played
        await page.goBack();
        await expect(page).toHaveURL(`/set-lists/${setId}`);
    });

    test("page-turning keys move through the songs, but not while a key is being picked", async ({ page }) => {
        await make(page, ids.map((songId) => ({ songId })));
        await page.getByRole("link", { name: "Start playing" }).click();
        await expect(heading(page)).toHaveText("Set opener");
        await expect(page.getByText("Words of")).toBeVisible();
        await page.keyboard.press("ArrowRight");
        await expect(heading(page)).toHaveText("Set middle");
        await expect(page.getByText("Words of")).toBeVisible();
        await page.getByRole("combobox", { name: "Key" }).focus();
        await page.keyboard.press("ArrowRight");
        await expect(heading(page)).toHaveText("Set middle");
        await page.getByRole("heading", { name: "Set middle" }).click();
        await page.keyboard.press("ArrowLeft");
        await expect(heading(page)).toHaveText("Set opener");
    });

    test("a song has its own key in a set list", async ({ page }) => {
        await make(page, [{ songId: ids[0] }, { songId: ids[1] }]);
        const key = page.getByRole("combobox", { name: "Key" }), inList = page.locator(".song-side ol .key"), only = page.getByText("Only in this set list");
        const sent = () => page.waitForResponse((r) => r.url().endsWith("/settings") && r.request().method() === "POST" && r.ok());
        const song = `/songs/${encodeURIComponent(ids[0])}`;
        await page.goto(song);
        let done = sent();
        await key.selectOption("G");
        await done;
        await page.goto(`/set-lists/${setId}`);
        await expect(inList).toHaveText(["G", "C"]);

        await page.getByRole("link", { name: "Start playing" }).click();
        await expect(key).toHaveValue("7");
        await expect(only).toHaveCount(0);
        done = sent();
        await key.selectOption("A");
        await done;
        await expect(only).toBeVisible();
        await expect(page.locator(".sheet .chord").first()).toHaveText("A");
        await page.goBack();
        await expect(inList).toHaveText(["A", "C"]);

        // Everywhere else the song stays as it was, and paper follows the set list
        await page.goto(song);
        await expect(key).toHaveValue("7");
        await expect(only).toHaveCount(0);
        await page.goto(`/print?set=${setId}`);
        await expect(page.locator(".song header").first()).toContainText("key A");
        await page.goto("/print");
        await expect(page.locator(".song").filter({ hasText: "Set opener" }).locator("header")).toContainText("key G");

        await page.goto(`${song}?set=${setId}`);
        await expect(key).toHaveValue("9");
        done = sent();
        await page.getByRole("button", { name: "Back to G" }).click();
        await done;
        await expect(only).toHaveCount(0);
        await page.reload();
        await expect(key).toHaveValue("7");
    });

    test("add an open song to a set list", async ({ page }) => {
        await make(page, [{ songId: ids[1] }]);
        await page.goto(`/songs/${encodeURIComponent(ids[0])}`);
        await page.getByRole("button", { name: "Add to a set list" }).click();
        await page.getByRole("checkbox", { name: "Friday" }).check();
        await page.getByLabel("New set list").fill("Lessons");
        await page.getByRole("button", { name: "Create" }).click();
        await expect(page.getByRole("checkbox", { name: "Lessons" })).toBeChecked();
        await page.getByRole("button", { name: "Done" }).click();
        await page.goto(`/set-lists/${setId}`);
        await expect(rows(page)).toHaveText(["Set middle", "Set opener"]);
    });

    test("a change made on another device isn't lost", async ({ page }) => {
        test.info().annotations.push({ type: "expect-errors" });
        await make(page, [{ songId: ids[0] }, { songId: ids[1] }]);
        await page.getByRole("button", { name: "Edit" }).click();
        await page.request.post(`/api/set-lists/${setId}/song`, { data: { song: { songId: ids[2] }, inside: true } });
        await page.getByRole("button", { name: "Move up: Set middle" }).click();
        await expect(page.getByRole("alert")).toContainText("changed on another device");
        await expect(rows(page)).toHaveText(titles);
    });

    test.describe("on a phone", () => {
        test.use({ hasTouch: true, viewport: { width: 390, height: 800 } });

        test("swipe to the next song and back", async ({ page }) => {
            await make(page, ids.map((songId) => ({ songId })));
            await page.getByRole("link", { name: "Start playing" }).click();
            await expect(page.getByText("Words of Set opener")).toBeVisible();
            const swipe = (from: number, to: number, down = 0) =>
                page.locator(".sheet").evaluate((el, [from, to, down]) => {
                    const at = (clientX: number, clientY: number) => ({ identifier: 1, clientX, clientY });
                    const send = (type: string, x: number, y: number) =>
                        el.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { touches: type === "touchend" ? [] : [at(x, y)], changedTouches: [at(x, y)] }));
                    send("touchstart", from, 300);
                    send("touchend", to, 300 + down);
                }, [from, to, down]);
            await swipe(300, 100);
            await expect(page.getByText("Words of Set middle")).toBeVisible();
            // Scrolling down at an angle is no swipe, nor is one from the edge, where phones go back
            await swipe(300, 200, 200);
            await swipe(5, 200);
            await expect(heading(page)).toHaveText("Set middle");
            await swipe(100, 300);
            await expect(page.getByText("Words of Set opener")).toBeVisible();
        });
    });
});
