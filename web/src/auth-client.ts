import { createAuthClient } from "better-auth/vue";
import { baseURL } from "./app.ts";

export const authClient = createAuthClient({
    baseURL: baseURL,
});

/** Null when the server can't be asked. */
export async function isLoggedIn(): Promise<boolean | null> {
    const session = await authClient.getSession().catch(() => null);
    return !session || session.error ? null : session.data !== null;
}
