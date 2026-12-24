// Sign-in through an OpenID Connect provider such as Authelia.
import { genericOAuth } from "better-auth/plugins";

const issuer = Deno.env.get("OIDC_ISSUER")?.replace(/\/+$/, "");
export const publicURL = Deno.env.get("PUBLIC_URL")?.replace(/\/+$/, "");
export const oidcName = issuer ? Deno.env.get("OIDC_NAME") || "single sign-on" : null;
// With single sign-on, passwords are off unless they are asked for
export const passwordLogin = !issuer || Deno.env.get("PASSWORD_LOGIN") === "true";

const groups = (Deno.env.get("OIDC_ALLOWED_GROUPS") ?? "").split(",").map((g) => g.trim()).filter(Boolean);

interface Profile {
    sub?: string;
    email?: string;
    email_verified?: boolean;
    name?: string;
    preferred_username?: string;
    groups?: string[];
}

/** The user for this profile, or null when the profile may not come in. */
export function toUser(profile: Profile, allowed = groups) {
    if (!profile.sub || !profile.email || (allowed.length && !allowed.some((g) => profile.groups?.includes(g)))) {
        return null;
    }
    return { id: profile.sub, email: profile.email, emailVerified: profile.email_verified ?? false, name: profile.name || profile.preferred_username || profile.email };
}

export async function oidcPlugins() {
    if (!issuer) {
        return [];
    }
    const clientId = Deno.env.get("OIDC_CLIENT_ID"), secretFile = Deno.env.get("OIDC_CLIENT_SECRET_FILE");
    if (!publicURL || !clientId || !secretFile) {
        throw new Error("OIDC_ISSUER needs PUBLIC_URL, OIDC_CLIENT_ID and OIDC_CLIENT_SECRET_FILE too.");
    }
    const discoveryUrl = `${issuer}/.well-known/openid-configuration`;
    return [genericOAuth({
        config: [{
            providerId: "oidc",
            clientId,
            clientSecret: (await Deno.readTextFile(secretFile)).trim(),
            discoveryUrl,
            scopes: ["openid", "profile", "email", "groups"],
            pkce: true,
            getUserInfo: async (tokens) => {
                const { userinfo_endpoint } = await (await fetch(discoveryUrl, { signal: AbortSignal.timeout(10_000) })).json();
                const res = await fetch(userinfo_endpoint, { headers: { Authorization: `Bearer ${tokens.accessToken}` }, signal: AbortSignal.timeout(10_000) });
                const user = res.ok ? toUser(await res.json()) : null;
                return user && { ...user, image: undefined, createdAt: new Date(), updatedAt: new Date() };
            },
        }],
    })];
}
