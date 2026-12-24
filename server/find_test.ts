import assert from "node:assert/strict";
import { parseChordPro } from "../shared/chordpro.ts";
import { checkSong, readAkordyResults, readAkordySong, readVelkyResults, readVelkySong } from "./find.ts";

const card = (path: string, title: string, more = "") =>
    `<a href="/song/${path}" class="song-card${more}"><span class="song-card-name">${title}</span> <span class="song-card-author"> Nikdo </span></a>`;

Deno.test("Akordy matches in the lyrics only show when nothing else fits", () => {
    const hit = card("b-2", 'Druhá <span class="version-label">(v2)</span>', " lyrics-hit");
    assert.deepEqual(readAkordyResults(card("a", "První") + hit).map((r) => r.title), ["První"]);
    assert.deepEqual(readAkordyResults(hit).map((r) => [r.path, r.title, r.artist, r.version]), [["song/b-2", "Druhá", "Nikdo", 2]]);
});

Deno.test("an Akordy song gets international note names", () => {
    const chord = (html: string) => `<span class="scs-chord"><span class="scs-chord-label">${html}</span></span>`;
    const song = readAkordySong(
        "song/test",
        `<h1 class="sheet-title"> Zkouška </h1><script type="application/ld+json">{"@type":"BreadcrumbList","itemListElement":[{"name":"Domů"},{"name":"Nikdo"},{"name":"Zkouška"}]}</script>
        <div id="sheet-content"><div class="scs-section" data-type="chorus"><div>${chord("<span>H</span>")}La ${chord("<span>B</span><span>maj7</span>/<span>D</span>")}la [x]</div></div></div>`,
    );
    const sheet = parseChordPro(song.chordPro);
    assert.deepEqual([sheet.title, sheet.artist, sheet.source], ["Zkouška", "Nikdo", "https://akordy.kytary.cz/song/test"]);
    assert.match(song.chordPro, /\{start_of_chorus: Chorus\}\n\[B\]La \[Bbmaj7\/D\]la \(x\)\n\{end_of_chorus\}/);
});

Deno.test("a Velký zpěvník song gets sections and international note names", () => {
    const c = (name: string) => `<span class='chord' data-chord="${name}">${name}</span>`;
    const page = `<article class="song"><h1>Zkouška</h1><h3><a href="/nikdo">Nikdo</a> / Autor</h3><pre id="chordbox">   ${c("Ami")}\n1. La la la \n   dál\n   ${c("H")}  ${
        c("B")
    }\nR: Refrén [zpívá] \nR: 2x\n</pre></article>`;
    const song = readVelkySong("nikdo/zkouska-1", page);
    assert.deepEqual([song.title, song.artist, song.source], ["Zkouška", "Nikdo", "https://www.velkyzpevnik.cz/nikdo/zkouska-1"]);
    assert.match(song.chordPro, /\{start_of_verse: Verse 1\}\n\[Ami\]La la la\ndál\n\{end_of_verse\}/);
    assert.match(song.chordPro, /\{start_of_chorus: Chorus\}\n\[B\]Ref\[Bb\]rén \(zpívá\)\n\{end_of_chorus\}/);
    assert.throws(() => readVelkySong("a/b", "<h1>404</h1>"), /without a song/);
});

Deno.test("Velký zpěvník results leave out artists", () => {
    const rows = [{ type: "interpret", name: "Nikdo", url: "/nikdo" }, { type: "song", name: "Test", interpret: "Novák, Jan", url: "/novak-jan/test-1" }, {
        type: "song",
        name: "Bad",
        url: "//evil.example/x",
    }];
    assert.deepEqual(readVelkyResults(JSON.stringify(rows)), [{ site: "velky", path: "novak-jan/test-1", title: "Test", artist: "Jan Novák", version: 2 }]);
});

Deno.test("only song addresses are fetched", () => {
    assert.equal(checkSong("akordy", "song/ticha-noc"), "akordy");
    assert.equal(checkSong("velky", "nikdo/test-1"), "velky");
    for (const [site, path] of [["akordy", ""], ["akordy", "my/x"], ["akordy", "song/x?do=y"], ["velky", "../admin"], ["velky", "admin"], ["constructor", "a/b"], ["evil.example", "a/b"]]) {
        assert.throws(() => checkSong(site, path), /not a song address/, `${site} ${path}`);
    }
});
