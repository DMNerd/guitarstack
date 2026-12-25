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

/** Writes the service worker with the files the song pages need. The large tab player stays out. */
const offlineFiles = (): Plugin => ({
    name: "offline-files",
    apply: "build",
    // @ts-ignore
    async generateBundle(_, bundle) {
        const files = new Set(["favicon.svg", "icon-192.png", "manifest.webmanifest"]);
        const add = (name: string) => {
            const chunk = bundle[name];
            if (chunk?.type !== "chunk" || files.has(name)) {
                return;
            }
            files.add(name);
            chunk.viteMetadata?.importedCss.forEach((f) => files.add(f));
            chunk.viteMetadata?.importedAssets.forEach((f) => files.add(f));
            chunk.imports.forEach(add);
        };
        Object.values(bundle).filter((c) => c.type === "chunk" && c.isEntry).forEach((c) => add(c.fileName));
        // The chord charts load only when they are opened, and they should do that without internet too
        Object.values(bundle).filter((c) => c.type === "chunk" && c.facadeModuleId?.endsWith("/charts.ts")).forEach((c) => add(c.fileName));
        // Every browser that can do this reads woff2, and no text here is Vietnamese
        const list = [...files].filter((f) => !f.endsWith(".woff") && !f.includes("-vietnamese-")).sort().map((f) => "/" + f);
        // @ts-ignore
        const [worker, page] = await Promise.all(["service-worker.js", "index.html"].map((f) => Deno.readTextFile(f)));
        const version = `${appVersion}-${createHash("sha256").update(worker + page + list.join()).digest("hex").slice(0, 12)}`;
        this.emitFile({ type: "asset", fileName: "service-worker.js", source: worker.replace("__VERSION__", version).replace("__FILES__", JSON.stringify(list)) });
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
