# Cambio

A real-time, server-authoritative implementation of Cambio — the card game where
the lowest hand wins, you don't know your own cards, and slapping a match is a
race decided in milliseconds.

## The game

The full rule book is [`docs/RULES.md`](docs/RULES.md); what follows is the
short version.

Four cards each, dealt face down and laid out two by two. You may study your
bottom two before the first turn, and after that remembering them is your
problem — the server shows a peeked card once and never again.

On your turn, draw from the deck or take the discard top. A card drawn from the
deck can be swapped into your hand or discarded, and discarding a power card
triggers it:

| Card | Power |
| --- | --- |
| 7, 8 | Look at one of your own cards |
| 9, 10 | Look at one of another player's cards |
| J, Q | Swap any two cards on the table — two of yours, two of theirs, or one of each |
| K | Look at any card, then swap any two cards |

A card taken from the discard pile grants no power — it must go into your hand.

**A power you trigger is a power you use** — there is no declining one. The
host can turn that off in the lobby before the round, which makes every power
an offer instead; the rule book on the table says which of the two is being
played.

**Decks.** The host picks one to four packs before the round starts. More
packs means more of every rank on the table, so slaps come up far more often.

**Powers.** The host also chooses, before the round, whether a triggered power
has to be used. It must by default.

**Cards.** The host also picks the back the table plays with. It is purely
cosmetic - every card wears the same one, so it gives nothing away - and it can
be changed at any point, mid-round included. The artwork lives in
`client/public/backs`; a new back is an SVG dropped in there plus a line in
`CARD_BACKS` in `shared/src/rules.ts`.

**Who sets what.** The lobby is two screens, not one screen with half of it
greyed out. Decks, powers, slapping, fun mode and the card back are the host's,
and they are on the host's screen alone. A player keeps what is theirs - their
team, their extra cards, their study, and the name they play under - and reads
the rest as four plain lines under "Game rules": decks, powers, slapping and
fun. The back needs no line, because it is printed on every card they are about
to hold. A control nobody at that screen can move is the interface asking a
question it will not take an answer to, so there are none.

**Names.** Click your own name on the list to change it, up to the moment the
cards go out. Nobody else's is yours to touch, and a name somebody at the table
already answers to is refused - a seat is reclaimed by name, so two players
under one name is a seat that cannot be got back into. Lobby only, for the same
reason: the table log and every seat refer to a player by name, and a rename
mid-round would rewrite the record of who did what while it was being written.

**Scoring.** `A` = 1, pips at face value, every court card = 10 - a black `K`
included - except a red `K` = **-1**, and jokers = 0. The deck is 54 cards.

**Teams.** In the lobby each player picks a letter, `A` to `D`, or stays solo.
Nothing inside a round changes: hands, slaps and the Cambio call are all still
individual. At the end the hands on a letter are added together and the lowest
total takes the round, with a player on no letter counted as a side of one -
which is why a table that picks no teams needs no special case. Calling Cambio
is still a bet on your own hand, so its penalty lands on the caller whatever
their partner holds.

**Slapping.** At any time, if a card in any hand matches the rank of the discard
top, you can slap it. Hit your own and it goes face up for the whole table and
leaves a hole where it was - a hand never closes up, because sliding it along
would move cards their owner had memorised. Hit someone else's and theirs is
discarded, but you owe them one of yours, which fills the hole you just made.
Get the rank wrong and you take a penalty card. Empty your hand and the round
ends on the spot.

Slapping stops the table. From the moment you slap, nobody draws and nobody
plays until you have turned a card over — and the clock on the turn you
interrupted is held where it was, so nobody loses their turn to your slap. There
is no clock on picking: the table simply waits. What keeps it from waiting for
ever is the slapper leaving, which gives their slap up.

Slapping at the same moment as somebody else is a queue, not a duel: a faster
slap does not cancel a slower one, it only goes first. If the slap ahead of
yours was right, the queue stops there and yours costs you nothing — you are
never even asked to pick. If it was wrong, that player takes their penalty and
the table turns to you, and now you have to turn a card over while everyone
waits.

**Calling Cambio.** Instead of drawing, call Cambio. Everyone else takes one
final turn, then all hands are revealed. Lowest total wins, and the caller wins
ties — taking the risk earns the tiebreak. Call without the lowest hand and you
take a 10-point penalty. Hands are revealed and scored, and the host can play
another round with the same table.

## The table

You are looking down at one table from above. Everyone has a seat on its rim,
spaced evenly round it - four players make a square, five a pentagon, eight an
octagon - and the seats keep the order the players are listed in, so the person
who plays after you is on your left and play runs clockwise. You are always at
the bottom, facing your own hand, which means every player learns the same
layout and the same place to look for their own cards.

Your hand sits above the card you have temporarily drawn, and everyone else's
drawn card sits beside theirs, out towards the middle of the felt. That is both
where you would put a card down at a real table and the one direction a seat
can grow without crowding its neighbour.

### How it is drawn

The table wears the Yass kit (Natural OS 3.0). Ink carries every decision, the
accent only ever marks what is live, ember says "needs you" and leaf says
"working", and all of it stands on a soft ground with a bloom in two corners.
Nothing you can touch has an outline - it has a veil fill and a capsule edge -
and nothing has a corner under 24. The type is Inter at 500, 300 for the one
big thing on a screen, 400 for running text; there is no bold anywhere.

So the only coloured things on the table are the cards themselves, which are
printed objects and keep their own white and their own red, and the three marks
that mean something: the accent for a card that is live and yours to click, ink
for one you have chosen - chosen is never a colour - and ember for a slap or a
penalty. Whose turn it is, and who won the round, are said the kit's way: one
row is lit at a time, and it is the brightest thing on the screen.

**Changing the theme is three words.** `client/src/theme.css` is the only file
in the client with a colour in it, and `client/index.html` picks from it:

```html
<html lang="en" data-tint="moss" data-ground="sheet" data-mode="auto">
```

`data-tint` is the colourway - `moss`, `blue`, `gold`, `violet`, `rose`, `sea`
or `slate` - and `data-ground` is the surface the page stands on: `sheet`,
`air` or `cool`. A colourway is six hex values; everything else on the page,
from the ground ramp to every shadow, is worked out from those six, so a new
theme is a seven-line block in part 1 of that file.

`data-mode` is which light the page is under - `auto`, `light` or `dark` - and
it is the one of the three a player gets an opinion about, because it is about
the room they are sitting in rather than about the game. `auto` follows the
device and goes on following it, so a phone that turns itself dark at sunset
turns the table with it mid-round; the pip beside the rule book is a player's
own answer, and once given it outranks both. The dark theme is not a second
palette. It is the same six colours of whichever colourway is in force under a
light that comes up out of the page instead of down onto it, which is why there
is not one new hex value in part 4 and why all seven colourways have a dark one
without being asked.

What does not turn round after dark is anything printed: a playing card keeps
its paper, its red and its hairlines at midnight, ember and leaf go on meaning
"needs you" and "working" in the same two colours, and the lit row is still the
brightest thing on the screen - which makes it the one pale surface on a dark
page, so the words on it are the only ones in the interface that do not follow
the theme.

A card is an object with two sides rather than two pieces of markup. Face up or
face down is one class on its frame, and inside the frame the two faces sit back
to back on a plane that turns, so every reveal in the game is the same
half-second flip: your own study, a seven, a nine played across the table, every
hand at the final show. The gestures move the frame and the flip turns the plane
inside it, which is what lets both run at once - the player who plays a seven
watches their own card lift off the table and turn over in one movement, and
everyone else watches the same lift with the card staying face down.

A fresh hand is dealt the way it would be dealt: out of the middle, a card at a
time, round the ring in turn order. It is the clearest statement the screen can
make about who is playing and in what order, and it is made once, before anyone
has looked at anything.

### What everyone can see

Cambio is played face down, which could make it opaque - someone across the
table does something, and all you get is a new discard. So every move is
broadcast in public terms and animates on every screen at the same moment:

| You see | Because at a real table |
| --- | --- |
| A card lift and tip as someone looks at it | You watch them pick it up |
| Both ends of a swap flip and settle | You watch the two cards cross |
| A drawn card appear at a player's seat | You watch it leave the pile |
| The face of a card taken off the discard | It was face up on the way out |
| The slapped card shake, red | Someone slapped the table |

What is never sent is the face of a card the viewer has not earned. The server
announces the gesture and the slots it landed on - `{ kind, byId, slots }` - and
nothing else, so you can see exactly which of someone's cards they just looked
at and still have no idea what it was. Remembering it is their problem, and
remembering that they looked is yours. A running log in the corner of the felt
names the last few moves in words, for the half-second after one lands.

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
and a private one telling you when yours never had to be.

## Architecture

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

Three decisions shape the rest:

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

**One service, not two.** Express serves the built client on the same port as
the WebSocket, so the page always opens its socket against its own origin. There
is no configurable server URL to get wrong.

## Running it

```bash
npm install
npm run dev     # server on :8080, client on :5173 with /ws proxied
```

Open http://localhost:5173 in two or more tabs. Vite proxies `/ws` through to
the server, so the single-origin assumption holds in development too. The
session token lives in `sessionStorage`, which is per-tab, so each tab is a
separate player — and a refresh puts you back in your seat.

### A whole table in one tab

Opening four tabs, typing four names and copying the code between them is a lot
of ceremony to look at one lobby, so there is a harness:

```
http://localhost:5173/dev.html
```

It seats two to eight players side by side on one screen. The first pane creates
the table and the rest join it, so the lobby is live the moment the page loads
and you play the panes — every move showing at once on every screen it should
show on, which is the half of this game that only exists between clients.

Nothing in it is simulated. Each pane is an iframe of the real client, with its
own document, its own socket and its own seat, exactly as separate as four
people on four machines; the harness only types the name and presses the button
for you. A pane carries `?seat=<n>`, which in development namespaces its session
token so the panes do not fight over the one key — that parameter, and the
harness itself, exist only in a dev build: `index.html` is the build's single
entry, and `dev.html` is not it.

Per pane: **Expand** for one screen full size, **Reload** to put that client
through a refresh and watch it resume its seat, and **Disconnect** to pull the
plug and watch the table mark it away and hold the seat. The pane viewport is a
real choice of size, so a phone layout can be checked next to a desktop one, and
the code is in the toolbar if you want to join from an ordinary tab as well.

Production is a single process:

```bash
npm run build
npm start       # serves the client and the socket on :8080
```

### Where it is deployed

Two hosts, once the DNS cutover in `docs/DEPLOY.md` is done. The static
client - the landing page, the rule book and every asset - ships from
**Vercel** at **onlinecambio.com**, configured by `vercel.json`. The game
socket stays on **Render**, free plan, configured by `render.yaml`, and
answers at **socket.onlinecambio.com**.

The split is there because Render's free plan sleeps after fifteen idle
minutes, and nothing on the rules page should have to wait for a server to
wake up before it can be read. Render still serves its own complete copy of
the client at **<https://cambio-p68f.onrender.com>**, which is what keeps
local development, the e2e suite and the rollback all on one code path.

Being on the free plan, the service **sleeps after about fifteen minutes idle**,
and whoever opens the link next waits out a cold start of roughly a minute. That
is tolerable for a link you paste to one friend and bad for a domain you hand
out, so it is the first thing to pay for.

DNS lives at Cloudflare, and the zone is checked in as `onlinecambio.com.zone`
— `www` is the canonical name and CNAMEs to the Render service, while the bare
domain is a parked record Cloudflare redirects to `www`. Edit that file and
re-import it rather than clicking records into the Cloudflare UI, so the repo
stays the record of what the zone should be.

`railway.toml` is a dormant second path, not the live one. Railway is still
connected to this repo and still builds every push, so GitHub's deployment
records show nothing but successful Railway deploys and no Render at all — a
decoy, since that service has no domain and answers no one.

## Testing

```bash
npm test         # 350 unit + integration tests (vitest)
npm run test:e2e # browser tests (playwright)
npm run test:all # both
npm run typecheck
```

- **Unit** — the deck and scoring, then the reducer against the whole rule
  surface: each power, `knownBy` correctness through swaps, Cambio sequencing
  and ties, deck-exhaustion reshuffles, and every illegal move.
- **Slap arbiter** — the queue as pure ordering, plus RTT measurement: the
  headline later-but-lower-ping case, the window boundary to the millisecond,
  deterministic tie-breaks, the one-slap-per-player rule, and the compensation
  cap.
- **Integration** — a real server and real sockets: join, kick, token
  revocation, host migration, refresh mid-game, grace expiry, a full round to
  scoring, latency-compensated races driven by delayed pongs, and the
  hidden-information leak assertion.
- **E2E** — 60 tests in real browsers, one context per player: lobby and kick, a
  reload mid-game, a round played entirely by clicking, playing again,
  two browsers racing a slap with one of them throttled, asserting that every
  slap is played out and the whole table agrees on the order, and the shared
  view of the table - that each
  player sits in their own bottom seat with the others round them in order, and
  that a move animates on the other player's screen without its face going with
  it.

Determinism is built in: the deck takes an injected seeded RNG, the reducer
takes `now`, and the slap arbiter takes a clock and a scheduler, so a failing
race replays exactly instead of flaking.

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
