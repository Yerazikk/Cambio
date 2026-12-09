![Cambio](docs/images/banner.png)

# Cambio

A real-time, server-authoritative implementation of Cambio — the card game
where the lowest hand wins, you don't know your own cards, and slapping a match
is a race decided in milliseconds.

**[Play online](https://onlinecambio.com)** · [How to play](https://onlinecambio.com/how-to-play) · [Full rules](docs/RULES.md)

![A four-player table mid-round: hands face down around the rim, the deck and discard in the middle, and another player's drawn card beside their seat](docs/images/table.png)

## What it does

- Private rooms, two to eight players, joined with a four-letter code
- Latency-compensated slap races, so the fastest hand wins rather than the
  fastest connection
- Host-set rules: one to four decks, teams, optional powers, chained slapping,
  hand size, how many cards you study
- Eight card backs, light and dark themes, a layout that reshapes itself from a
  phone to a desktop
- Reconnect and resume: refresh mid-round and you get your seat back
- A rule book on the table, and a plain-HTML [rules page](https://onlinecambio.com/how-to-play)
  that needs no JavaScript

## What is interesting about it

**Latency-compensated slapping.** The server measures each client's round trip
itself and never trusts a clock the client reports. The first slap opens a
200ms window; every slap inside it joins one queue ordered by
`arrival − rtt / 2`, with compensation capped at 150ms and deterministic
tie-breaks. The queue is then played out in order rather than collapsed to a
single winner. [How a slap race is decided](docs/ARCHITECTURE.md#how-a-slap-race-is-decided)

**Server-authoritative, redacted per player.** Knowledge is tracked as
`knownBy: Map<CardId, Set<PlayerId>>`, attached to the card rather than the slot
— which is what makes a sight-unseen J/Q swap come out right. Every byte of
table state goes through `viewFor`, and an integration test asserts over a whole
round that no player is ever sent a card they hadn't earned.

**A pure rules engine.** `reduce(state, actor, action, { now, rng })` reads no
clock and no randomness of its own, so every power, every illegal move, scoring
and deck exhaustion is tested as a plain function call — no server, no timing
flake, and a failing race replays exactly.

**Seating is geometry, not cases.** `seatRing` rotates the player list so the
viewer is first, then walks it round an ellipse at `360 / n` degrees a step.
Every table size falls out of that one formula, and each seat is a percentage of
the felt, so the ring reshapes itself with the window.

**A whole table in one browser tab.** The development harness seats two to eight
real clients side by side, each an iframe with its own socket and its own seat.

## The game

Four cards each, dealt face down. You study your bottom two before the first
turn and then have to remember them — the server shows a peeked card once and
never again. On your turn you draw from the deck or take the discard top, and a
card discarded straight from the deck triggers its power:

| Card | Power |
| --- | --- |
| 7, 8 | Look at one of your own cards |
| 9, 10 | Look at one of another player's cards |
| J, Q | Swap any two cards on the table |
| K | Look at any card, then swap any two |

At any time, if a card in any hand matches the rank of the discard top, you can
slap it. Get it wrong and you take a penalty card. Instead of drawing you can
call Cambio: everyone else takes one final turn, then all hands are revealed and
the lowest total wins. The full rule book, including teams, extra cards and
every edge case, is [`docs/RULES.md`](docs/RULES.md).

| Your one look at your own cards | Every hand at the end of the round |
| --- | --- |
| ![The study phase: your bottom two cards face up, the other players' peeks lit](docs/images/study.png) | ![The showdown: every hand face up with its score beside the player's name](docs/images/showdown.png) |

## The lobby

Two screens, not one screen with half of it greyed out. The rules of the table
belong to the host and appear only on the host's screen; a player keeps what is
theirs — their team, their extra cards, their study, their name — and reads the
rest as four plain lines.

| The host's screen | A player's screen |
| --- | --- |
| ![The host's lobby: player list with kick buttons, game rules, and the card backs](docs/images/lobby-host.png) | ![A player's lobby: their own settings, then the table's rules as four read-only lines](docs/images/lobby-player.png) |

## Running it

```bash
npm install
npm run dev     # server on :8080, client on :5173 with /ws proxied
```

Open <http://localhost:5173> in two or more tabs. The session token lives in
`sessionStorage`, which is per-tab, so each tab is a separate player and a
refresh puts you back in your seat. Production is a single process:

```bash
npm run build
npm start       # serves the client and the socket on :8080
```

### A whole table in one tab

```
http://localhost:5173/dev.html
```

![The development harness: four panes side by side, each one a live client showing the same round from its own seat](docs/images/harness.png)

Two to eight players side by side on one screen. Nothing in it is simulated:
each pane is an iframe of the real client with its own document, its own socket
and its own seat, and the harness only types the name and presses the button for
you. Per pane there is **Expand**, **Reload** — to watch that client resume its
seat — and **Disconnect**, to watch the table mark it away and hold the seat. The
harness and its `?seat=<n>` parameter exist only in a dev build.

## Testing

```bash
npm test         # 363 unit + integration tests (vitest)
npm run test:e2e # 69 browser tests (playwright)
npm run test:all # both
npm run typecheck
```

- **Unit** — the deck and scoring, then the reducer against the whole rule
  surface: each power, `knownBy` correctness through swaps, Cambio sequencing
  and ties, deck-exhaustion reshuffles, and every illegal move.
- **Slap arbiter** — the queue as pure ordering, plus RTT measurement: the
  later-but-lower-ping case, the window boundary to the millisecond,
  deterministic tie-breaks, the one-slap-per-player rule, and the cap.
- **Integration** — a real server and real sockets: join, kick, token
  revocation, host migration, refresh mid-game, grace expiry, a full round to
  scoring, races driven by delayed pongs, and the hidden-information assertion.
- **E2E** — real browsers, one context per player: a round played entirely by
  clicking, a reload mid-game, two browsers racing a slap with one of them
  throttled, and the shared view of the table from both sides.

## Where it is deployed

The static client ships from **Vercel** at **[onlinecambio.com](https://onlinecambio.com)**;
the WebSocket stays on **Render** at **socket.onlinecambio.com**. The split is
there because Render's free plan sleeps after fifteen idle minutes, and nothing
on the rules page should wait for a server to wake up. DNS is at Cloudflare and
the zone is checked into the repo. [`docs/DEPLOY.md`](docs/DEPLOY.md) has the
rest, including the rollback.

## Documentation

| | |
| --- | --- |
| [`docs/RULES.md`](docs/RULES.md) | The rule book, as the engine plays it |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | The code, the slap arbiter, and every tunable constant |
| [`docs/DESIGN.md`](docs/DESIGN.md) | The table, the theme, and what each player is allowed to see |
| [`docs/DEPLOY.md`](docs/DEPLOY.md) | Hosting, DNS, and how to roll back |

TypeScript · Express · WebSockets · React · Vite · Vitest · Playwright
