async function save() {
  say("Loading the tab…"); actions();
  const r = await fetch(`/bridge/freetar/tab/${song}`); if (!r.ok) throw new Error("Freetar could not load this song.");
  const doc = new DOMParser().parseFromString(await r.text(), "text/html"), box = doc.querySelector("div.tab.font-monospace");
  if (!box) throw new Error("Freetar could not load this song.");
  box.querySelectorAll("br").forEach(b => b.replaceWith("\n"));
  const page = doc.body.textContent, [artist, name] = (doc.title || " - ").split(/ - (.*)/s), title = (name || artist).trim();
  const tuning = (/Tuning:\s*([^\n(]*)/.exec(page) || [])[1], capo = +(/Capo:\s*(\d+)/.exec(page) || [])[1] || 0;
  $("title").textContent = `${title} – ${artist.trim()}`;
  let t; try { t = tab2xml(box.textContent, { title, artist: artist.trim(), tuning, capo }); }
  catch (e) { say(`${e.message} It's MyTabs needs a tab, so save this one to Dissonance instead.`); return actions(back); }
  const form = new FormData();
  form.set("file", new File([t.xml], `${title}.musicxml`, { type: "application/xml" })); form.set("title", title); form.set("artist", artist.trim());
  const s = await fetch("/api/new-tab", { method: "POST", body: form }), j = await s.json().catch(() => ({}));
  if (!j.ok) {
    if (s.status === 401 || /log|auth|session/i.test(j.msg || j.message || "")) { say("Sign in to It's MyTabs first, then try again."); return actions(["Sign in", "/"], ["Try again", () => save().catch(e => say(e.message))], back); }
    throw new Error(j.msg || j.message || "It's MyTabs did not accept the tab.");
  }
  say(`Saved: ${t.bars} bars and ${t.notes} notes.`); actions(["Open the tab", `/tab/${j.id}`], back);
}
start(save);
