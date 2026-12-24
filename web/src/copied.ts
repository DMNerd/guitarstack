import { placeByWidth, type Width } from "../../shared/song-doc.ts";

const pen = document.createElement("canvas").getContext("2d")!;

/** How wide text is in a font, as the browser draws it. */
export function widthIn(font: string): Width {
    return (text) => {
        pen.font = font;
        return pen.measureText(text).width;
    };
}

/**
 * The text of a copied song. Word and other writing programs line the chords up with spaces in a font
 * whose letters are not all as wide, so there the chords are put into the words by width.
 */
export function copiedText(data: DataTransfer): string {
    const text = data.getData("text/plain"), html = data.getData("text/html");
    if (!html) {
        return text;
    }
    const page = new DOMParser().parseFromString(html, "text/html"), found = new Map<string, number>();
    for (const el of page.body.querySelectorAll<HTMLElement>("[style]")) {
        if (el.style.fontFamily) {
            found.set(el.style.fontFamily, (found.get(el.style.fontFamily) ?? 0) + (el.textContent?.length ?? 0));
        }
    }
    const [font] = [...found].sort((a, b) => b[1] - a[1])[0] ?? [];
    if (!font) {
        return text;
    }
    const width = widthIn(`100px ${font}, Arial, sans-serif`);
    return Math.abs(width("iiii") - width("MMMM")) < 1 ? text : placeByWidth(text, width);
}
