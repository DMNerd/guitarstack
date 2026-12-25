import assert from "node:assert/strict";
import { changedSince, hasNews, newest, readSettings } from "./song-settings.ts";

Deno.test("each setting comes from where it was picked last", () => {
    const phone = { key: { value: 2, at: 10 }, speed: { value: 5, at: 30 }, shapes: { G: { value: "3 2 0 0 0 3", at: 10 }, C: { value: "x 3 2 0 1 0", at: 5 } } };
    const laptop = { key: { value: 0, at: 20 }, shapes: { G: { value: "3 5 5 4 3 3", at: 20 } } };
    const both = { key: { value: 0, at: 20 }, speed: { value: 5, at: 30 }, shapes: { G: { value: "3 5 5 4 3 3", at: 20 }, C: { value: "x 3 2 0 1 0", at: 5 } } };
    assert.deepEqual(newest(phone, laptop), both);
    assert.deepEqual(newest(laptop, phone), both);
    assert.deepEqual(newest({}, {}), {});
    // As old as each other: the first one, which is the one on the server
    assert.deepEqual(newest({ key: { value: 1, at: 1 } }, { key: { value: 2, at: 1 } }), { key: { value: 1, at: 1 } });
    assert.deepEqual([hasNews(phone, laptop), hasNews(both, both), hasNews(laptop, both), hasNews(both, {})], [true, false, false, true]);
    assert.deepEqual(changedSince(both, phone), laptop);
});

Deno.test("settings that make no sense are left out", () => {
    const at = 5;
    assert.deepEqual(readSettings({ key: { value: 12, at }, speed: { value: 99, at }, shapes: { G: { value: "<b>", at }, H: { value: "0", at }, C: { value: "x 3 2 0 1 0", at } }, more: 1 }), {
        shapes: { C: { value: "x 3 2 0 1 0", at } },
    });
    for (const bad of [null, undefined, "x", 3, [], { key: 2 }, { key: { value: 2 } }, { key: { value: 2, at: "5" } }, { shapes: "G" }]) {
        assert.deepEqual(readSettings(bad), {});
    }
    // A clock that runs ahead must not win forever
    assert.deepEqual(readSettings({ key: { value: 2, at: 999 } }, 100), { key: { value: 2, at: 100 } });
});
