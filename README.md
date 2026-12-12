# Genesis Terminal

[![CI](https://github.com/greencr0w/sfhs-public/actions/workflows/ci.yml/badge.svg)](https://github.com/greencr0w/sfhs-public/actions/workflows/ci.yml)
[![Docker image](https://github.com/greencr0w/sfhs-public/actions/workflows/docker-publish.yml/badge.svg)](https://github.com/greencr0w/sfhs-public/pkgs/container/genesis-terminal)
[![Licence: CC BY-SA 4.0](https://img.shields.io/badge/licence-CC%20BY--SA%204.0-green)](LICENSE)

**A hacking simulator for tabletop RPGs.** The GM builds a computer network out of nodes; the players hack their way through it on a green-screen terminal, live at the table or online from their own devices. Built for **Esper Genesis** (5e sci-fi), with **Starfinder 1e** rules too, in the spirit of the original Starfinder Hacking Simulator by Liam Harland.

![The GM's run screen: a corporate network part-way through a hack, with the selected node's check panel and the intrusion log](docs/screenshots/run.jpg)

> Unofficial fan tool, not affiliated with or endorsed by the publishers of Esper Genesis or Starfinder.

## Contents

- [Features](#features)
- [Screenshots](#screenshots)
- [Quick start](#quick-start)
- [Game systems](#game-systems)
- [Development](#development)
- [Status](#status)
- [Credits and licence](#credits-and-licence)

## Features

**For the GM**
- **Network editor.** Drag-and-link node map with grid snap. Entry, Directory, Firewall and Root nodes; Data files and Controls (doors, cameras, turrets, robots, ships); Security Daemons; skill and tool checks; Reveal, Diagnose and Search specials. Passwords, concealed and members-only nodes.
- **Countermeasures.** Silent or loud Alarms, Feedback, Shockgrid, Lockout, Purge Protocol, Trace (in rounds or real seconds), Fake Shell decoys and hostile Threat programs with integrity and damage by tier. Choose what each one guards and when it fires.
- **Run screen.** See everything, including decoys and real file text. Next round, open or lock, reveal or hide, fire or switch off countermeasures, grant root, restore wiped data, manage hackers' Int, proficiency and CP, undo and reset.
- **Puzzles (ICE minigames).** Put a port knock, cipher rotors, a passphrase, packet routing, firewall rules, a signal sweep, packet crafting or IDS thresholds on any node. The puzzle can be needed as well as the check, instead of it, or be the only way in with checks earning hints. Answers stay on the GM's side.
- **Techno-arcana.** Esper powers can ward any node: a Magnetic Seal (DC +10), a System Lock (the DC becomes the esper's save DC), Programmed and Sensor Triggers that go off when the node opens, an Illusory Design hiding a node, and a homebrew negation lattice that no hack gets through. Players use Esper Sense, Investigation to find triggers, Lore to identify a ward, a hacker's kit (at disadvantage unless Black Hat is running) to hack it, the password, Lock Breaker, or Unravel Effect at the right rank. Try the **Esper Vault** template. The same wards work in the 5e lockpicking sim as spells; see [docs/arcana.md](docs/arcana.md).
- **Templates and tutorial.** Start from a ready-made network (Personal Datapad, Corporate Office, Starship Systems, Military Black Site, ICE Gauntlet, Esper Vault, or a showcase that uses every node type). The tutorial coaches a first-time GM through their first hack.
- **Saving.** Autosave, the last 10 versions, export and import with validation. Signed-in GMs' networks sync to the server, and they can share networks as templates.

**For the players**
- **Hacking.** Roll 1d20 or 2d20 with advantage or disadvantage, or type your own total. Situation modifiers (credentials, physical port, Master Hacker, rushing, poor relay and more) adjust the DC or the roll.
- **Root access** from the Root node, or by beating a node's DC by its root threshold. With root, modules open without checks and countermeasures stop firing.
- **A player view that holds no secrets.** It is built only from the filtered view: no passwords, puzzle answers, hidden nodes, decoy status or GM-only log lines.
- **Phones and tablets.** Layouts for small screens; installable as an app, and table mode works offline.

**Online play**
- **Rooms with a six-letter code.** The GM presses **Play online**; players choose **Join** and enter the code. Everyone sees changes live.
- **Roles enforced by the server.** Spectators can watch, hackers can hack, only the GM uses GM controls. The server sends players only the filtered view and checks that hackers aim only at nodes they've found.
- **Secret rolls** (the server rolls, players see only ACCESS GRANTED or DENIED) and **one check per round** (on by default).
- **Accounts by invite link.** The first person to sign in becomes the admin, who can invite players and make password reset links.

**Atmosphere**
- Hacker-console look with circuit-trace links, a live SYSLOG, optional CRT, static and glitch effects, and Web Audio sound cues. All of it can be switched off, and there is a reduce-motion setting.

## Screenshots

| Library and templates | Network editor |
| --- | --- |
| ![The network library, with the tutorial and ready-made templates](docs/screenshots/library.jpg) | ![The editor with a data node selected and its settings in the side panel](docs/screenshots/editor.jpg) |

**Player window.** What players see on a second screen or their own device: only the nodes they've found, and the log without GM-only lines.

![The player window showing the same hack as the run screen, with undiscovered nodes hidden](docs/screenshots/player.jpg)

## Quick start

### Run it with Docker (recommended)

A ready-built image is published to the GitHub Container Registry for `amd64` and `arm64` on every change:

```sh
docker run -d --name genesis-terminal -p 8080:8080 -v gt-data:/data \
  -e COOKIE_SECURE=false ghcr.io/greencr0w/genesis-terminal
```

Open http://localhost:8080 and choose **Sign in**: the first account becomes the admin. (`COOKIE_SECURE=false` is only for plain http; leave it out behind an https proxy.)

### Self-host behind a reverse proxy

The included [`docker-compose.yml`](docker-compose.yml) runs the published image behind [SWAG](https://docs.linuxserver.io/general/swag) on its own subdomain. On the server you only need that file and a `.env`:

```sh
curl -fsSLO https://raw.githubusercontent.com/greencr0w/sfhs-public/selected-files/docker-compose.yml
curl -fsSL -o .env https://raw.githubusercontent.com/greencr0w/sfhs-public/selected-files/.env.example
# set SWAG_NETWORK in .env, then:
docker compose pull && docker compose up -d
```

Updating is the same `docker compose pull && docker compose up -d`. [deploy/README.md](deploy/README.md) covers the SWAG config, image tags and rollbacks, backups, building from source and troubleshooting.

### Run from source

Needs Node.js 22.5 or newer (the server uses the built-in `node:sqlite`).

```sh
npm install && npm run build && npm start    # http://localhost:8080, data in ./data
```

## Game systems

| Rules | Checks |
| --- | --- |
| **Esper Genesis** | DC by tier (below), Intelligence (Computers); homebrew for Security, Wipe, Trace and matrix combat |
| **Esper Genesis (Master Technician's Guide)** | Device ratings 0 to 4, DC 10 + firewall + rating |
| **Starfinder 1st edition** | DC 13 + 4 × tier, root at +20, no advantage |

Optional rules: **Dynamic Hacking** (a lead hacker with Hack, Deceive and Process approaches, assisted by support hackers; CP loss from countermeasures) and **class options** (Cybermancer/Technomancer and Engineer/Mechanic abilities).

<details>
<summary>Esper Genesis DCs by tier</summary>

| Tier | Example | Node DC | Root DC |
| --- | --- | --- | --- |
| 0 | Public kiosk, basic terminal | 10 | 10 |
| 1 | Personal datapad | 12 | 17 |
| 2 | Standard ship door | 13 | 18 |
| 3 | Corporate workstation | 15 | 20 |
| 4 | Local security hub | 15 | 20 |
| 5 | Starship mainframe | 18 | 26 |
| 6 | Military facility | 18 | 26 |
| 7 | Planetary defence network | 21 | 31 |
| 8 | Megacorp server | 21 | 31 |
| 9 | Crucible-linked AI | 25 | 35 |
| 10 | Orbital station core | 25 | 35 |

A Firewall's DC is its tier DC + 2 and a Root node's is the root DC. While a Security Daemon is active every other DC is +2. A custom DC replaces the tier DC (the Security Daemon bonus still applies). Meeting the DC is a success. Every number is a per-network setting in the editor.

</details>

## Development

```sh
npm install
npm run dev          # app at http://localhost:5173
npm run dev:server   # online-play server on :8080 (run alongside dev; /api and /ws are proxied)
npm test             # rules, server and cheat tests
npm run typecheck
npm run build        # production build into dist/ and server/dist/
npm start            # app and server on http://localhost:8080
```

```
src/engine/      Game-neutral rules core: network graph, sessions, discovery, failure counter,
                 player view (what players may see), export/import with validation
src/rulesets/    One module per game system: esper-genesis/, esper-genesis-mtg/, starfinder-1e/
src/app/         React app: library, editor, GM run screen, player view, icons, styles
server/src/      Online-play server: accounts (scrypt, cookie sessions), invites, network sync with
                 versions, rooms over WebSockets, SQLite storage (node:sqlite), nightly backups
test/            Engine, ruleset, server and anti-cheat tests, plus a contract suite every ruleset must pass
deploy/          Self-hosting guide and SWAG proxy config
docs/            Screenshots and release notes
```

The core never mentions a game. A ruleset supplies tiers and DCs, the check model, skills and icons, settings, terminology and log wording. To add a game system, add a module under `src/rulesets/`, list it in `src/rulesets/index.ts`, and the contract tests run against it automatically.

Every change to a session is an action (`src/engine/actions.ts`); table mode and the server run the same reducer, and the server checks the person's role first. `playerView()` in `src/engine/visibility.ts` builds the player's copy of the game.

Server settings (environment variables): `PORT` (8080), `DATA_DIR` (`./data`, `/data` in Docker), `COOKIE_SECURE` (on when `NODE_ENV=production`; set `false` only for plain-http testing), `TRUST_PROXY` (on in production; reads the client address from `CF-Connecting-IP` or `X-Forwarded-For` for rate limits).

**Releases.** Every push to `selected-files` publishes `ghcr.io/greencr0w/genesis-terminal:latest`. Pushing a version tag (`git tag v0.3.0 && git push origin v0.3.0`) also publishes `0.3.0` and `0.3`. Release notes live in [docs/release-notes/](docs/release-notes/).

## Status

Beta: stages 1 to 5 of the build plan are done. Still open: proof of the original CC BY-SA notice (the creator has been asked), stand-in icons for Investigation, Fake Shell and Threat, and playtesting the homebrew numbers.

## Credits and licence

Licensed under **Creative Commons Attribution-ShareAlike 4.0** ([CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)); see [LICENSE](LICENSE).

- **Original simulator:** Starfinder Hacking Simulator by Liam Harland (liam027), [github.com/liam027/sfhs-public](https://github.com/liam027/sfhs-public). The original creator declared the project dead and released it under CC BY-SA 4.0 in a notice on its former Heroku page. This is a new build that adapts its design, node types and behaviour, and it has been changed. This repository is a fork of the original; the 2020 code sample is still in its git history.
- **Icons:** [game-icons.net](https://game-icons.net), CC BY 3.0 unless marked CC0; artists listed in [src/app/icons/CREDITS.txt](src/app/icons/CREDITS.txt). Recoloured, and the skill icons renamed for Esper Genesis.
- **Fonts:** VT323 by Peter Hull, Orbitron by Matt McInerney and Share Tech Mono by Carrois Apostrophe, all SIL Open Font License 1.1.
- **Esper Genesis** and **Starfinder** belong to their publishers. Rules here are described in our own words and include homebrew. Starfinder is a trademark of Paizo Inc.; this app is not published, endorsed or approved by Paizo.
