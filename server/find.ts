// Finds songs on two Czech songbook sites: Akordy (akordy.kytary.cz) and Velký zpěvník
// (velkyzpevnik.cz). Both have English songs too. Their terms allow normal, non-commercial use
// and Akordy's rule out collecting its database, so nothing here follows links or fetches
// ahead: one search or one song is asked for when a person asks for it.
//
// Ultimate Guitar and Songsterr are not here on purpose. They do not let programs read their
// tabs, so people open them in their browser and paste a song (shared/paste.ts).
import * as cheerio from "cheerio";
import { appVersion } from "./util.ts";
import { fromGerman, isChord, textToChordPro } from "../shared/chordpro.ts";

export type Site = "akordy" | "velky";
const SITES: Record<Site, { name: string; url: string; path: RegExp }> = {
    akordy: { name: "Akordy", url: "https://akordy.kytary.cz", path: /^song\/[a-z0-9-]{1,200}$/ },
    velky: { name: "Velký zpěvník", url: "https://www.velkyzpevnik.cz", path: /^[a-z0-9-]{1,150}\/[a-z0-9-]{1,200}$/ },
};
const HOUR = 3600_000;

export interface FindResult {
    site: Site;
    /** Address of the song on its site. */
    path: string;
    title: string;
    artist: string;
    version: number;
}
export interface FoundSong extends FindResult {
    source: string;
    chordPro: string;
}

const cache = new Map<string, { until: number; value: Promise<unknown> }>();

/** Keeps answers for an hour, so opening a song again does not ask the site again. */
function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
    const hit = cache.get(key);
    if (hit && hit.until > Date.now()) {
        return hit.value as Promise<T>;
    }
    const value = load();
    cache.set(key, { until: Date.now() + HOUR, value });
    value.catch(() => cache.delete(key));
    if (cache.size > 300) {
        cache.delete(cache.keys().next().value!);
    }
    return value;
}

/** Fetches a page. Returns null when the site says that it does not exist. */
async function load(site: Site, path: string): Promise<string | null> {
    const { name, url } = SITES[site];
    let res: Response;
    try {
        res = await fetch(`${url}/${path}`, { signal: AbortSignal.timeout(13_000), headers: { "User-Agent": `Guitarstack/${appVersion}` } });
    } catch {
        throw new Error(`${name} can't be reached right now. Try again in a moment.`);
    }
    if (!res.ok) {
        await res.body?.cancel();
        if (res.status === 404) {
            return null;
        }
        throw new Error(`${name} answered with error ${res.status}. Try again in a moment.`);
    }
    return await res.text();
}

const SECTIONS: Record<string, string> = { verse: "Verse", chorus: "Chorus", bridge: "Bridge", intro: "Intro", interlude: "Interlude", ending: "Ending", tab: "Tab" };
const clean = (text: string) => text.replace(/\s+/g, " ").trim();

export function readAkordyResults(html: string): FindResult[] {
    const $ = cheerio.load(html);
    const all = $("a.song-card[href^='/song/']").toArray();
    // Songs that only contain the words somewhere in their lyrics matter when no title or artist fits
    const named = all.filter((a) => !$(a).hasClass("lyrics-hit"));
    return (named.length ? named : all).slice(0, 100).map((a) => {
        const name = $(a).find(".song-card-name"), version = name.find(".version-label").text();
        name.find(".version-label").remove();
        return {
            site: "akordy" as const,
            path: $(a).attr("href")!.slice(1),
            title: clean(name.text()),
            artist: clean($(a).find(".song-card-author").text()),
            version: Number(/\d+/.exec(version)?.[0]) || 1,
        };
    }).filter((x) => x.title);
}

export function readAkordySong(path: string, html: string): FoundSong {
    const $ = cheerio.load(html);
    const heading = $("h1.sheet-title").first();
    const version = Number(/\d+/.exec(heading.find(".version-label").text())?.[0]) || 1;
    heading.find(".version-label").remove();
    const title = clean(heading.text());
    let artist = "";
    $("script[type='application/ld+json']").each((_, el) => {
        const data = JSON.parse($(el).text());
        if (data["@type"] === "BreadcrumbList") {
            artist = data.itemListElement.at(-2)?.name ?? "";
        }
    });

    const body: string[] = [];
    $("#sheet-content .scs-section").each((_, section) => {
        const type = $(section).attr("data-type") ?? "verse";
        const env = ["chorus", "bridge", "tab"].includes(type) ? type : "verse";
        const rows = $(section).children("div").toArray();
        const lines = (rows.length
            ? rows.map((row) => {
                const chords: string[] = [];
                $(row).find(".scs-chord").each((_, el) => {
                    chords.push(fromGerman(clean($(el).text())));
                    $(el).replaceWith("\uFFFC");
                });
                return $(row).text().replaceAll("[", "(").replaceAll("]", ")").replace(/\uFFFC/g, () => `[${chords.shift()}]`);
            })
            : $(section).text().split("\n")).map((l) => l.replace(/\n/g, " ").trimEnd());
        body.push(`{start_of_${env}: ${SECTIONS[type] ?? "Verse"}}`, ...lines, `{end_of_${env}}`, "");
    });
    if (!title || !body.length) {
        throw new Error("Akordy sent a page without chords. Pick another version.");
    }
    const source = `${SITES.akordy.url}/${path}`;
    const head = textToChordPro("", { title, artist, source }).trimEnd();
    return { site: "akordy", path, source, title, artist, version, chordPro: `${head}\n\n${body.join("\n").trim()}\n` };
}

/** Turns "1." and "R:" at the start of a line into sections and moves the words to the left edge. */
export function readVelkySong(path: string, html: string): FoundSong {
    const $ = cheerio.load(html), article = $("article.song").first();
    const title = clean(article.find("h1").first().text()), artist = clean(article.find("h3 a").first().text());
    const lines = $("#chordbox").text().replace(/\r\n?/g, "\n").split("\n").map((l) => l.trimEnd());
    if (!title || !lines.some(Boolean)) {
        throw new Error("Velký zpěvník sent a page without a song. Pick another version.");
    }
    const blocks: { name: string; lines: string[] }[] = [{ name: "", lines: [] }];
    lines.forEach((line) => {
        const mark = /^\s*(?:(\d{1,2})\.|(R|Ref)\s?\d?\s?[:.])(?=\s|$)/.exec(line);
        if (!mark) {
            blocks.at(-1)!.lines.push(line);
            return;
        }
        // The chords of this line stand above it, so they belong to the new section
        const last = blocks.at(-1)!.lines, above = last.at(-1) ?? "";
        const chords = above.trim() !== "" && above.trim().split(/\s+/).every(isChord) ? [last.pop()!] : [];
        blocks.push({ name: mark[1] ? `Verse ${mark[1]}` : "Chorus", lines: [...chords, " ".repeat(mark[0].length) + line.slice(mark[0].length)] });
    });
    const text = blocks.filter((b) => b.lines.some((l) => l.trim())).flatMap((b) => {
        const edge = Math.min(...b.lines.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length));
        return [...(b.name ? [`[${b.name}]`] : []), ...b.lines.map((l) => l.slice(edge)), ""];
    }).join("\n");
    const source = `${SITES.velky.url}/${path}`;
    const chordPro = textToChordPro(text, { title, artist, source }).replace(/\[([^\]*]+)\]/g, (_, chord) => `[${fromGerman(chord)}]`);
    return { site: "velky", path, source, title, artist, version: 1, chordPro };
}

export function readVelkyResults(json: string): FindResult[] {
    const rows = JSON.parse(json) as { type: string; name: string; interpret?: string; url: string }[];
    return rows.filter((x) => x.type === "song" && SITES.velky.path.test(x.url.slice(1))).map((x) => ({
        site: "velky" as const,
        path: x.url.slice(1),
        title: x.name,
        // "Mládek, Ivan" and "Ivan Mládek" are both used
        artist: (x.interpret ?? "").replace(/^([^,]+), ([^,]+)$/, "$2 $1"),
        version: Number(/-(\d+)$/.exec(x.url)?.[1] ?? 0) + 1,
    }));
}

export interface Found {
    results: FindResult[];
    /** Sites that gave no answer, in words for the person searching. */
    problems: string[];
}

/** Asks both sites at once. One that fails does not hold back the other. */
export async function search(query: string): Promise<Found> {
    const answers = await Promise.allSettled([
        cached(`akordy search ${query}`, async () => readAkordyResults(await load("akordy", `songs?${new URLSearchParams({ query })}`) ?? "")),
        cached(`velky search ${query}`, async () => readVelkyResults(await load("velky", `?${new URLSearchParams({ q: query, do: "typeaheadSongInterpret" })}`) ?? "[]")),
    ]);
    return {
        results: answers.flatMap((a) => a.status === "fulfilled" ? a.value : []),
        problems: answers.flatMap((a) => a.status === "rejected" ? [a.reason instanceof Error ? a.reason.message : String(a.reason)] : []),
    };
}

export function checkSong(site: string, path: string): Site {
    if (!Object.hasOwn(SITES, site) || !SITES[site as Site].path.test(path)) {
        throw new Error("This is not a song address.");
    }
    return site as Site;
}

export function getSong(from: string, path: string): Promise<FoundSong> {
    const site = checkSong(from, path);
    return cached(`${site} song ${path}`, async () => {
        const html = await load(site, path);
        if (html === null) {
            throw new Error(`${SITES[site].name} no longer has this version. Pick another one.`);
        }
        return site === "akordy" ? readAkordySong(path, html) : readVelkySong(path, html);
    });
}
