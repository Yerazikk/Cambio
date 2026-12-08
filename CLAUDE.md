# Cambio

## Where this actually runs

**Live site: <https://cambio-p68f.onrender.com> — Render, service `cambio`, free plan.**

**Domain: `onlinecambio.com`.** `www` is canonical and CNAMEs to the Render
service; the bare domain is a parked proxied record that Cloudflare redirects
to `www`. DNS is hosted at Cloudflare. The zone is checked in as
`onlinecambio.com.zone` — edit that file and re-import it rather than clicking
records into the Cloudflare UI, so the repo stays the record of what the zone
should be.

Render's docs require a **CNAME** at Cloudflare, never an A record to its load
balancer IP, and Cloudflare's SSL/TLS mode must be **Full (strict)** — Render
serves a real certificate, so strict is the honest setting.

**`railway.toml` is not live, and Railway is not the host.** Railway is still
connected to this repo's GitHub and still builds every push to `main`, which
means `gh api repos/.../deployments` shows a long unbroken run of successful
Railway deploys and nothing from Render at all. That listing is a decoy: the
Railway service has no domain attached, so it serves no one. Do not infer the
host from GitHub deployment records. The live host is Render, above.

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

The server is **one process**: it serves the built client and the WebSocket on
the same origin, deliberately, so the page and its socket can never disagree
about where the socket lives. The client carries no server URL at all. Splitting
the client onto a CDN or static host would break this.

Room state is a `Map` in the room manager, so **a second instance would strand
players** who share a room code across copies. Keep it single-instance.

Do not set `NODE_ENV=production` as a build-time env var on the host. `npm`
would skip `devDependencies`, and `typescript` and `vite` are what build the
bundle, so the build fails.

The free plan **spins the service down after 15 idle minutes**, and the next
visitor pays the cold start. `.github/workflows/keep-warm.yml` hits the Render
origin every five minutes to stop that; it deliberately calls
`cambio-p68f.onrender.com` and not `www`, since a request Cloudflare can answer
from its edge would let the origin sleep right through it. Note that an
always-awake service uses 744 of the account's 750 free instance-hours in a
31-day month, so this only works while `cambio` is the only free service
here — it leaves six hours of headroom, and nothing else.

Caching the site at Cloudflare's edge is worth doing for `/how-to-play` and the
assets, and does nothing for `/`. The game page is a React shell that is
useless without its socket, and a socket needs the origin awake — so the
landing page's speed is a keep-warm problem, not a caching one.
