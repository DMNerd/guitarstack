import { assertEquals, assertThrows } from "jsr:@std/assert@^1.0.17";
import { moved, readName, readSongs, songsOf } from "./set-lists.ts";

Deno.test("a set list takes only real songs, each once", () => {
    assertEquals(readSongs([{ songId: "a", tabId: "1" }, { tabId: "1" }, { songId: "a" }, {}, null, 5, { songId: 7 }, { songId: "b", extra: 1 }]), [{ songId: "a", tabId: "1" }, { songId: "b" }]);
    assertEquals(readSongs("no"), []);
    assertThrows(() => readSongs(Array.from({ length: 201 }, (_, n) => ({ songId: `s${n}` }))), Error, "200 songs");
});

Deno.test("a set list needs a name that isn't too long", () => {
    assertEquals(readName("  Friday \n evening "), "Friday evening");
    assertThrows(() => readName("  "), Error, "needs a name");
    assertThrows(() => readName(undefined), Error, "needs a name");
    assertThrows(() => readName("x".repeat(101)), Error, "too long");
});

Deno.test("the songs come in the order of the set list, as they are now", () => {
    const library = [{ songId: "a" }, { songId: "b", tabId: "2" }, { tabId: "3" }];
    assertEquals(songsOf({ songs: [{ tabId: "3" }, { songId: "gone" }, { songId: "b" }, { songId: "a", tabId: "9" }] }, library), [library[2], library[1], library[0]]);
    // Its chords were deleted, but the tab is still there
    assertEquals(songsOf({ songs: [{ songId: "gone", tabId: "3" }] }, library), [library[2]]);
    // Two entries that became one song
    assertEquals(songsOf({ songs: [{ songId: "b" }, { tabId: "2" }] }, library), [library[1]]);
});

Deno.test("a song moves to another place", () => {
    assertEquals(moved(["a", "b", "c"], 0, 2), ["b", "c", "a"]);
    assertEquals(moved(["a", "b", "c"], 2, 0), ["c", "a", "b"]);
    assertEquals(moved(["a", "b", "c"], 1, 9), ["a", "c", "b"]);
});
