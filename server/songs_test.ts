import assert from "node:assert/strict";

Deno.env.set("DATA_DIR", Deno.env.get("DATA_DIR") ?? await Deno.makeTempDir());
const { createSong, deleteSong, getSongFile, listSongs, pairUp, sameSong, songDir, updateSong } = await import("./songs.ts");
const { toUser } = await import("./oidc.ts");

Deno.test("songs are plain files that can be added, changed and removed", async () => {
    const text = "{title: Zkouška: / test}\n{artist: Nikdo}\n\n[Am]la";
    const id = await createSong(text), second = await createSong(text);
    assert.notEqual(id, second);
    assert.ok((await Deno.stat(`${songDir}/${id}.cho`)).isFile);
    await updateSong(id, text + "\n[C]da");
    assert.match((await getSongFile(id)).content, /\[C\]da\n$/);
    assert.equal((await listSongs()).find((s) => s.id === id)?.key, "Am");
    await deleteSong(id);
    await assert.rejects(getSongFile(id), /Song not found/);
    assert.ok([...Deno.readDirSync(`${songDir}/deleted`)].some((f) => f.name.startsWith(id)));
    await deleteSong(second);
});

Deno.test("a song's video also belongs to its tab", async () => {
    const { removeSongVideo, videosOf } = await import("./library.ts");
    const id = await createSong("{title: Video}\n{x_youtube: https://youtu.be/M7lc1UVf-VE}\n\n[Am]la");
    const synced = [{ videoID: "M7lc1UVf-VE", syncMethod: "simple" as const, simpleSync: 1500, advancedSync: "" }];
    assert.deepEqual((await videosOf([], id)).map((v) => v.videoID), ["M7lc1UVf-VE"]);
    assert.equal(await videosOf(synced, id), synced);
    assert.deepEqual(await videosOf([]), []);
    await removeSongVideo(id, "aaaaaaaaaaa");
    assert.equal((await videosOf([], id)).length, 1);
    await removeSongVideo(id, "M7lc1UVf-VE");
    assert.equal((await videosOf([], id)).length, 0);
    await deleteSong(id);
});

Deno.test("bad names and empty songs are refused", async () => {
    for (const id of ["../x", "a/b", "..", "a\0b"]) {
        await assert.rejects(getSongFile(id), Error, id);
    }
    await assert.rejects(createSong("  "), /empty/);
    await assert.rejects(createSong("[Am]la"), /needs a title/);
    const long = await createSong(`{title: ${"ž".repeat(400)}}`);
    await deleteSong(long);
});

Deno.test("files without a title line are listed under their name", async () => {
    await Deno.writeTextFile(`${songDir}/Old one.cho`, "[H]la");
    const song = (await listSongs()).find((s) => s.id === "Old one");
    assert.deepEqual([song?.title, song?.key], ["Old one", "B"]);
    await Deno.remove(`${songDir}/Old one.cho`);
});

Deno.test("links the same song in both lists", () => {
    const list = [{ title: "Zkouska", artist: "Nikdo" }, { title: "Other", artist: "Nikdo" }];
    assert.equal(sameSong({ title: "Zkouška (v2)", artist: "NIKDO" }, list), list[0]);
    assert.equal(sameSong({ title: "Zkouska", artist: "Somebody" }, list), undefined);
});

Deno.test("sign-in lets in only the allowed groups", () => {
    const profile = { sub: "1", email: "a@example.com", preferred_username: "a", groups: ["music"] };
    assert.equal(toUser(profile, ["music"])?.name, "a");
    assert.equal(toUser(profile, [])?.id, "1");
    assert.equal(toUser(profile, ["admins"]), null);
    assert.equal(toUser({ ...profile, email: undefined }, []), null);
});

Deno.test("the list holds chords and tabs once each", () => {
    const songs = [{ title: "Both", artist: "A" }, { title: "Only chords", artist: "A" }];
    const text = { title: "Both", artist: "A", source: "text" }, uploaded = { title: "Both", artist: "A" }, alone = { title: "Only tab", artist: "B" };
    assert.deepEqual(pairUp(songs, [text, uploaded, alone]), [
        { song: songs[0], tab: uploaded },
        { song: songs[1], tab: undefined },
        { tab: text },
        { tab: alone },
    ]);
});

Deno.test("pairs a song with an entry that lacks the artist", () => {
    const list = [{ title: "Zkouska", artist: "" }, { title: "Zkouska", artist: "Nekdo" }];
    assert.equal(sameSong({ title: "Zkouška", artist: "Nikdo" }, list), list[0]);
    assert.equal(sameSong({ title: "Zkouška", artist: "Někdo" }, list), list[1]);
});
