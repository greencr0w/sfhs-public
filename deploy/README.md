# Self-hosting with Docker and SWAG

The app runs as one container. It joins SWAG's Docker network and is reached through SWAG on its own subdomain; it publishes no ports of its own.

The image is built and published automatically to the GitHub Container Registry as `ghcr.io/greencr0w/genesis-terminal`, so the server doesn't need the source code or a build.

1. **Find SWAG's network.** Run `docker network ls` and note the network your SWAG container uses (often `swag_default` or `swag`).
2. **Get the compose file.** In a new folder on the server:
   ```sh
   mkdir genesis-terminal && cd genesis-terminal
   curl -fsSLO https://raw.githubusercontent.com/greencr0w/sfhs-public/selected-files/docker-compose.yml
   curl -fsSL -o .env https://raw.githubusercontent.com/greencr0w/sfhs-public/selected-files/.env.example
   ```
   Edit `.env` and set `SWAG_NETWORK` to the network from step 1. Docker Compose reads `.env` every time, so updates use the same settings.
3. **Pull and start.**
   ```sh
   docker compose pull && docker compose up -d
   ```
   If the pull says *denied* or *unauthorized*, the package is still private: see **Private image** below.
4. **Point SWAG at it.** Download [`eghs.subdomain.conf.sample`](eghs.subdomain.conf.sample) to SWAG's `/config/nginx/proxy-confs/eghs.subdomain.conf`, set `server_name` to your subdomain, add the subdomain to SWAG's certificate (`SUBDOMAINS` setting) and to Cloudflare DNS, then `docker restart swag`.
5. **Create the admin account.** Either set `GM_USERNAME` and `GM_PASSWORD` in `.env` before starting (see **Preset GM account** below), or open the site and choose **Sign in**: with no preset GM, the first account made becomes the admin, so do this straight away. Then make player accounts or invite links from your account page.
6. **Check it.** Open `https://<subdomain>.<your domain>`. `docker inspect --format '{{.State.Health.Status}}' eghs` should say `healthy`.

**Updating:** in the same folder, `docker compose pull && docker compose up -d`. The `eghs-data` volume survives updates. Run `docker image prune` now and then to remove old images.

**Already running it from a git clone?** Stay in that folder so Docker Compose keeps using the same data volume (the volume's name starts with the folder name):
```sh
git pull && docker compose pull && docker compose up -d
```
From then on, updates are just `docker compose pull && docker compose up -d`. If you'd rather move to a new folder, put `COMPOSE_PROJECT_NAME=<old folder name>` in the new `.env` so it finds the old volume (`docker volume ls` shows it as `<old folder name>_eghs-data`).

**Choosing a version:** `GENESIS_TAG` in `.env` picks the image tag.

| Tag | What it is |
| --- | --- |
| `latest` (default) | The newest build of the `selected-files` branch |
| `0.3.0`, `0.3` | A tagged release (published when a `v0.3.0` git tag is pushed) |
| `sha-1a2b3c4` | One exact build; use it to pin or roll back |

To roll back, set `GENESIS_TAG` to an older tag (listed on the [package page](https://github.com/greencr0w/sfhs-public/pkgs/container/genesis-terminal)) and run `docker compose up -d`. Images are built for `amd64` and `arm64` (Raspberry Pi 4/5 and Apple silicon).

**Private image:** new GitHub packages start private. Either make it public once (GitHub, your profile, **Packages**, `genesis-terminal`, **Package settings**, **Change visibility** to Public), or sign the server in to the registry with a [personal access token](https://github.com/settings/tokens) (classic, `read:packages` scope only):
```sh
echo <token> | docker login ghcr.io -u greencr0w --password-stdin
```

**Backups:** the database (`eghs.db`) is on the `eghs-data` volume. The server writes a nightly copy to `backups/` on the same volume and keeps 7. Copy that folder off the machine now and then, for example `docker cp eghs:/data/backups ./eghs-backups`. **Export all** in the app still works as a second copy.

**Preset GM account:** set these in `.env` (or the container's environment) and the server makes that account an admin on every start:

| Variable | What it does |
| --- | --- |
| `GM_USERNAME` | The GM's username. Leave it unset to keep the "first sign-in becomes admin" behaviour. |
| `GM_PASSWORD` | The GM's password (8+ characters). In `.env`, wrap it in single quotes if it contains `$`, `#` or spaces. |
| `GM_PASSWORD_HASH` | Instead of `GM_PASSWORD`: a hash, so the plain password isn't stored on the server. In `.env`, wrap it in single quotes. |
| `GM_USERNAME_FILE`, `GM_PASSWORD_FILE`, `GM_PASSWORD_HASH_FILE` | Read the value from a file instead, for Docker secrets (see the comments in `docker-compose.yml`). |

To make a hash: `docker run --rm -it ghcr.io/greencr0w/genesis-terminal node server/dist/server.mjs hash-password`, type the password and press Enter, then copy the line it prints. (From a source checkout: `npm run build:server && node server/dist/server.mjs hash-password`.)

How it treats an existing database: if the username doesn't exist yet it is created as an admin, alongside any admin you already have. If it exists, it is made an admin, and if its password differs from the one configured, the password is replaced and its old sign-ins end. The environment always wins, so change the GM's password there rather than in the app. Remove the variables to stop managing the account; it keeps its last password. If a setting is wrong (say, a username with no password), the container stops and the log says why: `docker logs eghs`.

**Player accounts with passwords:** on the account page, the admin can make a player account with a password under **Make a player account** (there's a **Generate** button for a random one) and hand out the username and password before the game. **Set password** next to a user replaces their password and signs them out everywhere. Invite links still work as before.

**Forgotten passwords:** the admin opens their account page, picks the user and sends them the password reset link. If the admin forgets theirs, set `GM_USERNAME` (their username) and a new `GM_PASSWORD` in `.env` and run `docker compose up -d`. As a last resort, stop the container and delete the volume's `eghs.db` only as a last resort (it removes every account); restoring a backup is better.

**Local test without SWAG:** no compose file needed.
```sh
docker run -d --name eghs-test -p 8080:8080 -v eghs-test-data:/data -e COOKIE_SECURE=false ghcr.io/greencr0w/genesis-terminal
```
Open http://localhost:8080 (or `http://<this computer's address>:8080` from another device on your network). `COOKIE_SECURE=false` is only for plain http; without it, sign-in won't stick on other devices. Remove it with `docker rm -f eghs-test`.

**Building from source:** if you'd rather build the image yourself (or you've changed the code), clone the repository, create `.env` as above, and run
```sh
docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build
```
The build runs the test suite first and stops if a test fails.

**Troubleshooting**
- *"network swag_default declared as external, but could not be found"*: the name in `.env` doesn't match `docker network ls`.
- *502 Bad Gateway from SWAG*: the app container isn't on SWAG's network, or `docker logs eghs` shows it failed to start.
- *Sign-in works but you're signed out on every page load*: the site is being served over plain http while `COOKIE_SECURE` is on. Use https through SWAG.
- *"denied" or "unauthorized" on pull*: the package is private; see **Private image** above.
- *"no matching manifest" on pull*: the server isn't amd64 or arm64; build from source instead.
- *Players can't connect to a room*: make sure the proxy config passes WebSockets (the sample config does, through SWAG's `proxy.conf`).
