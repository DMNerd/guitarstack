import assert from "node:assert/strict";
import { changedSince, hasNews, newest, readSettings, stepsIn } from "./song-settings.ts";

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

Deno.test("a set list can have its own key for a song", () => {
    const phone = { key: { value: 2, at: 10 }, setKeys: { friday: { value: 5, at: 10 }, lessons: { value: 0, at: 30 } } };
    const laptop = { setKeys: { friday: { value: null, at: 20 } } };
    assert.deepEqual([stepsIn(phone), stepsIn(phone, "friday"), stepsIn(phone, "lessons"), stepsIn(phone, "other"), stepsIn({}, "friday")], [2, 5, 0, 2, 0]);
    // Back to the usual key is a choice too, and the other set list keeps its own
    const both = newest(phone, laptop);
    assert.deepEqual(both, { key: phone.key, setKeys: { friday: laptop.setKeys.friday, lessons: phone.setKeys.lessons } });
    assert.equal(stepsIn(both, "friday"), 2);
    assert.deepEqual(changedSince(both, phone), laptop);
    assert.deepEqual([hasNews(laptop, phone), hasNews(both, both)], [true, false]);
    const at = 5;
    assert.deepEqual(readSettings({ setKeys: { a: { value: 3, at }, b: { value: null, at }, c: { value: 12, at }, "d e": { value: 1, at }, f: { at } } }), {
        setKeys: { a: { value: 3, at }, b: { value: null, at } },
    });
    // The newest ones stay when there are too many
    const many = readSettings({ setKeys: Object.fromEntries(Array.from({ length: 201 }, (_, i) => [`s${i}`, { value: 1, at: i + 1 }])) }).setKeys!;
    assert.deepEqual([Object.keys(many).length, "s0" in many, "s200" in many], [200, false, true]);
});
