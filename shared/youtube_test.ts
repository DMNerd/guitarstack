import assert from "node:assert/strict";
import { parseChordPro, setYoutube } from "./chordpro.ts";
import { youtubeID, youtubeSearch } from "./youtube.ts";

Deno.test("finds the video in every kind of YouTube link", () => {
    for (
        const link of [
            "https://www.youtube.com/watch?v=M7lc1UVf-VE",
            "https://www.youtube.com/watch?list=PL1&v=M7lc1UVf-VE&t=42s",
            "https://m.youtube.com/watch?v=M7lc1UVf-VE",
            "https://music.youtube.com/watch?v=M7lc1UVf-VE",
            "https://youtu.be/M7lc1UVf-VE?si=abc",
            "https://youtube.com/shorts/M7lc1UVf-VE",
            "https://www.youtube.com/live/M7lc1UVf-VE",
            "https://www.youtube-nocookie.com/embed/M7lc1UVf-VE",
            " youtu.be/M7lc1UVf-VE ",
        ]
    ) {
        assert.equal(youtubeID(link), "M7lc1UVf-VE", link);
    }
    for (const link of ["", "la la", "https://example.com/watch?v=M7lc1UVf-VE", "https://youtube.com.example.com/watch?v=M7lc1UVf-VE", "https://www.youtube.com/@someone", "https://youtu.be/short"]) {
        assert.equal(youtubeID(link), "", link);
    }
});

Deno.test("searches YouTube for the artist and the title", () => {
    assert.equal(youtubeSearch({ title: "Růže & trn", artist: "Nikdo" }), "https://www.youtube.com/results?search_query=Nikdo+R%C5%AF%C5%BEe+%26+trn");
    assert.equal(youtubeSearch({ title: "One", artist: "" }), "https://www.youtube.com/results?search_query=One");
});

Deno.test("keeps one video in the song file", () => {
    const song = "{title: One}\n{artist: Two}\n\n[Am]la\n";
    const first = setYoutube(song, "M7lc1UVf-VE"), second = setYoutube(first, "aaaaaaaaaaa");
    assert.equal(first, "{title: One}\n{x_youtube: https://www.youtube.com/watch?v=M7lc1UVf-VE}\n{artist: Two}\n\n[Am]la\n");
    assert.deepEqual([parseChordPro(first).youtube, parseChordPro(second).youtube], ["M7lc1UVf-VE", "aaaaaaaaaaa"]);
    assert.equal(setYoutube(second, ""), song);
});
