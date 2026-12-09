# Deploying Cambio

Two hosts. The static client is on Vercel because it must answer instantly,
and the game socket is on Render because it is one stateful process and has
to stay that way.

| | host | serves | sleeps? |
|---|---|---|---|
| `onlinecambio.com` *(canonical)* | Vercel | `/`, `/how-to-play`, assets | no |
| `www.onlinecambio.com` | Vercel | 308 redirect to the apex | no |
| `socket.onlinecambio.com` | Render (`cambio`, free) | `/ws` | after 15 idle min |

The bare domain is canonical. Every canonical tag, `og:url`, JSON-LD `@id`
and sitemap entry says `https://onlinecambio.com`, and Vercel redirects `www`
onto it — so there is no Cloudflare Redirect Rule in the path any more.

The thing that makes this safe: **Render goes on serving its own complete copy
of the client.** `VITE_WS_URL` is unset there, so that build falls back to
same-origin and works exactly as it always did. Vercel is an addition, not a
replacement, and the rollback at the bottom is one DNS record.

---

## Already done

1. **`socket.onlinecambio.com` → Render.** CNAME in Cloudflare, custom domain
   added on the service, certificate issued. `curl https://socket.onlinecambio.com/health`
   returns `{"ok":true}`.
2. **`ALLOWED_ORIGINS`** is set on Render to
   `https://www.onlinecambio.com,https://onlinecambio.com`. Verified live: both
   of those origins can open a socket and any other origin gets a `401`.
3. **The Vercel project exists** — `yeraziks-projects/cambio`, GitHub repo
   connected, so every push to `main` now deploys there too.
4. **`VITE_WS_URL=wss://socket.onlinecambio.com/ws`** is set for Production and
   Preview.
5. **Deployed and verified** at <https://cambio-orpin.vercel.app>: the rule book
   renders, `/how-to-play.html` 308s onto `/how-to-play`, `robots.txt` and
   `sitemap.xml` serve, assets come back `immutable`, and the socket URL is
   baked into the bundle.
6. **Both domains are attached** to the Vercel project.

## Still to do — all of it in a browser

### A. Set www to redirect to the apex

Vercel → project `cambio` → **Settings** → **Domains** → `www.onlinecambio.com`
→ **Edit** → **Redirect to** `onlinecambio.com`, status **308**.

Do this *before* the DNS change, so www never serves a second copy of the site.

### B. Point both names at Vercel

Vercel offers a Domain Connect link that applies these to Cloudflare for you —
`vercel domains verify onlinecambio.com` reprints it. Otherwise, by hand in
Cloudflare → DNS → Records:

| action | type | name | value | proxy |
|---|---|---|---|---|
| **replace** the parked `A 192.0.2.1` | `CNAME` | `@` | `e2fad4ab325acc84.vercel-dns-017.com` | **DNS only** |
| **edit** the existing `www` | `CNAME` | `www` | `e2fad4ab325acc84.vercel-dns-017.com` | **DNS only** |

Cloudflare flattens the apex CNAME automatically, which is why a CNAME is
allowed at `@` here even though `onlinecambio.com.zone` cannot express it
alongside the apex TXT records.

Grey cloud on both. Vercel is already a CDN with its own certificate.

### C. Delete the old apex Redirect Rule

Cloudflare → **Rules** → **Redirect Rules**. The rule bouncing the bare domain
to `www` now points the wrong way. Delete it.

(Grey-clouding the apex already stops it running, since Cloudflare rules only
apply to proxied traffic — but leave it in place and it will confuse whoever
reads this next.)

### D. Verify

```sh
curl -sSI https://onlinecambio.com/how-to-play | grep -i 'x-vercel\|^HTTP'
curl -sSI https://www.onlinecambio.com/        | grep -i '^HTTP\|^location'
```

The first should show `x-vercel-id`. The second should be a `308` to
`https://onlinecambio.com/`.

Then open the site and **play a round** — that is the only thing that
exercises the cross-origin socket. The first game after a quiet spell still
waits for Render to wake; that is the trade this split makes.

### E. Tidy up

Render → `cambio` → Settings → Custom Domains → remove `www.onlinecambio.com`,
so two hosts do not both claim it. Leave `socket.onlinecambio.com`.

---

## Rolling back

Render never stopped serving the whole client. Point the apex back at it:

```
@    300  IN  A      192.0.2.1     (proxied, plus the old Redirect Rule)
www  300  IN  CNAME  cambio-p68f.onrender.com.
```

Re-add `www.onlinecambio.com` to Render's custom domains. That build has no
`VITE_WS_URL`, so it goes back to same-origin on its own.

---

## What is still true after the split

- **One instance, always.** Room state is a `Map` in the room manager. A
  second instance strands players who share a room code across copies.
- **Three hosts build this repo.** Render and Vercel both deploy on push to
  `main`; Railway also builds and serves no one. Only the first two matter.
- **`docs/RULES.md` is the reference.** The engine, `RulesHelp.tsx` and
  `how-to-play.html` all have to agree with it.
