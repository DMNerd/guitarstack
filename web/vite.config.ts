import { createHash } from "node:crypto";
import { defineConfig, type Plugin } from "vite";
import vue from "@vitejs/plugin-vue";
import { alphaTab } from "@coderline/alphatab-vite";
import viteCompression from "vite-plugin-compression";
import { visualizer } from "rollup-plugin-visualizer";

// @ts-ignore
import * as jsonc from "jsr:@std/jsonc";

const viteCompressionFilter = /\.(js|mjs|json|css|html|svg)$/i;

// @ts-ignore
const denoJSONC = jsonc.parse(await Deno.readTextFile("../deno.jsonc"));

// Parse deno.jsonc
const appVersion: string = denoJSONC.version;

/** Writes the service worker with the files the song pages need, and those that tabs need on top. */
const offlineFiles = (): Plugin => ({
    name: "offline-files",
    apply: "build",
    // @ts-ignore
    async generateBundle(_, bundle) {
        const files = new Set(["favicon.svg", "icon-192.png", "manifest.webmanifest"]);
        const player = new Set(["font/Bravura.woff2", "soundfont/sonivox.sf2"]);
        const add = (name: string, to = files) => {
            const chunk = bundle[name];
            if (chunk?.type !== "chunk" || files.has(name) || to.has(name)) {
                return;
            }
            to.add(name);
            chunk.viteMetadata?.importedCss.forEach((f) => to.add(f));
            chunk.viteMetadata?.importedAssets.forEach((f) => to.add(f));
            chunk.imports.forEach((f) => add(f, to));
            // alphaTab loads after the page of a tab
            to === player && chunk.dynamicImports.forEach((f) => add(f, to));
        };
        Object.values(bundle).filter((c) => c.type === "chunk" && c.isEntry).forEach((c) => add(c.fileName));
        // The chord charts load only when they are opened, and they should do that without internet too
        Object.values(bundle).filter((c) => c.type === "chunk" && c.facadeModuleId?.endsWith("/charts.ts")).forEach((c) => add(c.fileName));
        // Every browser that can do this reads woff2, and no text here is Vietnamese
        const listed = (names: Set<string>) => [...names].filter((f) => !f.endsWith(".woff") && !f.includes("-vietnamese-")).sort().map((f) => "/" + f);
        Object.values(bundle).filter((c) => c.type === "chunk" && c.facadeModuleId?.endsWith("/pages/Tab.vue")).forEach((c) => add(c.fileName, player));
        Object.keys(bundle).filter((f) => /alphaTab\.work(er|let)-[^/]*\.js$/.test(f)).forEach((f) => player.add(f));
        const list = listed(files), playerList = listed(player).filter((f) => !list.includes(f));
        // @ts-ignore
        const [worker, page] = await Promise.all(["service-worker.js", "index.html"].map((f) => Deno.readTextFile(f)));
        const version = `${appVersion}-${createHash("sha256").update(worker + page + list.join() + playerList.join()).digest("hex").slice(0, 12)}`;
        this.emitFile({
            type: "asset",
            fileName: "service-worker.js",
            source: worker.replace("__VERSION__", version).replace("__FILES__", JSON.stringify(list)).replace("__PLAYER__", JSON.stringify(playerList)),
        });
    },
});

// https://vite.dev/config/
export default defineConfig({
    define: {
        appVersion: JSON.stringify(appVersion),
    },
    build: {
        outDir: "../dist",
        emptyOutDir: true,
    },
    // shared/ sits outside this folder, so its packages are looked up here
    resolve: { dedupe: ["@dmnerd/microtonal"] },
    plugins: [
        vue(),
        alphaTab(),
        offlineFiles(),
        viteCompression({
            algorithm: "gzip",
            filter: viteCompressionFilter,
        }),
        // https://github.com/denoland/deno/issues/30430
        // Deno 2.4.4 issue, temporarily disable brotli
        /* viteCompression({
            algorithm: "brotliCompress",
            filter: viteCompressionFilter,
        }),*/
        visualizer({
            filename: "../data/stats.html",
        }),
    ],

    server: {
        host: "0.0.0.0",
    },
});
