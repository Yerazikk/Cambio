![Cambio](docs/images/banner.png)

# Cambio

Cambio is a real-time multiplayer card game where players rely on memory, strategy, and quick reactions to finish with the lowest-scoring hand.

**[Play online](https://onlinecambio.com)** · [How to play](https://onlinecambio.com/how-to-play) · [Full rules](docs/RULES.md)

**Node.js 22.x** · TypeScript · Express · WebSockets · React · Vite · Vitest · Playwright

![A four-player table mid-round: hands face down around the rim, the deck and discard in the middle, and another player's drawn card beside their seat](docs/images/table.png)

## Features

- Private rooms for 2–8 players with four-letter room codes
- Latency-compensated slap races
- Customizable decks, powers, slapping rules, teams, hand sizes, and initial card peeks
- Eight card backs, light and dark themes, and responsive layouts
- Automatic reconnection and session recovery
- In-game rule book and a JavaScript-free online [rules page](https://onlinecambio.com/how-to-play)

## Technical Highlights

**Latency-compensated slapping.** The server measures round-trip time (RTT) for each client and uses it to estimate one-way latency. The first slap opens a 200ms collection window; every slap inside it joins a queue ordered by `arrival − rtt / 2`, with compensation capped at 150ms and deterministic tie-breaks. The queue is then played out in order. [How a slap race is decided](docs/ARCHITECTURE.md#how-a-slap-race-is-decided)

**Server-authoritative state and hidden information.** Card knowledge is tracked as `knownBy: Map<CardId, Set<PlayerId>>` and attached to the card instance. All table state is redacted per player via `viewFor`, ensuring no player receives a card they haven't seen.

**Deterministic rules engine.** The game logic is a pure function: `reduce(state, actor, action, { now, rng })` reads no external clock or randomness. This allows every power, illegal move, scoring condition, and deck exhaustion to be tested as a plain function call. Failed network races can replay exactly.

**Dynamic seating layout.** Seat positions are calculated geometrically via `seatRing`, which rotates the player list so the viewer is first, then positions players around an ellipse at `360 / n` degrees. Each seat is a percentage of the layout, so the table reshapes itself responsively.

**Multiplayer development harness.** The development harness runs 2–8 independent game clients in a single browser tab, each with its own WebSocket connection. Players can be expanded, reloaded, or disconnected independently to test multiplayer interactions.

## Gameplay

By default, each player receives four cards dealt face down and studies their bottom two before the first turn. Card faces are revealed temporarily during this study phase and players must remember them afterward. On your turn, you draw from the deck or take the top discard. Discarding a power card drawn from the deck activates its ability:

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

## Lobby

The lobby separates host-controlled game rules from individual player settings. Hosts configure the table, while players manage their own names, teams, hand sizes, and initial peeks. Host-only settings are displayed as read-only rules for other players.

| The host's screen | A player's screen |
| --- | --- |
| ![The host's lobby: player list with kick buttons, game rules, and the card backs](docs/images/lobby-host.png) | ![A player's lobby: their own settings, then the table's rules as four read-only lines](docs/images/lobby-player.png) |

## Local Development

```bash
npm install
npm run dev     # server on :8080, client on :5173 with /ws proxied
```

Open http://localhost:5173 in multiple tabs to simulate separate players. Each tab maintains its own session and can resume its seat after a refresh.

Production is a single process:

```bash
npm run build
npm start       # serves the client and the socket on :8080
```

### Multiplayer Development Harness

The development harness runs 2–8 independent game clients in a single browser tab, making it easier to test multiplayer interactions, responsive layouts, and reconnection behavior.

Each pane embeds the actual game client with its own WebSocket connection and session. Players can be expanded, reloaded, or disconnected independently.

```
http://localhost:5173/dev.html
```

![The development harness: four panes side by side, each one a live client showing the same round from its own seat](docs/images/harness.png)

The harness and its `?seat=<n>` parameter exist only in a dev build.

## Testing

```bash
npm test         # unit + integration tests (vitest)
npm run test:e2e # browser tests (playwright)
npm run test:all # both
npm run typecheck
```

- **Deterministic rule transitions** — deck and scoring logic, all powers, `knownBy` correctness through swaps, Cambio sequencing, and illegal moves
- **Latency-compensated slap races** — queue ordering, RTT measurement, tie-breaks, window boundaries, and compensation capping
- **Hidden-information isolation** — per-player state redaction, ensuring no client receives unrevealed cards
- **Reconnection and host migration** — session recovery, seat resumption after refresh, and table continuity
- **Complete multiplayer rounds** — real browsers, real sockets, real server interactions from join to scoring

## Deployment

The frontend is hosted on Vercel at [onlinecambio.com](https://onlinecambio.com), with the WebSocket server hosted on Render at socket.onlinecambio.com. DNS is managed through Cloudflare.

Separating the frontend from the game server allows the landing page and rules to remain accessible during server cold starts. Starting a game may require waiting for the Render server to wake up. See [`docs/DEPLOY.md`](docs/DEPLOY.md) for detailed hosting, DNS, and rollback instructions.

## Documentation

| Document | Purpose |
| --- | --- |
| [`docs/RULES.md`](docs/RULES.md) | Complete gameplay rules |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Game engine, networking, and configuration |
| [`docs/DESIGN.md`](docs/DESIGN.md) | Interface, theming, and interaction design |
| [`docs/DEPLOY.md`](docs/DEPLOY.md) | Hosting, DNS, and deployment |
