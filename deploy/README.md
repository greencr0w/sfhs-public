# Self-hosting with Docker and SWAG

The app runs as one container. It joins SWAG's Docker network and is reached through SWAG on its own subdomain; it publishes no ports of its own.

1. **Find SWAG's network.** Run `docker network ls` and note the network your SWAG container uses (often `swag_default` or `swag`).
2. **Get the code.** `git clone https://github.com/greencr0w/sfhs-public.git && cd sfhs-public`
3. **Save the network name, then build and start.**
   ```sh
   echo "SWAG_NETWORK=<that network>" > .env
   docker compose up -d --build
   ```
   Docker Compose reads `.env` every time, so updates use the same network. The build runs the test suite first; it stops if a test fails.
4. **Point SWAG at it.** Copy `deploy/eghs.subdomain.conf.sample` to SWAG's `/config/nginx/proxy-confs/eghs.subdomain.conf`, set `server_name` to your subdomain, add the subdomain to SWAG's certificate (`SUBDOMAINS` setting) and to Cloudflare DNS, then `docker restart swag`.
5. **Create the admin account.** Open the site and choose **Sign in**. The first account made becomes the admin, so do this straight away. Invite players from your account page.
6. **Check it.** Open `https://<subdomain>.<your domain>`. `docker inspect --format '{{.State.Health.Status}}' eghs` should say `healthy`.

**Updating:** `git pull && docker compose up -d --build`. The `eghs-data` volume survives updates.

**Backups:** the database (`eghs.db`) is on the `eghs-data` volume. The server writes a nightly copy to `backups/` on the same volume and keeps 7. Copy that folder off the machine now and then, for example `docker cp eghs:/data/backups ./eghs-backups`. **Export all** in the app still works as a second copy.

**Forgotten passwords:** the admin opens their account page, picks the user and sends them the password reset link. If the admin forgets theirs, stop the container and delete the volume's `eghs.db` only as a last resort (it removes every account); restoring a backup is better.

**Local test without SWAG:** no compose edits needed.
```sh
docker build -t eghs .
docker run -d --name eghs-test -p 8080:8080 -v eghs-test-data:/data -e COOKIE_SECURE=false eghs
```
Open http://localhost:8080 (or `http://<this computer's address>:8080` from another device on your network). `COOKIE_SECURE=false` is only for plain http; without it, sign-in won't stick on other devices. Remove it with `docker rm -f eghs-test`.

**Troubleshooting**
- *"network swag_default declared as external, but could not be found"*: the name in `.env` doesn't match `docker network ls`.
- *502 Bad Gateway from SWAG*: the app container isn't on SWAG's network, or `docker logs eghs` shows it failed to start.
- *Sign-in works but you're signed out on every page load*: the site is being served over plain http while `COOKIE_SECURE` is on. Use https through SWAG.
- *Players can't connect to a room*: make sure the proxy config passes WebSockets (the sample config does, through SWAG's `proxy.conf`).
