/** Every tunable the game depends on. Tests override these per-scenario. */

/** Cards dealt to each player at the start of a round. */
export const HAND_SIZE = 4;
/**
 * Extra cards a player may take on before the deal, over and above
 * `HAND_SIZE`, and the most any one of them may take.
 *
 * A handicap each player sets for themselves rather than a table setting the
 * host imposes. More cards is strictly worse: more points to shed and more
 * places to remember. It is here so a table of uneven players can even itself
 * up without house-ruling the scoring.
 */
export const MAX_EXTRA_CARDS = 4;
/**
 * How many of your own cards you study before the first turn, unless you say
 * otherwise.
 *
 * Each player sets their own, from none to the whole hand - it is the other
 * half of the handicap `MAX_EXTRA_CARDS` opens up, and the half that can go
 * the generous way. The ceiling is whatever that player was dealt, extras
 * included, so somebody playing eight cards may start the round knowing all
 * eight of them if the table is happy with that.
 */
export const INITIAL_PEEKS = 2;

/**
 * The slots you may study before the first turn, in the order the table
 * offers them: the bottom row from the left, and then the top row from the
 * left for anyone studying more than the bottom row holds.
 *
 * A hand is dealt in columns of two - slots 0 and 1 are the first column, 2
 * and 3 the second - so the bottom row is the odd slots, and at a four-card
 * hand that is the cards labelled 2 and 4. Fixing them by position rather than
 * letting each player choose is what makes the opening the same deal for
 * everyone, and what lets the table say "your bottom two" and mean it: the
 * player looks at the cards nearest them, which is where a real hand would be
 * tipped up.
 */
export function initialPeekSlots(handSize: number, initialPeeks: number): number[] {
  const bottom: number[] = [];
  const top: number[] = [];
  for (let slot = 0; slot < handSize; slot++) (slot % 2 === 1 ? bottom : top).push(slot);
  return [...bottom, ...top].slice(0, Math.max(0, initialPeeks));
}

/** Whether a slot is one of the cards this hand may study. */
export function isInitialPeekSlot(slot: number, handSize: number, initialPeeks: number): boolean {
  if (slot < 0 || slot >= handSize) return false;
  return initialPeekSlots(handSize, initialPeeks).includes(slot);
}

/**
 * How many of a hand are the cards nearest the player - the bottom row.
 *
 * Only the wording leans on this: a study that fits in the bottom row can be
 * called "the ones nearest you", and one that does not cannot.
 */
export function bottomRowSize(handSize: number): number {
  return Math.floor(handSize / 2);
}
/** Table size bounds. */
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;

/**
 * How long a name may be.
 *
 * Short enough that eight of them fit down the side of a table without
 * wrapping, and the one number the home screen, the lobby and the server all
 * have to agree on: the field stops you at it, and the server cuts anything
 * longer that reaches it another way.
 */
export const MAX_NAME_LENGTH = 16;

/**
 * How many packs the table plays with, and the range the host may pick from.
 * More packs means more of every rank in play, so slaps come up far more often
 * and the deck runs down more slowly.
 */
export const CARDS_PER_DECK = 54;
export const DECKS = 1;
export const MIN_DECKS = 1;
export const MAX_DECKS = 4;

/** The deck counts a host may choose between, for a picker to render. */
export const DECK_CHOICES: readonly number[] = [1, 2, 3, 4];

/**
 * The biggest table one pack still deals a good round to.
 *
 * Up to four players a single pack is the game: 54 cards is four hands, a long
 * deck to draw down, and ranks scarce enough that a slap is a thing you spot
 * rather than a thing that is always there. A fifth seat changes both ends of
 * that at once - more cards leave the deck at the deal and more turns come off
 * it per lap - so a bigger table starts on two.
 */
export const ONE_DECK_UP_TO = 4;

/**
 * The packs a table of this size plays with unless the host says otherwise.
 *
 * A default rather than a rule: the host's picker still runs from one to four,
 * and a host who chooses a count keeps it however the table fills up
 * afterwards. This is only what the table is set to while nobody has chosen,
 * and what the lobby's reset puts back.
 */
export function defaultDecks(players: number): number {
  return players > ONE_DECK_UP_TO ? 2 : DECKS;
}

/**
 * How a deck divides up for a deal: what the hands take off it, and what is
 * left to play the round out of.
 *
 * `handSizes` is every seat's hand, which is no longer one number for the
 * whole table - each player chooses their own extra cards. The spare card is
 * the one turned face up to seed the discard pile, so a slap is legal from the
 * first move.
 */
export function dealBudget(handSizes: readonly number[], decks: number): { dealt: number; left: number } {
  const dealt = handSizes.reduce((total, size) => total + size, 0) + 1;
  return { dealt, left: decks * CARDS_PER_DECK - dealt };
}

/**
 * Whether a deal leaves enough deck behind to be worth playing.
 *
 * A round ends when somebody reaches for a card and the deck is spent, so a
 * deal that leaves nothing behind would end the round on its first turn. One
 * card a seat is a turn each, which is the least that is a round at all.
 */
export function dealFits(handSizes: readonly number[], decks: number): boolean {
  return dealBudget(handSizes, decks).left >= handSizes.length;
}

/**
 * The card backs on offer. Purely cosmetic - the back is the same for every
 * card on the table, so it gives nothing away - but it is table-wide state, so
 * the host picks it and everyone sees the same deck.
 *
 * `id` is both the choice sent over the wire and the artwork's filename under
 * the client's `backs/` folder. Adding a back is a new SVG there plus a line
 * here; nothing else needs to know.
 */
export type CardBack = { id: string; label: string };

export const CARD_BACKS: readonly CardBack[] = [
  { id: "navy-geometric", label: "Navy geometric" },
  { id: "blue-celestial", label: "Blue celestial" },
  { id: "purple-floral", label: "Purple floral" },
  { id: "teal-floral", label: "Teal floral" },
  { id: "red-grid", label: "Red grid" },
  { id: "pink-hearts", label: "Pink hearts" },
  { id: "gold-ornament", label: "Gold ornament" },
  { id: "yellow-diamonds", label: "Yellow diamonds" },
];

/** The back a new table starts with. */
export const DEFAULT_BACK = "navy-geometric";

/**
 * Fun mode: the table with its character on.
 *
 * On, a joker and a red king are printed as portraits rather than set in
 * type, and the cards celebrate - a hand holding a six and a seven showers
 * the player who holds it, and nobody else. Off, every card is the plain
 * printed face and the only celebration is the one for winning, which is not
 * decoration: it says who took the round.
 *
 * On by default, because it is the table this game has always dealt.
 */
export const FUN_MODE = true;

export function isCardBack(id: string): boolean {
  return CARD_BACKS.some((back) => back.id === id);
}

/**
 * How long the arbiter waits, after the first slap lands, before deciding the
 * race. Must comfortably exceed the spread in players' one-way latency, or
 * well-connected players win purely on network position.
 */
export const SLAP_WINDOW_MS = 200;

/**
 * How long after the first slap another one still counts as an answer to the
 * same card, for the table log. Once a slap has landed the pile is sealed and
 * a later press cannot be played, but the table is still told how late it was.
 */
export const LATE_SLAP_MS = 1_500;

/**
 * How long the holder of the slap lock has to name a card, or 0 for no clock
 * at all - which is what this table plays with.
 *
 * Slapping stops the game and everybody waits while the slapper picks. A clock
 * on that is a clock on the one moment in Cambio that is already frantic, and
 * it was costing people cards for being half a second slow on a gesture they
 * had already committed to. The table waits instead.
 *
 * What stops a stopped table staying stopped for ever is the slapper leaving:
 * a lock whose holder drops is given up on the spot. That is a disconnection
 * being handled, not a clock, and it is the only way out of the pause that
 * does not involve naming a card.
 */
export const SLAP_PICK_MS = 0;

/**
 * How long a peeked card stays face up on the peeker's screen. Cambio is a
 * memory game: the card is shown once and then never re-sent, so this is the
 * only window in which the player can commit it to memory.
 */
export const PEEK_MS = 4_000;

/** Per-turn clock. On expiry the server auto-plays a safe move. */
export const TURN_MS = 45_000;

/**
 * What each step of a turn puts back on that clock.
 *
 * A turn is not one decision, it is a chain of them: draw, then decide what to
 * do with it, then play out whatever power that fired. Running all of those
 * off a single budget punishes the turns that have the most to think about,
 * which are exactly the ones worth thinking about. So every move you actually
 * make buys you more time - the clock is there to move a seat nobody is
 * sitting in along, and a player who is plainly playing is not that seat.
 */
export const TURN_BONUS_MS = 15_000;

/**
 * Whether a power may be declined.
 *
 * false — the default, and the game as it is meant to be played. Discarding a
 *         card straight from the deck fires its power and you resolve it:
 *         you look, or you swap. A seven you did not want is part of the
 *         price of discarding a seven.
 * true  — powers are offered rather than imposed, and may be waved away.
 *
 * The host chooses in the lobby, before the round. It changes how the turn
 * plays more than any other setting, so it is table-wide and fixed for the
 * round rather than something a player decides each time.
 */
export const OPTIONAL_POWERS = false;

/** Whether slapping stays live during the final turns after a Cambio call. */
export const SLAP_AFTER_CAMBIO = true;

/**
 * Whether a card that reached the discard pile by being slapped may itself be
 * slapped on.
 *
 * false — the default. A slap answers the card that was lying there, and the
 *         card it puts down closes the matter: the next ten to appear has to
 *         come off a turn, not off another slap. Two players cannot pile onto
 *         the same card one after the other.
 * true   — a landed slap leaves a live target, so a table that wants the
 *          scramble can have a ten slapped onto a ten slapped onto a ten.
 *
 * Only the slapped card is sealed, and only while it is still the top: play a
 * card over it and the pile is live again at once.
 */
export const CHAIN_SLAPS = false;

/**
 * How long the table stays open after the round's last move, before the cards
 * are turned over.
 *
 * Reaching zero cards, or playing out the last turn after a Cambio call, used
 * to settle the round in the same breath as the move that caused it - which
 * took the round away from everyone still looking at the card that had just
 * landed on the pile. The move finishes, and then the table gets this long to
 * slap, exactly as it could a moment earlier.
 */
export const END_GRACE_MS = 4_000;

/**
 * false  — a peek is shown once and then forgotten by the server, so remembering
 *          your cards is the player's job. Refreshing costs you your memory,
 *          which is self-penalising and therefore not exploitable.
 * true   — the server remembers every card you have legitimately seen and keeps
 *          sending it in your view, so a refresh restores it exactly.
 *
 * Both are honest readings of Cambio; `false` preserves the memory challenge,
 * which is most of the game. Flipping this is the only change required, because
 * knowledge is tracked server-side either way.
 */
export const SERVER_REMEMBERS_PEEKS = false;

/**
 * How long a seat is held open for a player who dropped.
 *
 * In a round it is held to the end of it, full stop - there is no number here
 * because there is no timer. Losing your seat mid-round is the worst thing
 * that can happen to you in this game and a flaky connection should not be
 * able to do it, so the seat waits, the turn order steps over it, and the
 * player walks back into it whenever they manage to get back. The host can
 * still remove someone who is plainly gone.
 *
 * In the lobby a seat is cheap to give up and cheap to retake, so a dropped
 * player is cleared after a couple of minutes rather than left as furniture.
 */
export const RECONNECT_GRACE_LOBBY_MS = 120_000;

/** Round-trip-time sampling, used to compensate the slap race. */
export const RTT_PING_INTERVAL_MS = 2_000;
export const RTT_EWMA_ALPHA = 0.25;
/** RTT assumed for a player who has not yet answered a ping. */
export const RTT_DEFAULT_MS = 80;
/** Ceiling on latency compensation, so a forged-looking RTT cannot buy an edge. */
export const RTT_MAX_COMPENSATION_MS = 150;

/** Room codes omit O/0 and I/1 so they can be read aloud without ambiguity. */
export const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
/**
 * Four characters, from a 32-letter alphabet: a million codes, which is far
 * more than a table registry that reaps itself will ever hold at once, and two
 * fewer things to read down a phone than six was.
 */
export const ROOM_CODE_LENGTH = 4;
/** Idle rooms are reaped so the registry cannot grow without bound. */
export const ROOM_REAP_IDLE_MS = 10 * 60_000;

export type RuleConfig = {
  decks: number;
  handSize: number;
  /** What a seat studies before it has said otherwise; each one may change it. */
  initialPeeks: number;
  slapWindowMs: number;
  slapPickMs: number;
  peekMs: number;
  turnMs: number;
  turnBonusMs: number;
  optionalPowers: boolean;
  slapAfterCambio: boolean;
  chainSlaps: boolean;
  endGraceMs: number;
  serverRemembersPeeks: boolean;
};

export const DEFAULT_RULES: RuleConfig = {
  decks: DECKS,
  handSize: HAND_SIZE,
  initialPeeks: INITIAL_PEEKS,
  slapWindowMs: SLAP_WINDOW_MS,
  slapPickMs: SLAP_PICK_MS,
  peekMs: PEEK_MS,
  turnMs: TURN_MS,
  turnBonusMs: TURN_BONUS_MS,
  optionalPowers: OPTIONAL_POWERS,
  slapAfterCambio: SLAP_AFTER_CAMBIO,
  chainSlaps: CHAIN_SLAPS,
  endGraceMs: END_GRACE_MS,
  serverRemembersPeeks: SERVER_REMEMBERS_PEEKS,
};
