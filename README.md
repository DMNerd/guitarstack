# Guitarstack: separate apps

This branch runs Freetar, Dissonance and It's MyTabs side by side. The single app that replaces them is on [`main`](https://github.com/DMNerd/guitarstack).

Search for songs, keep a chord songbook and play tabs, all on your own server.

| App | What it does | Default address |
|---|---|---|
| [Freetar](https://github.com/DMNerd/freetar) | Searches Ultimate Guitar | http://localhost:8083 |
| [Dissonance](https://github.com/DMNerd/dissonance) | Songbook with chords over lyrics | http://localhost:8081 |
| [It's MyTabs](https://github.com/DMNerd/its-mytabs) | Plays Guitar Pro and MusicXML tabs | http://localhost:8082 |

Song pages in Freetar get two buttons: **Save to Dissonance** and, for guitar and bass tabs, **Save to It's MyTabs**.

## Start

```bash
git clone -b separate-apps https://github.com/DMNerd/guitarstack.git
cd guitarstack
cp .env.example .env
docker compose up -d
```

Open It's MyTabs first and create your account. The first account is the owner.

Dissonance starts without a login, so anyone who can reach it can edit your songs. The stack listens on 127.0.0.1 only until you change `BIND`. Before opening it to others, add a login with `compose.oidc.yaml` and put HTTPS in front ([example](examples/Caddyfile)).

With sign-in for Dissonance (put the client secret in `secrets/oidc`):

```bash
docker compose -f compose.yaml -f compose.oidc.yaml up -d
```

With rootless Podman, add `-f compose.podman.yaml`.

## Tabs saved to It's MyTabs

Text tabs show which string and fret to play, but not how long each note lasts. The converter keeps the strings and frets and estimates the timing from the spacing, so playback is approximate. Slides, bends and hammer-ons are left out.

## How it fits together

The gateway gives each app a port and serves the save pages under `/bridge/`. Each save page runs on the address of the app that receives the song, so it uses that app's own sign-in.

## Development

Clone the forks next to this folder, then:

```bash
npm ci && npm test
docker compose -f compose.yaml -f compose.build.yaml up --build
```

Each fork keeps `main` identical to the original project. Guitarstack's changes are on the `guitarstack` branch. Pushing a tag such as `gs-0.24.0-1` there publishes the image `0.24.0-1`; pushing `v0.1.0` here publishes the gateway.

## Licence

GPL-3.0-only. Freetar and Dissonance are GPL-3.0, It's MyTabs is MIT. Thanks to [kmille](https://github.com/kmille/freetar), [wilderMann](https://github.com/wilderMann/dissonance) and [louislam](https://github.com/louislam/its-mytabs).
