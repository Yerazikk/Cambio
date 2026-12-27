# Architecture

How the game is put together: the shape of the code, the two decisions that
shape the rest, how a slap race is decided, and what can be tuned without
touching any of it. The look of the table is in [`DESIGN.md`](DESIGN.md), and
where it runs is in [`DEPLOY.md`](DEPLOY.md).

## The code


```
docs/RULES.md      the rule book, as the engine and the help screen play it

shared/src/        the protocol both sides compile against
  protocol.ts        ClientMsg | ServerEvent, the view types
  cards.ts           card model, scoring, powers
  rules.ts           every tunable constant

server/src/
  engine/reduce.ts   the entire rule surface, as one pure function
  engine/state.ts    authoritative state + per-player view redaction
  engine/score.ts    hand scoring and round settlement
  slap.ts            the latency-compensated queue
  rtt.ts             server-measured round-trip times
  rooms.ts           rooms, seats, session tokens, timers
  gateway.ts         sockets <-> room manager
  server.ts          HTTP + WebSocket + static client

client/src/
  screens/           Home, Lobby, Table, GameOver
  components/        Card, Seat, Piles, SlapBar, RulesHelp, TableLog, Toasts, TurnClock
  seating.ts         where each player sits, as one formula
  state/useGame.ts   view, transient peeks, move animations, slap arming
  net/socket.ts      typed client with auto-reconnect
```

Four decisions shape the rest:

**The rules engine is pure.** `reduce(state, actor, action, { now, rng })` reads
no clock and no randomness of its own, so every rule — every power, every
illegal move, scoring, deck exhaustion — is tested as a plain function call with
no server and no timing flake.

**Views are redacted per player, keyed on card instance.** Knowledge is tracked
as `knownBy: Map<CardId, Set<PlayerId>>`, attached to the card rather than the
slot it occupies. That is what makes a sight-unseen J/Q swap come out right: knowledge
travels with the card into its new hand. Every byte of table state a client
receives goes through `viewFor`, and an integration test asserts over a whole
round that no player is ever sent a card they hadn't earned.

**Seating is geometry, not cases.** `seatRing` rotates the player list so the
viewer is first, then walks it round an ellipse at `360 / n` degrees a step from
the bottom. Every table size falls out of that one formula, and each seat
arrives as a left/top percentage of the felt - so the ring reshapes itself with
the window instead of needing a layout per player count.

**One process in development, two hosts in production.** Express serves the
built client on the same port as the WebSocket, which is what `npm run dev`,
the e2e suite and the Render origin all run against - so the page opens its
socket against its own origin and there is no URL to get wrong. Production
splits the static client onto Vercel, and the one build that does that bakes
`VITE_WS_URL` in; a Vercel build without it fails rather than shipping a bundle
that dials a host answering nothing. [`DEPLOY.md`](DEPLOY.md) has the rest.

## How a slap race is decided

Slapping is the only part of the game where latency could decide the outcome, so
it is not resolved first-packet-wins.

The server probes each client with a nonce and times the echo itself, keeping an
EWMA of the round trip. The client never reports a clock, so there is nothing to
misreport. When the first slap lands, a 200ms window opens; every slap arriving
inside it joins the same queue, ordered by the earliest `arrival − rtt / 2`:

```
first slap arrives -> open 200ms window

  Ana   arrival 1000ms  rtt 40ms  -> 980    2nd in the queue
  Bo    arrival 1010ms  rtt 90ms  -> 965    1st in the queue
  Cy    arrival 1180ms  rtt 30ms  -> 1165   3rd in the queue
```

Bo's packet landed later but Bo hit the table first. Ties break on raw arrival
and then on player id, so the order never depends on map iteration order and
every client is told the same thing. Compensation is capped at 150ms so an
extreme round trip cannot buy an arbitrary head start.

The queue is then played out in order rather than collapsed to a single winner.
Bo's slap goes first; if it was right the queue stops there and Ana and Cy keep
their cards, and if it was wrong Bo takes a penalty and Ana's slap is played
next. A wrong slap discards nothing, so the top of the pile is unchanged and
the slap behind it is judged against the same card — which is exactly why a
right slap, which *does* change the top, has to end the queue.

The client flashes the slap locally the instant you click, then reconciles to
the authoritative result — including a toast for each slap that was played out,
and a private one telling you when yours never had to be. Every slap also goes
to the whole table as `slap.logged`, so the log reads "Ana slapped", "Bo slapped
20ms after", "Cy slapped 300ms after", including one pressed just too late to
join the queue.

## Configuration

Every rule and timing is a constant in `shared/src/rules.ts` — hand size,
initial peeks, the slap window, the peek duration, the turn clock, the Cambio
penalty, reconnect grace, and the RTT cap.

One is worth calling out. `SERVER_REMEMBERS_PEEKS` is `false`: a peek is shown
once and then forgotten by the server, so remembering your cards is your job and
refreshing costs you that memory. Set it to `true` and the server keeps sending
every card you have legitimately seen, so a reload restores it exactly. Both are
honest readings of the game; `false` preserves the memory challenge, which is
most of Cambio.

Environment: `PORT` (default 8080).
