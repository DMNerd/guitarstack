async function api(path, data) {
  const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 || r.status === 403) { const e = new Error("signin"); e.signin = true; throw e; }
  return { status: r.status, ...j };
}
async function save(extra = {}) {
  say("Loading the song…"); actions();
  try {
    const c = await api("/api/convert", { source: "url", value: `https://tabs.ultimate-guitar.com/tab/${song}` });
    if (!c.ok) throw new Error(c.error || "The song could not be loaded.");
    $("title").textContent = [c.title, c.artist].filter(Boolean).join(" – ");
    const s = await api("/api/songs", { content: c.chordpro, ...extra });
    if (s.status === 409) {
      say("This song is already in your songbook.");
      return actions(["Keep both", () => save({ copy: true }).catch(fail)], ["Replace it", () => save({ overwrite: true }).catch(fail)], back);
    }
    if (s.status !== 200) throw new Error(s.error || "The song could not be saved.");
    say("Saved to your songbook."); actions(["Open Dissonance", "/"], back);
  } catch (e) {
    if (!e.signin) throw e;
    say("Sign in to Dissonance first, then come back and save again."); actions(["Sign in", "/auth/login"], ["Try again", () => save(extra).catch(fail)], back);
  }
}
const fail = e => { say(e.message); actions(back); };
start(save);
