// Signs in through a small stand-in for Authelia, from the login button to a library request.
import assert from "node:assert/strict";
import { returnAddress } from "../shared/common.ts";

let groups = ["music"];
const provider = Deno.serve({ port: 47791, hostname: "127.0.0.1", onListen: () => {} }, async (req) => {
    const url = new URL(req.url), base = "http://127.0.0.1:47791";
    switch (url.pathname) {
        case "/.well-known/openid-configuration":
            return Response.json({ issuer: base, authorization_endpoint: `${base}/authorize`, token_endpoint: `${base}/token`, userinfo_endpoint: `${base}/userinfo`, jwks_uri: `${base}/jwks` });
        case "/authorize": {
            assert.equal(url.searchParams.get("code_challenge_method"), "S256");
            const back = new URL(url.searchParams.get("redirect_uri")!);
            back.searchParams.set("code", "test-code");
            back.searchParams.set("state", url.searchParams.get("state")!);
            return Response.redirect(back, 302);
        }
        case "/token": {
            const form = new URLSearchParams(await req.text());
            assert.ok(form.get("code_verifier"));
            return Response.json({ access_token: "test-access", token_type: "Bearer", expires_in: 300 });
        }
        case "/userinfo":
            return Response.json({ sub: "1234", email: "player@example.com", email_verified: true, preferred_username: "player", groups });
    }
    return new Response(null, { status: 404 });
});

const base = "http://127.0.0.1:47792";
const dir = await Deno.makeTempDir();
await Deno.writeTextFile(`${dir}/secret`, "test-secret\n");
const env = {
    DATA_DIR: `${dir}/data`,
    MYTABS_PORT: "47792",
    PUBLIC_URL: base,
    OIDC_ISSUER: "http://127.0.0.1:47791",
    OIDC_CLIENT_ID: "guitarstack",
    OIDC_CLIENT_SECRET_FILE: `${dir}/secret`,
    OIDC_NAME: "Authelia",
    OIDC_ALLOWED_GROUPS: "music",
};
Object.entries(env).forEach(([k, v]) => Deno.env.set(k, v));
await Deno.mkdir("dist", { recursive: true });
if (!await Deno.stat("dist/index.html").catch(() => null)) {
    await Deno.writeTextFile("dist/index.html", "<html><head></head><body>test</body></html>");
}
const { main, closeServer } = await import("./main.ts");
await main();
// main() returns before the port is open
for (let i = 0; i < 100 && !await fetch(`${base}/api/login-options`).then((r) => r.body?.cancel().then(() => true), () => false); i++) {
    await new Promise((resolve) => setTimeout(resolve, 50));
}

/** Follows redirects like a browser and keeps the app's cookies. */
async function signIn(callbackURL = "/"): Promise<{ cookies: Map<string, string>; end: URL }> {
    const cookies = new Map<string, string>();
    const send = async (url: string | URL, init: RequestInit = {}) => {
        const res = await fetch(url, { ...init, redirect: "manual", headers: { Origin: base, Cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join("; "), ...init.headers } });
        for (const c of res.headers.getSetCookie()) {
            const [, name, value] = /^([^=]+)=([^;]*)/.exec(c)!;
            cookies.set(name, value);
        }
        return res;
    };
    const start = await send(`${base}/api/auth/sign-in/oauth2`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ providerId: "oidc", callbackURL, errorCallbackURL: "/login" }),
    });
    let next = (await start.json()).url as string;
    for (let i = 0; i < 6; i++) {
        const res = await send(next);
        await res.body?.cancel();
        const to = res.headers.get("location");
        if (!to) {
            break;
        }
        next = new URL(to, next).href;
    }
    return { cookies, end: new URL(next) };
}

const songs = (cookies: Map<string, string>) => fetch(`${base}/api/songs`, { headers: { Cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join("; ") } }).then((r) => r.json());

Deno.test({
    name: "single sign-on",
    sanitizeOps: false,
    sanitizeResources: false,
    fn: async (t) => {
        await t.step("the login page offers only single sign-on", async () => {
            assert.deepEqual(await (await fetch(`${base}/api/login-options`)).json(), { sso: "Authelia", password: false });
            const res = await fetch(`${base}/register`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ name: "x", email: "x@example.com", password: "long-enough-1" }),
            });
            await res.body?.cancel();
            assert.ok(!res.ok, `register answered ${res.status}`);
        });
        await t.step("someone outside the group stays out", async () => {
            groups = ["other"];
            const { cookies, end } = await signIn();
            assert.equal(end.pathname, "/login");
            assert.equal((await songs(cookies)).ok, false);
        });
        await t.step("a member gets in, twice, as the same person", async () => {
            groups = ["music"];
            for (let i = 0; i < 2; i++) {
                const { cookies, end } = await signIn();
                assert.equal(end.href, `${base}/`);
                assert.equal((await songs(cookies)).ok, true);
            }
        });
        await t.step("leads back to any page", async () => {
            for (const page of ["/songs/Some%20One%20-%20It's%20a%20Song!%20(2)", "/find?q=la la&site=akordy", "/songs/R%C5%AF%C5%BEe~*"]) {
                const { end } = await signIn(returnAddress(page));
                assert.deepEqual([end.pathname, end.searchParams.get("next")], ["/login", page]);
            }
            // A song handed over behind the # stays in the browser
            assert.equal(returnAddress("/songs/new#text=la%20la"), "/login?next=%2Fsongs%2Fnew");
        });
        closeServer();
        await provider.shutdown();
        Object.keys(env).forEach((k) => Deno.env.delete(k));
    },
});
