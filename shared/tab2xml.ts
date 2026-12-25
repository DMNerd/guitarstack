// deno-lint-ignore-file
// @ts-nocheck Plain string work, covered by tab2xml_test.ts
// Text tab -> MusicXML. Strings and frets are exact; timing is estimated from the spacing between the notes.
/** Instruments that are told by the names of their strings, or by what the song says. Banjos are tuned to open G. */
const OTHERS = {
    mandolin: { open: [55, 62, 69, 76], name: "Mandolin", program: 26 },
    ukulele: { open: [67, 60, 64, 69], name: "Ukulele", program: 25 },
    banjo: { open: [67, 50, 55, 59, 62], name: "Banjo", program: 106 },
};
const STD = { 4: [28, 33, 38, 43], 5: [23, 28, 33, 38, 43], 6: [40, 45, 50, 55, 59, 64], 7: [35, 40, 45, 50, 55, 59, 64], 8: [30, 35, 40, 45, 50, 55, 59, 64] };
const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11, H: 11 }, NAMES = [["C", 0], ["C", 1], ["D", 0], ["D", 1], ["E", 0], ["F", 0], ["F", 1], ["G", 0], ["G", 1], ["A", 0], ["A", 1], ["B", 0]];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const pc = (n) => {
    const m = /^([A-Ha-h])([#b]?)/.exec(n || "");
    return m ? (PC[m[1].toUpperCase()] + (m[2] === "#" ? 1 : m[2] === "b" ? 11 : 0)) % 12 : null;
};

function staffLine(l) {
    const m = /^\s*([A-Ha-h][#b]?)?\s*([|:\]{}]*)(.*)$/.exec(l.replace(/[–—−]/g, "-"));
    if (!m) return null;
    let body = m[3], label = m[1] || "";
    const end = Math.max(body.lastIndexOf("|"), body.lastIndexOf("-"));
    if (end < 5) return null;
    const tail = body.slice(end + 1);
    body = body.slice(0, end + 1);
    const dash = (body.match(/-/g) || []).length, bad = (body.match(/[^-|0-9xXhHpPbBrRsStTvVgG~\/\\()<>\[\]*.=^oO: ]/g) || []).length;
    if (dash < 4 || dash / body.length < 0.35 || bad / body.length > 0.08) return null;
    return { label, body, start: l.length - m[3].length - 0, tail };
}

/** Whether a line is one string of a text tab. Without a string name, a line of only dashes counts inside a tab only. */
export function isStaffLine(line: string, inTab = false): boolean {
    return /^\s*[a-gA-G][#b]?\s*[|:][-0-9|xhpbr/\\~()<>.=^ ]{4,}/.test(line) || (staffLine(line) !== null && (inTab || /[\d|]/.test(line)));
}

function systems(text) {
    const out = [];
    let cur = [], title = "", pending = "", others = 0;
    const flush = () => {
        if (cur.length >= 4) {
            const n = cur.length, size = n <= 8 ? n : n % 6 === 0 ? 6 : n % 4 === 0 ? 4 : n % 7 === 0 ? 7 : n % 5 === 0 ? 5 : 0;
            if (size) { for (let i = 0; i < n; i += size) out.push({ lines: cur.slice(i, i + size), section: i ? "" : pending }); }
            pending = "";
        }
        cur = [];
    };
    for (const l of text.split("\n")) {
        const s = staffLine(l);
        if (s) {
            cur.push(s);
            continue;
        }
        flush();
        if ((title = /^\s*[\[(]([^\])]{2,40})[\])]\s*:?\s*$/.exec(l)) && !/^x?\d+x?$/i.test(title[1])) {
            pending = title[1];
            others = 0;
        } else if (l.trim()) {
            // "Here's a solo from the live version" names the next tab; after a few lines of words, the last heading no longer does
            const named = /\b(intro|solo|riff|lick|interlude|outro)\b/i.exec(l);
            if (named) {
                pending = named[1][0].toUpperCase() + named[1].slice(1).toLowerCase();
                others = 0;
            } else if (++others >= 3) {
                pending = "";
            }
        }
    }
    flush();
    return out;
}

/** Whether all strings in a text belong to tabs with this many, which are the ones that get converted. */
export function allConverted(text: string, strings: number): boolean {
    const found = systems(text).reduce((n, s) => n + (s.lines.length === strings ? strings : 0), 0);
    return found === text.split("\n").filter((l) => staffLine(l)).length;
}

function measures(sys) {
    const n = sys.lines.length, w = Math.max(...sys.lines.map((l) => l.body.length));
    // "1st verse" written between the strings is no first fret
    const words = (s) => s.replace(/\d+(?:st|nd|rd|th)(?![a-z])|[a-wyz]{3,}/gi, (t) => "-".repeat(t.length));
    const rows = sys.lines.map((l) => words(l.body).padEnd(w, "-")), bars = [];
    for (let c = 0; c < w; c++) if (rows.filter((r) => r[c] === "|").length >= Math.ceil(n * 0.6)) bars.push(c);
    const cuts = [-1, ...bars, w], res = [];
    for (let i = 0; i + 1 < cuts.length; i++) {
        const a = cuts[i] + 1, b = cuts[i + 1];
        if (b - a < 3) continue;
        const ev = new Map();
        rows.forEach((r, s) => {
            const seg = r.slice(a, b), re = /\d+|[xX]/g;
            let m;
            while ((m = re.exec(seg))) {
                const t = m[0], parts = [];
                for (let k = 0; k < t.length;) {
                    const two = t.slice(k, k + 2);
                    if (two.length === 2 && two[0] !== "0" && +two <= 24) {
                        parts.push([k, two]);
                        k += 2;
                    } else {
                        parts.push([k, t[k]]);
                        k++;
                    }
                }
                for (const [o, f] of parts) {
                    const c = m.index + o;
                    if (!ev.has(c)) ev.set(c, []);
                    ev.get(c).push({ s, f });
                }
            }
        });
        const cols = [...ev.keys()].sort((x, y) => x - y), merged = [];
        for (const c of cols) { // "10" over "7": the same chord can start one character apart
            const p = merged[merged.length - 1], e = ev.get(c);
            if (p && c - p.c === 1 && p.notes.some((x) => x.f.length === 2) !== e.some((x) => x.f.length === 2) && !e.some((x) => p.notes.some((y) => y.s === x.s))) p.notes.push(...e);
            else merged.push({ c, notes: [...e] });
        }
        res.push({ w: b - a, ev: merged });
    }
    return res;
}

function unitOf(ms, pad) {
    const g = [];
    for (const m of ms) {
        for (let i = 1; i < m.ev.length; i++) g.push(m.ev[i].c - m.ev[i - 1].c);
        if (m.ev.length > 1) g.push(m.w - pad);
    }
    if (g.length < 3) return 0;
    let best = 0, score = 1e9;
    for (let u = 1; u <= 8; u++) {
        const err = g.reduce((a, x) => a + (x < u * 0.6 ? 1 : Math.abs(x / u - Math.round(x / u))), 0) / g.length, sc = err - 0.035 * u;
        if (sc < score) {
            score = sc;
            best = u;
        }
    }
    return best;
}

/** The names of the strings of the first tab in a text, from left to right on the neck. */
export function tabStrings(text: string): string[] {
    return systems(text)[0]?.lines.map((l) => l.label.toUpperCase()).reverse() ?? [];
}

function tuningOf(t, n, sys, other) {
    const std = other?.open ?? STD[n];
    let names = (t || "").replace(/\(.*?\)/g, "").trim().split(/\s+/).filter(Boolean);
    if (names.length !== n) names = sys.lines.map((l) => l.label).reverse();
    if (names.length !== n || names.some((x) => pc(x) === null)) return std;
    if (other && !names.some((x, i) => pc(x) !== std[i] % 12)) return std;
    return std.map((v, i) => {
        const d = ((pc(names[i]) - v) % 12 + 18) % 12 - 6;
        return v + d;
    });
}

export function tabToMusicXML(
    text: string,
    info: { title?: string; artist?: string; tuning?: string; capo?: number; instrument?: string } = {},
): { xml: string; bars: number; notes: number; strings: number; tempo: number } {
    text = text.replace(/\r/g, "").replace(/\u00a0/g, " ").replace(/\t/g, "    ");
    let sy = systems(text);
    if (!sy.length) throw new Error("No tab lines found in this song.");
    const count = {};
    sy.forEach((s) => {
        count[s.lines.length] = (count[s.lines.length] || 0) + 1;
    });
    const n = +Object.keys(count).sort((a, b) => count[b] - count[a])[0];
    sy = sy.filter((s) => s.lines.length === n);
    const labels = sy[0].lines.map((l) => pc(l.label)).reverse(), named = Object.values(OTHERS).find((o) => o.open.length === n && o.open.every((v, i) => v % 12 === labels[i]));
    // A song for another instrument can have a tab for the bass, which its strings tell
    const said = OTHERS[info.instrument], apart = (open) => open.filter((v, i) => v % 12 !== labels[i]).length;
    const other = named ?? (said?.open.length === n && !(labels.every((l) => l !== null) && apart(STD[n]) < apart(said.open)) ? said : null);
    const tune = tuningOf(info.tuning, n, sy[0], other), parts = sy.map((s) => ({ ...s, ms: measures(s) })), all = parts.flatMap((p) => p.ms);
    const firsts = all.filter((m) => m.ev.length).map((m) => m.ev[0].c).sort((a, b) => a - b);
    if (!firsts.length) throw new Error("The tab has no notes.");
    const songPad = Math.min(firsts[Math.floor(firsts.length * 0.15)], 4), songUnit = unitOf(all, songPad) || 2, bars = [];
    for (const p of parts) {
        const f = p.ms.filter((m) => m.ev.length).map((m) => m.ev[0].c), pad = f.length ? Math.min(songPad, ...f) : songPad;
        const events = p.ms.reduce((a, m) => a + m.ev.length, 0), u = events >= 8 ? unitOf(p.ms, pad) || songUnit : songUnit;
        const own = [];
        let first = true;
        for (const m of p.ms) {
            let last = -1;
            const ev = m.ev.map((e) => {
                let q = Math.max(last + 1, Math.round((e.c - pad) / u));
                last = q;
                return { q, notes: e.notes };
            });
            let len = Math.max(1, Math.round((m.w - pad) / u), last + 1);
            if (len > 6) {
                const near = Math.round(len / 4) * 4;
                if (Math.abs(near - len) === 1 && near > last) len = near;
            } // 17 or 15 steps is a sloppy 16
            for (let at = 0; at < len; at += 16) { // a very long bar is split
                const l = len - at <= 20 ? len - at : 16;
                own.push({ len: l, ev: ev.filter((e) => e.q >= at && e.q < at + l).map((e) => ({ q: e.q - at, notes: e.notes })), section: first ? p.section : "" });
                first = false;
                if (l !== 16) break;
            }
        }
        const x = /(?:^|[\s(])(?:x\s?(\d)|(\d)\s?x)\b/i.exec(p.lines.map((l) => l.tail).join(" ")), times = x ? Math.max(1, +(x[1] || x[2])) : 1;
        const mid = own.map((b) => b.len).sort((a, b) => a - b)[own.length >> 1];
        own.forEach((b) => {
            b.U = mid >= 12 ? 2 : 4;
        }); // step = 16th or 8th, in 32nd notes
        for (let k = 0; k < times; k++) own.forEach((b) => bars.push(k ? { ...b, section: "" } : b));
    }
    const T = [[32, "whole", 0], [24, "half", 1], [16, "half", 0], [12, "quarter", 1], [8, "quarter", 0], [6, "eighth", 1], [4, "eighth", 0], [3, "16th", 1], [2, "16th", 0], [1, "32nd", 0]];
    const split = (d) => {
        const r = [];
        while (d > 0) {
            const t = T.find((x) => x[0] <= d);
            r.push(t);
            d -= t[0];
        }
        return r;
    };
    const rest = (d) => split(d).map((t) => `<note><rest/><duration>${t[0]}</duration><voice>1</voice><type>${t[1]}</type>${t[2] ? "<dot/>" : ""}</note>`).join("");
    const bpm = +(/(?:tempo\D{0,6}|bpm\D{0,3})(\d{2,3})/i.exec(text) || /(\d{2,3})\s*bpm/i.exec(text) || [])[1], tempo = bpm >= 40 && bpm <= 260 ? bpm : 100;
    let sig = "", notes = 0;
    const body = bars.map((b, i) => {
        const U = b.U, num = b.len * U, s = num % 8 === 0 ? `${num / 8}/4` : num % 4 === 0 ? `${num / 4}/8` : `${num / 2}/16`;
        let x = "";
        if (i === 0 || s !== sig) {
            x += "<attributes>" + (i === 0 ? "<divisions>8</divisions><key><fifths>0</fifths></key>" : "") + `<time><beats>${s.split("/")[0]}</beats><beat-type>${s.split("/")[1]}</beat-type></time>` +
                (i === 0
                    ? `<clef><sign>TAB</sign><line>5</line></clef><staff-details><staff-lines>${n}</staff-lines>${
                        tune.map((v, k) =>
                            `<staff-tuning line="${k + 1}"><tuning-step>${NAMES[v % 12][0]}</tuning-step>${NAMES[v % 12][1] ? "<tuning-alter>1</tuning-alter>" : ""}<tuning-octave>${
                                Math.floor(v / 12) - 1
                            }</tuning-octave></staff-tuning>`
                        ).join("")
                    }${info.capo ? `<capo>${info.capo}</capo>` : ""}</staff-details>`
                    : "") +
                "</attributes>";
            sig = s;
        }
        if (i === 0) {
            x += `<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${tempo}</per-minute></metronome></direction-type><sound tempo="${tempo}"/></direction>`;
        }
        if (b.section) x += `<direction placement="above"><direction-type><rehearsal>${esc(b.section)}</rehearsal></direction-type></direction>`;
        if (!b.ev.length) x += rest(b.len * U);
        else if (b.ev[0].q) x += rest(b.ev[0].q * U);
        b.ev.forEach((e, k) => {
            const d = ((k + 1 < b.ev.length ? b.ev[k + 1].q : b.len) - e.q) * U, [t, ...more] = split(d);
            e.notes.forEach((o, j) => {
                const dead = /x/i.test(o.f), fret = dead ? 0 : +o.f, v = tune[n - 1 - o.s] + fret;
                notes++;
                x += `<note>${j ? "<chord/>" : ""}<pitch><step>${NAMES[v % 12][0]}</step>${NAMES[v % 12][1] ? "<alter>1</alter>" : ""}<octave>${Math.floor(v / 12) - 1}</octave></pitch><duration>${
                    t[0]
                }</duration><voice>1</voice><type>${t[1]}</type>${t[2] ? "<dot/>" : ""}${dead ? "<notehead>x</notehead>" : ""}<notations><technical><string>${
                    o.s + 1
                }</string><fret>${fret}</fret></technical></notations></note>`;
            });
            const r = more.reduce((a, y) => a + y[0], 0);
            if (r) x += rest(r);
        });
        return `<measure number="${i + 1}">${x}</measure>`;
    }).join("\n");
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<score-partwise version="3.1"><work><work-title>${esc(info.title || "")}</work-title></work><identification><creator type="composer">${
        esc(info.artist || "")
    }</creator></identification><part-list><score-part id="P1"><part-name>${
        other?.name ?? (n < 6 ? "Bass" : "Guitar")
    }</part-name><midi-instrument id="P1-I1"><midi-channel>1</midi-channel><midi-program>${
        other?.program ?? (n < 6 ? 34 : 26)
    }</midi-program></midi-instrument></score-part></part-list><part id="P1">\n${body}\n</part></score-partwise>`;
    return { xml, bars: bars.length, notes, strings: n, tempo };
}
