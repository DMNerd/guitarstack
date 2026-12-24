import { betterAuth } from "better-auth";
import { db, hasUser } from "./db.ts";
import * as fs from "@std/fs";
import { randomBytes } from "node:crypto";
import { Buffer } from "node:buffer";
import { createAuthMiddleware } from "better-auth/api";
import * as path from "@std/path";
import { dataDir } from "./util.ts";
import { oidcPlugins, passwordLogin, publicURL } from "./oidc.ts";
import { Context } from "@hono/hono";

const configJSONPath = path.join(dataDir, "config.json");

export const auth = betterAuth({
    database: db,
    secret: await getSecretKey(),
    baseURL: publicURL,
    // Without a fixed address, any address the server is reached at is fine
    trustedOrigins: publicURL ? [publicURL] : ["*"],
    plugins: await oidcPlugins(),
    account: { accountLinking: { enabled: true, trustedProviders: ["oidc"] } },
    emailAndPassword: {
        enabled: passwordLogin,
        disableSignUp: isDisableSignUp(),
    },
    hooks: {
        after: createAuthMiddleware(async (ctx) => {
            if (ctx.path.startsWith("/sign-up")) {
                const newSession = ctx.context.newSession;
                if (newSession) {
                    console.log("First user created: " + newSession.user.email);
                    console.log("Disable sign up after first user created");
                    disableSignUp();
                }
            }
        }),
    },
});

async function getSecretKey() {
    // Read AUTH_SECRET
    let secret = Deno.env.get("AUTH_SECRET");

    if (secret) {
        return secret;
    }

    // Read config.json
    if (await fs.exists(configJSONPath)) {
        const configText = await Deno.readTextFile(configJSONPath);
        const config = JSON.parse(configText);
        if (config.authSecret) {
            return config.authSecret;
        }
    }

    // Generate a random secret
    secret = await generateRandomSecret();

    // Save to config.json
    let config = {
        authSecret: secret,
    };
    await Deno.writeTextFile(configJSONPath, JSON.stringify(config, null, 4));

    return secret;
}

export function isFinishSetup() {
    return hasUser();
}

export function isDisableSignUp() {
    return hasUser();
}

export function disableSignUp() {
    auth.options.emailAndPassword.disableSignUp = true;
}

export async function checkLogin(c: Context) {
    await getCurrentSession(c);
}

export async function isLoggedIn(c: Context) {
    const session = await auth.api.getSession(c.req.raw);
    return !!session;
}

/**
 * Get current session, throw error if not logged in
 * @param c
 */
export async function getCurrentSession(c: Context) {
    const session = await auth.api.getSession(c.req.raw);
    if (!session) {
        throw new Error("Not logged in");
    }
    return session;
}

async function generateRandomSecret() {
    return Buffer.from(randomBytes(54)).toString("hex");
}
