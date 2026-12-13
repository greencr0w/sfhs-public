<h1 align="center">Genesis Terminal</h1>

<p align="center"><em>Jack in. Break the ICE. Get out before the sysadmin sweep. A hacking simulator for tabletop RPGs.</em></p>

<p align="center">
  <a href="https://github.com/greencr0w/sfhs-public/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/greencr0w/sfhs-public/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/greencr0w/sfhs-public/pkgs/container/genesis-terminal"><img alt="Docker image" src="https://github.com/greencr0w/sfhs-public/actions/workflows/docker-publish.yml/badge.svg"></a>
  <img alt="Platforms: amd64, arm64" src="https://img.shields.io/badge/docker-amd64%20%7C%20arm64-1f6f3f">
  <img alt="Rules: Esper Genesis, Starfinder 1e" src="https://img.shields.io/badge/rules-Esper%20Genesis%20%7C%20Starfinder%201e-2fbf71">
  <a href="LICENSE"><img alt="Licence: CC BY-SA 4.0" src="https://img.shields.io/badge/licence-CC%20BY--SA%204.0-green"></a>
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#features">Features</a> ·
  <a href="#docker-image">Docker image</a> ·
  <a href="#screenshots">Screenshots</a> ·
  <a href="#game-systems">Game systems</a> ·
  <a href="deploy/README.md">Self-hosting</a> ·
  <a href="#development">Development</a>
</p>

![The GM's run screen: the Corporate Office network part-way through a hack, with heat at 3 of 6, the sysadmin sweep 5 rounds out, the security cameras selected and the intrusion log](docs/screenshots/run.jpg)

The GM builds a computer network out of nodes; the players hack their way through it on a green-screen terminal, live at the table or online from their own devices. Built for **Esper Genesis** (5e sci-fi), with **Starfinder 1e** rules too, in the spirit of the original Starfinder Hacking Simulator by Liam Harland.

> Unofficial fan tool, not affiliated with or endorsed by the publishers of Esper Genesis or Starfinder.

## At a glance

| | |
| --- | --- |
| 🗺️ **Network editor** | Drag-and-link node maps with every node type, countermeasure and special from the original simulator, plus templates and a tutorial. |
| 🧊 **ICE puzzles** | Ten minigames: port knock, cipher rotors, passphrase, packet routing, firewall rules, signal sweep, packet crafting, IDS thresholds, a code matrix and a signal trace. |
| 🎯 **Objectives** | Mark any node as a victory goal with loot, lore or intel. Players get a checklist and a full-screen OBJECTIVE COMPLETE. |
| 🔥 **Heat and sweep** | Failed checks build heat and a sysadmin sweep counts down. Either one puts the whole network on alert. |
| 🃏 **Table extras** | Heist planning before the run, a complications deck, a timing bar, edge puzzles that earn advantage, and a rival hacker racing the party. |
| 🔮 **Techno-arcana** | Esper wards on any node: seals, triggers that go off on opening, illusions, and the checks and powers that find and break them. |
| 🕶️ **Player view with no secrets** | Players only ever receive the filtered view: no passwords, puzzle answers, hidden nodes or GM-only log lines. |
| 🌐 **Online play** | Rooms with a six-letter code, roles enforced by the server, secret rolls and accounts by invite link. |
| 📟 **Atmosphere** | Circuit-trace links, a live SYSLOG, CRT, static and glitch effects and Web Audio sound cues. All optional. |

## Features

**For the GM**
- **Network editor.** Drag-and-link node map with grid snap. Entry, Directory, Firewall and Root nodes; Data files and Controls (doors, cameras, turrets, robots, ships); Security Daemons; skill and tool checks; Reveal, Diagnose and Search specials. Passwords, concealed and members-only nodes.
- **Converging routes.** Give a node more than one parent (Shift-drag, or Routes in on the node's panel), so two parts of a network can share one service. Players reach it once any one route is open: a hard firewall as a short cut, or a longer, easier way round. Try the **Two Ways In: Research Clinic** template.
- **Network logic.** Nodes that need two keys (other nodes open first), secret back-door routes found by Reveal, Search or the GM, Lockouts that freeze only their own section, Controls that open, switch off, reveal or lock other nodes, shared passwords players can retry elsewhere, and an optional sysadmin who re-secures the last node opened when the network goes on alert.
- **Countermeasures.** Silent or loud Alarms, Feedback, Shockgrid, Lockout, Purge Protocol, Trace (in rounds or real seconds), Fake Shell decoys and hostile Threat programs with integrity and damage by tier. Choose what each one guards and when it fires.
- **Run screen.** See everything, including decoys and real file text. Next round, open or lock, reveal or hide, fire or switch off countermeasures, grant root, restore wiped data, manage hackers' Int, proficiency and CP, undo and reset.
- **Puzzles (ICE minigames).** Put a port knock, cipher rotors, a passphrase, packet routing, firewall rules, a signal sweep, packet crafting, IDS thresholds, a code matrix (pick hex codes from a grid to fill the buffer) or a signal trace (follow a route that reroutes every few seconds) on any node. The puzzle can be needed as well as the check, instead of it, be the only way in with checks earning hints, or give an **edge**: solve it first for advantage on the check, with three tries and no failures for wrong answers. Answers stay on the GM's side.
- **Table extras** (all GM options, off by default).
  - **Heist planning:** before the run starts, the crew scouts the target (any fitting skill, a few checks against a DC you set). Intel maps a node, preps an exploit (DC −2), buys a hint or an edge. Sweeps, traces and the clock wait until you press **Start the run**.
  - **Complications deck:** draw a card every few rounds (or by hand): a shift change, a power flicker, a hot patch, a honeypot ping, a watchdog restart, a lucky break and more. Each one changes heat, a DC, the sweep or the next check.
  - **Timing bar:** stop the marker in the sweet spot for advantage on a check.
  - **Rival hacker:** a named rival works through the network a node a round towards its own target; counter-hack to stall them. Try the **Data Heist: Vanta Biotech** template, which uses all of these.
- **Objectives and a victory signal.** Tick "Victory goal" on any node, with loot, lore or intel entries players get when it is done. Or set what the run is for (root, break into a node, operate a control, or a GM tick), all or any, optionally hidden, optionally "jack out to finish". Players get a checklist, then a full-screen OBJECTIVE COMPLETE and the payload text you wrote.
- **Heat and the sysadmin sweep.** Failed checks build heat; a sweep counts down from the start of the run. Either one puts the network on alert and sets off every armed alarm and trace. Anyone in the party, spectators included, can distract the sysadmin to buy time.
- **Techno-arcana.** Esper powers can ward any node: a Magnetic Seal (DC +10), a System Lock (the DC becomes the esper's save DC), Programmed and Sensor Triggers that go off when the node opens, an Illusory Design hiding a node, and a homebrew negation lattice that no hack gets through. Players use Esper Sense, Investigation to find triggers, Lore to identify a ward, a hacker's kit (at disadvantage unless Black Hat is running) to hack it, the password, Lock Breaker, or Unravel Effect at the right rank. Try the **Esper Vault** template. The same wards work in the 5e lockpicking sim as spells; see [docs/arcana.md](docs/arcana.md).
- **Templates and tutorial.** Start from a ready-made network (Personal Datapad, Corporate Office, Starship Systems, Military Black Site, ICE Gauntlet, Esper Vault, Data Heist: Vanta Biotech, or a showcase that uses every node type). The tutorial coaches a first-time GM through their first hack.
- **Saving.** Autosave, the last 10 versions, export and import with validation. Signed-in GMs' networks sync to the server, and they can share networks as templates. Templates carry feature tags so you can see at a glance what each one uses.

**For the players**
- **Hacking.** Roll 1d20 or 2d20 with advantage or disadvantage, or type your own total. Situation modifiers (credentials, physical port, Master Hacker, rushing, poor relay and more) adjust the DC or the roll.
- **Root access** from the Root node, or by beating a node's DC by its root threshold. With root, modules open without checks and countermeasures stop firing.
- **A player view that holds no secrets.** It is built only from the filtered view: no passwords, puzzle answers, hidden nodes, decoy status or GM-only log lines.
- **Phones and tablets.** Layouts for small screens; installable as an app, and table mode works offline.

**Online play**
- **Rooms with a six-letter code.** The GM presses **Play online**; players choose **Join** and enter the code. Everyone sees changes live.
- **Roles enforced by the server.** Spectators can watch, hackers can hack, only the GM uses GM controls. The server sends players only the filtered view and checks that hackers aim only at nodes they've found.
- **Hidden DCs stay hidden.** When the GM hides DCs, any "N vs DC N" is stripped from the players' log too.
- **Secret rolls** (the server rolls, players see only ACCESS GRANTED or DENIED) and **one check per round** (on by default).
- **Accounts.** The GM account can be preset in the server settings; otherwise the first person to sign in becomes the admin. The admin can make player accounts with passwords ahead of the game, send invite links, and set or reset passwords.

**Atmosphere**
- Hacker-console look with circuit-trace links, a live SYSLOG, optional CRT, static and glitch effects, a red frame that closes in while a trace runs, code rain on victory, and Web Audio sound cues. All of it can be switched off, and there is a reduce-motion setting.

## Screenshots

**Player window.** What players see on a second screen or their own device: only the nodes they've found, their objectives, heat and the sweep, and the log without GM-only lines.

![The player window showing the same hack as the run screen, with undiscovered nodes hidden and the objectives checklist](docs/screenshots/player.jpg)

| Objective complete | ICE: cipher rotors |
| --- | --- |
| ![OBJECTIVE COMPLETE across the player window, with the loot, lore and intel the GM wrote in the objectives panel](docs/screenshots/objective-complete.jpg) | ![The ICE Gauntlet's Key Exchange node with three cipher rotors to align to the session key](docs/screenshots/puzzle-rotors.jpg) |
| **ICE: firewall rules** | **Network editor** |
| ![The Perimeter Firewall with a firewall-rules puzzle: three rule slots to set to the right protocols](docs/screenshots/puzzle-firewall.jpg) | ![The editor with the Real Ledger data node selected and its settings in the side panel](docs/screenshots/editor.jpg) |

**Table extras.** The Data Heist template mid-run: a honeypot complication just drawn, and the rival hacker Nyx one node from the vault.

![The GM run screen for Data Heist: Vanta Biotech, with heat at 2 of 7, the complications panel showing Honeypot Ping, and the rival Nyx one node from Project Lazarus Vault](docs/screenshots/extras-rival.jpg)

| Heist planning | ICE: code matrix |
| --- | --- |
| ![Planning before the run: the scout-the-target check, intel gathered, and the Lab Gateway prepped to DC 13](docs/screenshots/extras-planning.jpg) | ![The code matrix puzzle: a 5 by 5 grid of hex codes, the buffer and three target sequences](docs/screenshots/puzzle-matrix.jpg) |
| **Techno-arcana: Esper Sense** | |
| ![The Esper Vault template: Esper Sense has found a Sensor Trigger on the Archive Gateway, with the GM's ward controls](docs/screenshots/esper-sense.jpg) | |

**Library and templates.** Start from the tutorial or a ready-made network.

![The network library, with the tutorial and ready-made templates](docs/screenshots/library.jpg)

## Quick start

### Run it with Docker (recommended)

A ready-built image is published to the GitHub Container Registry for `amd64` and `arm64` on every change (see [Docker image](#docker-image)):

```sh
docker pull ghcr.io/greencr0w/genesis-terminal:latest
docker run -d --name genesis-terminal -p 8080:8080 -v gt-data:/data \
  -e COOKIE_SECURE=false ghcr.io/greencr0w/genesis-terminal:latest
```

Open http://localhost:8080 and choose **Sign in**: the first account becomes the admin. To preset the GM account instead, add `-e GM_USERNAME=gm -e GM_PASSWORD='…'` (details in [deploy/README.md](deploy/README.md#self-hosting-with-docker-and-swag)). (`COOKIE_SECURE=false` is only for plain http; leave it out behind an https proxy.)

### Komodo or docker compose

Paste [`deploy/komodo-stack.yml`](deploy/komodo-stack.yml) into a Komodo Stack (mode "UI Defined", Save, then Deploy), or run it with `docker compose up -d`:

```yaml
services:
  eghs:
    image: ghcr.io/greencr0w/genesis-terminal:latest
    container_name: eghs
    restart: unless-stopped
    ports:
      - "8080:8080"
    environment:
      COOKIE_SECURE: "false"   # plain http only; remove behind https
      # Optional preset GM account (Komodo: put these in the stack's Environment box).
      # Left empty, the first person to sign in becomes the admin.
      GM_USERNAME: ${GM_USERNAME:-}
      GM_PASSWORD: ${GM_PASSWORD:-}
      GM_PASSWORD_HASH: ${GM_PASSWORD_HASH:-}
    volumes:
      - eghs-data:/data

volumes:
  eghs-data:
```

Running the [5e Lockpicking Sim](https://github.com/greencr0w/5e-lockpicking-sim) (port 8081) or [5e Dungeon Puzzles](https://github.com/greencr0w/5e-dungeon-puzzles) (port 8082) too? Each has its own port, volume and sign-in cookie, so all three fit on one server.

### Self-host behind a reverse proxy

The included [`docker-compose.yml`](docker-compose.yml) runs the published image behind [SWAG](https://docs.linuxserver.io/general/swag) on its own subdomain. On the server you only need that file and a `.env`:

```sh
curl -fsSLO https://raw.githubusercontent.com/greencr0w/sfhs-public/selected-files/docker-compose.yml
curl -fsSL -o .env https://raw.githubusercontent.com/greencr0w/sfhs-public/selected-files/.env.example
# set SWAG_NETWORK in .env, then:
docker compose pull && docker compose up -d
```

Updating is the same `docker compose pull && docker compose up -d`. [deploy/README.md](deploy/README.md) covers the SWAG config, image tags and rollbacks, backups, building from source and troubleshooting.

### Docker image

| | |
| --- | --- |
| **Image** | [`ghcr.io/greencr0w/genesis-terminal`](https://github.com/greencr0w/sfhs-public/pkgs/container/genesis-terminal) (public, no login needed) |
| **Pull** | `docker pull ghcr.io/greencr0w/genesis-terminal:latest` |
| **Platforms** | `linux/amd64`, `linux/arm64` |
| **Tags** | `latest` and `edge` (tip of `selected-files`), `sha-<7 chars>` (an exact build), `0.3.0` and `0.3` (version tags) |
| **Port** | 8080 inside the container |
| **Data** | `/data` (SQLite database, nightly backups); mount a volume here |
| **Settings** | `COOKIE_SECURE`, `GM_USERNAME`, `GM_PASSWORD` or `GM_PASSWORD_HASH` (each also `*_FILE`), `TRUST_PROXY`, `PORT`; see [Development](#development) |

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
deploy/          Self-hosting guide, Komodo stack and SWAG proxy config
docs/            Screenshots and release notes
```

The core never mentions a game. A ruleset supplies tiers and DCs, the check model, skills and icons, settings, terminology and log wording. To add a game system, add a module under `src/rulesets/`, list it in `src/rulesets/index.ts`, and the contract tests run against it automatically.

Every change to a session is an action (`src/engine/actions.ts`); table mode and the server run the same reducer, and the server checks the person's role first. `playerView()` in `src/engine/visibility.ts` builds the player's copy of the game.

Server settings (environment variables): `PORT` (8080), `DATA_DIR` (`./data`, `/data` in Docker), `COOKIE_SECURE` (on when `NODE_ENV=production`; set `false` only for plain-http testing), `TRUST_PROXY` (on in production; reads the client address from `CF-Connecting-IP` or `X-Forwarded-For` for rate limits), and the optional preset GM account `GM_USERNAME` with `GM_PASSWORD` or `GM_PASSWORD_HASH` (each also as `*_FILE`; see [deploy/README.md](deploy/README.md)).

**Releases.** Every push to `selected-files` publishes `ghcr.io/greencr0w/genesis-terminal:latest`. Pushing a version tag (`git tag v0.3.0 && git push origin v0.3.0`) also publishes `0.3.0` and `0.3`. Release notes live in [docs/release-notes/](docs/release-notes/).

## Status

Beta: stages 1 to 5 of the build plan are done, plus objectives, heat and the sweep, techno-arcana, table extras and preset accounts.

Still open: proof of the original CC BY-SA notice (the creator has been asked), stand-in icons for Investigation, Fake Shell and Threat, and playtesting the homebrew numbers.

## Credits and licence

Licensed under **Creative Commons Attribution-ShareAlike 4.0** ([CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)); see [LICENSE](LICENSE).

- **Original simulator:** Starfinder Hacking Simulator by Liam Harland (liam027), [github.com/liam027/sfhs-public](https://github.com/liam027/sfhs-public). The original creator declared the project dead and released it under CC BY-SA 4.0 in a notice on its former Heroku page. This is a new build that adapts its design, node types and behaviour, and it has been changed. This repository is a fork of the original; the 2020 code sample is still in its git history.
- **Icons:** [game-icons.net](https://game-icons.net), CC BY 3.0 unless marked CC0; artists listed in [src/app/icons/CREDITS.txt](src/app/icons/CREDITS.txt). Recoloured, and the skill icons renamed for Esper Genesis.
- **Fonts:** VT323 by Peter Hull, Orbitron by Matt McInerney and Share Tech Mono by Carrois Apostrophe, all SIL Open Font License 1.1.
- **Esper Genesis** and **Starfinder** belong to their publishers. Rules here are described in our own words and include homebrew. Starfinder is a trademark of Paizo Inc.; this app is not published, endorsed or approved by Paizo.
