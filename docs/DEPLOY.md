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

## Status: done

The cutover is complete and verified live:

- `onlinecambio.com` serves the client from Vercel.
- `socket.onlinecambio.com` answers the WebSocket on Render, accepts the apex
  and `www` origins, and returns `401` to any other origin.
- SPF, DKIM and DMARC are published; the domain asserts that it sends no mail.
- `www.onlinecambio.com` redirects to the apex, preserving the path.
- The domain is verified in Google Search Console and the sitemap is submitted.

The redirect's status code is set in Vercel → Settings → Domains and should be
**308**, not 307. Both send a visitor to the same place, but only a permanent
redirect tells a crawler to drop `www` from the index and move its ranking
signals to the apex, which is the entire reason for having one canonical
host.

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
