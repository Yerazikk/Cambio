# Cambio

## Where this actually runs

**Two hosts, one site.** The static client ships from Vercel and the game
socket stays on Render:

| | host | serves |
|---|---|---|
| `onlinecambio.com` *(canonical)* | Vercel | `/`, `/how-to-play`, every asset |
| `www.onlinecambio.com` | Vercel | 308 redirect to the apex |
| `socket.onlinecambio.com` | Render, service `cambio`, free plan | `/ws` only |

**The bare domain is canonical, not `www`.** Every canonical tag, `og:url`,
JSON-LD `@id` and sitemap entry says `https://onlinecambio.com`, and Vercel
does the `www` redirect itself — so no Cloudflare Redirect Rule is involved
any more. If you change the canonical host, those four things move together or
Google is given contradictory signals.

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
the zone should be — with one documented exception, the apex CNAME, which a
BIND import cannot express alongside the apex TXT records and so has to be set
in the UI. Every record is **DNS-only (grey cloud)**:
Vercel is already a CDN with its own certificate, and Render cannot verify a
domain or issue a certificate while Cloudflare proxies in front of it. Nothing
is proxied now; the parked apex record and its Redirect Rule are both gone.

Render's docs require a **CNAME**, never an A record to its load balancer IP.

## The rule book exists three times

`docs/RULES.md` is the reference. The engine, the in-game help
(`client/src/components/RulesHelp.tsx`) and the public rules page
(`client/how-to-play.html`) all have to agree with it, so **change RULES.md
first and then follow it into the engine.** The public page states the
defaults and names the lobby setting wherever a rule can be changed — if you
change a default in `shared/src/rules.ts`, that page is now wrong.

**Both player-facing copies are mine to change: do not edit
`client/how-to-play.html` or `client/src/components/RulesHelp.tsx` unless I
say to.** The page is the live site and the help is the `i` rule book players
read mid-round; both are wording I want to pick myself. So a rule change that
lands in RULES.md and the engine is finished work — **say plainly, at the end,
that the website rules and the in-game help were left alone, and what is now
out of date in each.** Flagging it is the deliverable; editing it is not. With
the page the same goes for anything that is only the page: copy, layout, SEO,
the metadata in its head.

The page is deliberately plain HTML outside the React app, served at
`/how-to-play` by an explicit route in `server/src/server.ts` (with
`/how-to-play.html` redirected onto it so the content has one address). It is
a second Vite entry; keep its content in the HTML rather than moving it into a
component, because being readable without running JavaScript is the whole
point of it.

## The legal pages

`client/terms.html` and `client/privacy.html`. Keep them short and plain, in
the ordinary style of other small game sites, with a TL;DR at the top of each.
The agreement notice stays small, at the bottom of the home screen.

**To do:** my developer name was taken off both pages on purpose. Add it back,
with a link, once my own website is finished. A contact email is still needed
too; until then the only contact is GitHub issues.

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

**The custom domains must stay attached to the Vercel project.** Detaching
`onlinecambio.com` from the project does not just unpublish it: DNS still
points at Vercel, so every request gets `DEPLOYMENT_NOT_FOUND` and the site is
down until it is re-attached. `vercel domains add onlinecambio.com cambio`
puts it back. Re-attaching also **clears the `www` redirect**, which then has
to be set again in Settings → Domains, so check that `www` still answers 308
rather than 200 afterwards.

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
