const $ = id => document.getElementById(id);
const say = t => { $("msg").textContent = t; };
const FREETAR = window.GUITARSTACK.freetar;
// ?s=artist/song-chords-123, the path of the song in Freetar
const song = new URLSearchParams(location.search).get("s") || "";
const valid = /^[a-z0-9_%.-]{1,150}\/[a-z0-9_%.-]{1,200}$/i.test(song) && !song.includes("..");
const fromFreetar = document.referrer.startsWith(FREETAR + "/");
function actions(...list) {
  $("actions").replaceChildren(...list.map(([text, to]) => {
    const e = document.createElement(typeof to === "string" ? "a" : "button");
    e.textContent = text; if (typeof to === "string") { e.href = to; e.className = "button"; } else e.onclick = () => { e.disabled = true; to(); };
    return e;
  }));
}
const back = ["Back to the song", `${FREETAR}/tab/${song}`];
// Saves at once when opened from Freetar. From anywhere else it asks first.
function start(save) {
  if (!valid) { say("Open a song in Freetar and use its save button."); return actions(["Open Freetar", FREETAR]); }
  const go = () => save().catch(e => { say(e.message || "Something went wrong."); actions(["Try again", go], back); });
  if (fromFreetar) go(); else { say(`Save “${decodeURIComponent(song.split("/")[1]).replace(/-\d+$/, "").replace(/-/g, " ")}”?`); actions(["Save", go], back); }
}
