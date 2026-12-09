# Deploying Cambio

Two hosts. The static client is on Vercel because it must answer instantly,
and the game socket is on Render because it is one stateful process and has
to stay that way.

| | host | serves | sleeps? |
|---|---|---|---|
| `www.onlinecambio.com` | Vercel | `/`, `/how-to-play`, assets | no |
| `socket.onlinecambio.com` | Render (`cambio`, free) | `/ws` | after 15 idle min |

The thing that makes this safe to attempt: **Render goes on serving its own
complete copy of the client.** `VITE_WS_URL` is unset there, so that build
falls back to same-origin and works exactly as it always did. Vercel is an
addition, not a replacement, and the rollback at the bottom is one DNS record.

---

## The cutover, in order

The order matters. Each step leaves the site working.

### 1. Give the socket its own name — site unaffected

Add to Cloudflare, from `onlinecambio.com.zone`:

```
socket  300  IN  CNAME  cambio-p68f.onrender.com.
```

**Grey cloud (DNS only).** Render cannot verify a domain or issue a
certificate through Cloudflare's proxy.

Then in Render → service `cambio` → Settings → Custom Domains, add
`socket.onlinecambio.com`. Wait for it to report verified with a certificate
issued. Check it:

```sh
curl -sS https://socket.onlinecambio.com/health      # {"ok":true}
```

`www` is still on Render at this point. Nothing has moved.

### 2. Lock the socket to the origins that may use it

Render → Environment → add:

```
ALLOWED_ORIGINS=https://www.onlinecambio.com,https://onlinecambio.com
```

Unset accepts any origin, which is the default and is fine until the client is
served from somewhere else. Once it is, set this.

> Add your Vercel preview origin here too if you want previews to connect —
> they are served from `*.vercel.app`, which this list will otherwise refuse.
> Preview deploys render fine without it; they just cannot start a game.

### 3. Create the Vercel project

Import `Yerazikk/Cambio`. Leave the framework preset as **Other** — every
setting comes from `vercel.json` (build command, output directory, clean URLs,
caching). Do not set a root directory; the build runs from the repo root
because it is an npm workspace.

Add one environment variable, for **Production and Preview**:

```
VITE_WS_URL=wss://socket.onlinecambio.com/ws
```

This is not optional. `client/vite.config.ts` fails any Vercel build that
does not have it, rather than shipping a bundle that dials nothing.

Do **not** set `NODE_ENV=production` — `npm` would skip `devDependencies`, and
`typescript` and `vite` are what build the bundle.

Deploy, then check the `*.vercel.app` URL:

- `/how-to-play` renders the full rule book
- `/` loads the game shell
- a room code path like `/ABCD` loads the shell rather than 404ing

### 4. Point `www` at Vercel

Add `www.onlinecambio.com` as a domain in the Vercel project **first**, so the
certificate is ready, then change the record:

```
www  300  IN  CNAME  cname.vercel-dns.com.
```

**Grey cloud.** Vercel is already a CDN with its own certificate; proxying
Cloudflare in front buys nothing and complicates issuance.

### 5. Verify, then tidy up

```sh
curl -sSI https://www.onlinecambio.com/how-to-play | grep -i 'server\|x-vercel'
curl -sS  https://www.onlinecambio.com/robots.txt
curl -sS  https://www.onlinecambio.com/sitemap.xml
```

Then open the site and **start a real game** — that is the only thing that
exercises the cross-origin socket. The first game after a quiet spell still
waits for Render to wake; that is expected and is the trade this split makes.

Finally, remove `www.onlinecambio.com` from Render's custom domains so two
hosts do not both claim it.

---

## Rolling back

One record. Render never stopped serving the whole client:

```
www  300  IN  CNAME  cambio-p68f.onrender.com.
```

Re-add `www.onlinecambio.com` to Render's custom domains. That build has no
`VITE_WS_URL`, so it goes back to same-origin on its own.

---

## What is still true after the split

- **One instance, always.** Room state is a `Map` in the room manager. A
  second instance strands players who share a room code across copies.
- **`railway.toml` is dormant.** Railway still builds every push and serves no
  one. GitHub's deployment list is not evidence of where this runs.
- **`docs/RULES.md` is the reference.** The engine, `RulesHelp.tsx` and
  `how-to-play.html` all have to agree with it.
