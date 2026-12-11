# Genesis Terminal 0.2.0 (beta)

The first release under the Genesis Terminal name: an unofficial hacking simulator for Esper Genesis, with Starfinder 1e rules as well. This release covers stages 1 to 5 of the build plan.

## New since 0.1.0-alpha

**Getting started**
- 6-step tutorial on the run screen, a How to play page, and a welcome panel for first-time GMs.
- Templates: Personal Datapad, Corporate Office, Starship Systems, Military Black Site and the big demo network.
- Templates can be shared on your own server.

**Rules**
- Rule sets: Esper Genesis, Esper Genesis using the Master Technician's Guide device ratings, and Starfinder 1e.
- Optional rules: Dynamic Hacking (a lead hacker plus assists) and class options (Cybermancer, Engineer).

**Table experience**
- Sound cues.
- A new hacker-console look:
  - an optional CRT effect;
  - circuit-board map with live data traces;
  - node plates with status lights;
  - SYSLOG log;
  - new icons.
- Phone, tablet and touch layouts.
- Images, audio and video links show inside data files.

**Install and offline**
- Install it as an app. Table mode works offline once loaded.

**Online play fixes**
- A wrong room code now says so and stops retrying.
- Invite links can be pasted into Join.
- Play online reopens the network's existing room.
- The roll bonus is filled in from Int + proficiency.

## Upgrading a self-hosted server
Pull and rebuild: `docker compose up -d --build`. Saved networks and accounts carry over. If you run behind SWAG, set `SWAG_NETWORK` in `.env` (see deploy/README.md).

## Licence
CC BY-SA 4.0, following the original Starfinder Hacking Simulator's notice. Icons come from game-icons.net under CC BY 3.0; see Credits in the app.
