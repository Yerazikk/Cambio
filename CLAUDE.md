# Cambio

## Where this actually runs

> **Cutover status: the code is in, the DNS is not.** Everything below
> describes the shape the repo is now built for. Until `www` is pointed at
> Vercel and `socket.onlinecambio.com` is added on Render, the live site is
> still one Render process serving everything from
> <https://cambio-p68f.onrender.com>, which keeps working unchanged — the
> client falls back to same-origin whenever `VITE_WS_URL` is unset. The
> remaining steps are in `docs/DEPLOY.md`.

**Two hosts, one site.** The static client ships from Vercel and the game
socket stays on Render:

| | host | serves |
|---|---|---|
| `www.onlinecambio.com` | Vercel | `/`, `/how-to-play`, every asset |
| `socket.onlinecambio.com` | Render, service `cambio`, free plan | `/ws` only |

The split is there because Render's free plan sleeps after 15 idle minutes.
While one process served the pages too, a crawler or a first-time visitor
could be made to wait out a cold start before seeing a word; now only someone
actually starting a game can be.

**The Render origin still serves its own full copy of the client** at
<https://cambio-p68f.onrender.com>, and that is deliberate — it keeps `npm run
dev`, the e2e suite and a direct-to-origin check all working on one code path.
It is a fallback, not the address anyone is given.

**Domain: `onlinecambio.com`.** DNS is at Cloudflare and the zone is checked in
as `onlinecambio.com.zone` — edit that file and re-import it rather than
clicking records into the Cloudflare UI, so the repo stays the record of what
the zone should be. Both `www` and `socket` are **DNS-only (grey cloud)**:
Vercel is already a CDN with its own certificate, and Render cannot verify a
domain or issue a certificate while Cloudflare proxies in front of it. The bare
domain is the one proxied record, parked on a reserved IP so a Cloudflare
Redirect Rule can bounce it to `www`.

Render's docs require a **CNAME**, never an A record to its load balancer IP.

**`railway.toml` is not live, and Railway is not the host.** Railway is still
connected to this repo's GitHub and still builds every push to `main`, which
means `gh api repos/.../deployments` shows a long unbroken run of successful
Railway deploys and nothing from Render at all. That listing is a decoy: the
Railway service has no domain attached, so it serves no one. Do not infer the
host from GitHub deployment records. The live hosts are the two above.

## The rule book exists three times

`docs/RULES.md` is the reference. The engine, the in-game help
(`client/src/components/RulesHelp.tsx`) and the public rules page
(`client/how-to-play.html`) all have to agree with it, so **change RULES.md
first and then follow it into the other two.** The public page states the
defaults and names the lobby setting wherever a rule can be changed — if you
change a default in `shared/src/rules.ts`, that page is now wrong.

The page is deliberately plain HTML outside the React app, served at
`/how-to-play` by an explicit route in `server/src/server.ts` (with
`/how-to-play.html` redirected onto it so the content has one address). It is
a second Vite entry; keep its content in the HTML rather than moving it into a
component, because being readable without running JavaScript is the whole
point of it.

## Things that bite

**The client is told where its socket is, and exactly one build sets it.**
`VITE_WS_URL` is baked in at build time by `client/vite.config.ts`. Unset means
same-origin, which is the truth in dev and on the Render origin; the Vercel
build sets it to `wss://socket.onlinecambio.com/ws`. A Vercel build *without*
it **fails the build on purpose** — that guard is what replaces the old
same-origin guarantee, so a bundle that dials a host answering nothing can
never ship. Do not "fix" that error by deleting the check.

Because the page and the socket are no longer same-origin, the server now
checks `Origin` against `ALLOWED_ORIGINS` (comma-separated; unset accepts any).
Set it on the socket service. A browser cannot forge `Origin`, so this stops
another site embedding the game; it is no defence against a non-browser client,
which just omits the header.

Room state is a `Map` in the room manager, so **a second instance would strand
players** who share a room code across copies. Keep it single-instance.

Do not set `NODE_ENV=production` as a build-time env var on the host. `npm`
would skip `devDependencies`, and `typescript` and `vite` are what build the
bundle, so the build fails.

The free plan **spins the service down after 15 idle minutes**, and the next
visitor pays the cold start. There is deliberately no keep-warm cron: holding
one service awake costs 744 of the account's 750 free instance-hours in a
31-day month, and this account runs other free services that need those hours.
So the cold start is accepted on the game, and designed around everywhere else.

Caching at Cloudflare's edge is **not** part of this and should not be added:
`www` is grey-clouded so Vercel's own edge does that job, and the apex is the
only proxied record.
