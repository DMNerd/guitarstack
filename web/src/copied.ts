import { placeByWidth, type Width } from "../../shared/song-doc.ts";

const pen = document.createElement("canvas").getContext("2d")!;

/** How wide text is in a font, as the browser draws it. */
export function widthIn(font: string): Width {
    return (text) => {
        pen.font = font;
        return pen.measureText(text).width;
    };
}

const BLOCK = "p, div, li, h1, h2, h3, h4, h5, h6, td, pre";
const noSpaces = (text: string) => text.replace(/\s/g, "");

/** The size of a font in pixels, or 0 when the style gives none that can be compared. */
function pixels(size: string): number {
    const m = /^([\d.]+)(pt|px)$/.exec(size);
    return m ? Number(m[1]) * (m[2] === "pt" ? 4 / 3 : 1) : 0;
}

/** The font that most of the letters have, for the whole text and for each line. */
function fontsOf(page: Document) {
    const count = () => ({ family: new Map<string, number>(), size: new Map<number, number>() });
    const whole = count(), lines = new Map<string, ReturnType<typeof count>>();
    let line: ReturnType<typeof count> | undefined, block: Element | null = null, text = "";
    const endLine = () => {
        if (line && noSpaces(text)) {
            lines.set(noSpaces(text), line);
        }
        [line, text] = [count(), ""];
    };
    const walker = page.createTreeWalker(page.body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    while (walker.nextNode()) {
        const node = walker.currentNode;
        if (node instanceof Element) {
            if (node.localName === "br") {
                endLine();
            }
            continue;
        }
        const letters = node.textContent ?? "", parent = node.parentElement!, around = parent.closest(BLOCK);
        if (around !== block || !line) {
            endLine();
            block = around;
        }
        text += letters;
        let family = "", size = 0;
        for (let el: HTMLElement | null = parent; el && !(family && size); el = el.parentElement) {
            family ||= el.style?.fontFamily ?? "";
            size ||= pixels(el.style?.fontSize ?? "");
        }
        const n = letters.replace(/\n/g, "").length;
        for (const to of [whole, line!]) {
            family && to.family.set(family, (to.family.get(family) ?? 0) + n);
            size && to.size.set(size, (to.size.get(size) ?? 0) + n);
        }
    }
    endLine();
    return { whole, lines };
}

const most = <T>(found: Map<T, number>) => [...found].sort((a, b) => b[1] - a[1])[0]?.[0];

/**
 * The text of a copied song. Word and other writing programs line the chords up with spaces in a font
 * whose letters are not all as wide, so there the chords are put into the words by width.
 */
export function copiedText(data: DataTransfer): string {
    const text = data.getData("text/plain"), html = data.getData("text/html");
    if (!html) {
        return text;
    }
    const { whole, lines } = fontsOf(new DOMParser().parseFromString(html, "text/html")), family = most(whole.family), size = most(whole.size) ?? 16;
    if (!family) {
        return text;
    }
    const widthOf = (line: string) => {
        const own = lines.get(noSpaces(line));
        // Ten times as large, for finer steps
        return widthIn(`${(own && most(own.size) || size) * 10}px ${own && most(own.family) || family}, Arial, sans-serif`);
    };
    const width = widthOf(""), isEven = Math.abs(width("iiii") - width("MMMM")) < 1, sizes = new Set([...lines.values()].map((l) => most(l.size) ?? size));
    return isEven && sizes.size < 2 ? text : placeByWidth(text, widthOf);
}
