# Guitarstack

Find songs, keep your chord sheets and play tabs in one app on your own server.

![A song in two columns, with its chord charts above the words and the list of songs beside it](docs/screenshots/song.png)

- **Songs** holds everything in one list, with favourites and what you opened last. Chord sheets come with key changes, a capo, text size, scrolling, and Czech note names (H and B). Tabs play: Guitar
  Pro and MusicXML files you upload, and text tabs you paste.
- **Write your own**: type the words, tap above one and choose its chord. The chords of the song's key are offered first. Chords can be dragged, stay with their word when you change the text, and copy
  over to the next verse. The whole song is one text, and a chorus that comes again takes one line in it. "Tidy up" names the verses and choruses, shortens a repeated chorus and takes out needless
  spaces. Songs pasted from Word keep their chords in place.
- **Find** searches Ultimate Guitar (or your own Freetar), Songsterr, [Akordy](https://akordy.kytary.cz/) and [Velký zpěvník](https://www.velkyzpevnik.cz/). The two Czech sites show their chords right
  in the app; the others open in a new tab. Songs from any site can be pasted as text. Marks like `1.` and `R:` become verses and the chorus. A page that has a tab, the words and remarks all in one is
  taken apart: the tab plays, the words stand on their own.
- **The same on every device**: the key, the capo, the scrolling speed and the chord shapes you pick for a song. Changes made without internet follow once you are back online.
- **Capo**: move it to another fret, or take it off, and the chords change so that the song sounds the same.
- **Less scrolling**: on a wide screen a song goes into two columns when all of it then fits. Longer songs scroll by themselves, at a speed kept for each song.
- **Chord charts**: tap a chord to see where the fingers go and other ways to play it, or open all chords of the song above the words. A song can bring its own shapes with `{define: …}`. For guitar,
  ukulele and mandolin, also left-handed, and without internet.
- **Both in one song**: paste a song and Guitarstack finds its chords and its tab by itself. Chords and tabs you save separately pair up by title and artist, and one switch moves between them.
- **YouTube**: add a video to a song. Start it and the chords scroll along, and the tab follows it once you set where the first bar starts.
- **Set lists**: put songs in the order you play them. A song can have its own key in each set list. Go to the next one with a swipe, a button, or a pedal that presses the arrow keys. They work
  without internet too.
- **On paper**: print a set list, your favourites or all songs, or save them as a PDF, with a numbered list of contents and, if you like, the chord charts of each song. Songs come in the key you play
  them in, and long ones go into two columns.
- **Without internet**: chord sheets open on your phone or computer with no connection. The songs are saved when you open the list and removed when you log out. Playable tabs too: choose "Keep
  offline" on each tab you want to have with you. Guitarstack needs an https address for this. On an iPhone or iPad, add it to the Home Screen, then open it from there once and log in.

![A tab with the player bar below it: play, loop, count in, metronome and speed](docs/screenshots/tab.png)

On a phone:

<p>
  <img src="docs/screenshots/phone-songs.png" width="32%" alt="The list of songs">
  <img src="docs/screenshots/phone-set-list.png" width="32%" alt="A set list with five songs in order">
  <img src="docs/screenshots/phone-song.png" width="32%" alt="A song opened from a set list, with Previous and Next">
</p>

There is a light mode too. Guitarstack follows the setting of your device:

![The same song in light mode](docs/screenshots/song-light.png)

## Start

```bash
cp .env.example .env
docker compose up -d
```

This starts Guitarstack with Freetar. To go without Freetar:

```bash
docker compose -f compose.no-freetar.yaml up -d
```

Open http://localhost:8080 and create your account. The first account is the only one that can register.

Prefer the original apps side by side? The [`separate-apps`](https://github.com/DMNerd/guitarstack/tree/separate-apps) branch runs Freetar, Dissonance and It's MyTabs as they are.

## Optional parts

Guitarstack works without them. Freetar and single sign-on are strongly recommended.

### Freetar

[Our Freetar fork](https://github.com/DMNerd/freetar/tree/single-app) searches Ultimate Guitar. Its song pages get a **Save to Guitarstack** button, which opens the song on the paste page, ready to
check and save.

| File                      | Main search in Find | Getting a song                |
| ------------------------- | ------------------- | ----------------------------- |
| `compose.yaml`            | Freetar             | Press **Save to Guitarstack** |
| `compose.no-freetar.yaml` | Ultimate Guitar     | Copy the song and paste it    |

Freetar has no login, so put one in front before others can reach it.

### Tuning Visualizer

[Tuning Visualizer](https://github.com/DMNerd/tuning-visualizer) draws scales and chords on a fretboard. Set `TUNING_VISUALIZER_URL` in `.env` to the address of one, and songs and tabs get a **Show on
fretboard** link that opens it in a new tab with the tuning, capo and key, as you have set them for the song. A song also hands over its chords, so you can go through them there. That tab then follows
along: change the key or capo, tap a chord or open another song, and the fretboard shows it. In the song, each chord has its own link too. Without the address, the links are hidden.

A tuning is sent when the song spells it out (`D A D G B E`, from low to high) or uses a common name such as `Drop D`. Tabs show the link for tracks with 4 to 8 strings, once you are logged in.

### Single sign-on

Works with Authelia, Authentik and other OpenID Connect providers. Without it, you log in with an email and password.

1. Add a client to your provider with the redirect address `<PUBLIC_URL>/api/auth/oauth2/callback/oidc` and the scopes `openid profile email groups`.
2. Put the client secret in `secrets/oidc`.
3. Fill in the `OIDC_` lines in `.env` and run `docker compose up -d`.

For Authelia:

```yaml
- client_id: guitarstack
  client_name: Guitarstack
  client_secret: "<hash of the secret>"
  authorization_policy: two_factor
  require_pkce: true
  redirect_uris: ["https://guitar.example.com/api/auth/oauth2/callback/oidc"]
  scopes: [openid, profile, email, groups]
```

## Your files

Everything is in the data folder. Songs are [ChordPro](https://www.chordpro.org/) files in `songs/`, one per song. Deleted songs move to `songs/deleted`. Tabs are in `tabs/`.

A text tab shows which string and fret to play, but not how long a note lasts. Guitarstack works the timing out from the spacing, so playback is approximate. Slides, bends and hammer-ons are left out.

## Development

You need [Deno](https://deno.com/).

```bash
deno task build    # the web pages
deno task start    # http://localhost:47777
deno task check
deno task test
deno task e2e      # in a browser
```

`server/` is the server, `web/` the pages, and `shared/` the code both use to read songs and tabs.

Pushing a tag such as `v0.2.0` publishes the image.

## Licence

GPL-3.0-only. The tab player and the server started from [It's MyTabs](https://github.com/louislam/its-mytabs) by louislam, under the [MIT licence](licenses/its-mytabs-MIT.txt). Scores are drawn and
played by [alphaTab](https://alphatab.net/), and notes and keys are worked out by [microtonal](https://github.com/DMNerd/microtonal). Chord charts are drawn by
[SVGuitar](https://github.com/omnibrain/svguitar), with the shapes of [chords-db](https://github.com/tombatossals/chords-db).
