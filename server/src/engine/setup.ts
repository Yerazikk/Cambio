import {
  DEFAULT_BACK,
  DEFAULT_RULES,
  FUN_MODE,
  defaultDecks,
  type CardId,
  type PlayerId,
  type RoomCode,
  type RuleConfig,
} from "@cambio/shared";
import { genCambioDeck, shuffle } from "../deck.js";
import type { Rng } from "../rng.js";
import type { GameState, Seat } from "./state.js";

export type SeatSpec = { id: PlayerId; name: string };

export function emptyState(code: RoomCode, hostId: PlayerId, rules: RuleConfig = DEFAULT_RULES): GameState {
  return {
    code,
    rules,
    back: DEFAULT_BACK,
    funMode: FUN_MODE,
    decksChosen: false,
    phase: "lobby",
    version: 0,
    seats: [],
    hostId,
    cards: new Map(),
    deck: [],
    discard: [],
    publicIds: new Map(),
    knownBy: new Map(),
    turnIndex: 0,
    turnEndsAt: null,
    held: null,
    pendingPower: null,
    kingPicks: [],
    slapGiveFor: null,
    slapLock: null,
    cambioCallerId: null,
    finalTurnsRemaining: null,
    slapSealedId: null,
    endingAt: null,
    winnerId: null,
    winningTeam: null,
    scores: null,
  };
}

/**
 * Hand every card in the round an opaque name to be known by off the server.
 *
 * The real ids spell out what they are - `S7`, `H13` - and a slot is sent to
 * every player at the table, so the real ones can never leave. The handles are
 * dealt from a shuffled list, so neither the handle nor the order they were
 * assigned in says anything about the card.
 */
function mintPublicIds(ids: readonly CardId[], rng: Rng): Map<CardId, string> {
  const handles = shuffle(
    ids.map((_, index) => `c${index}`),
    rng,
  );
  return new Map(ids.map((id, index) => [id, handles[index] ?? `c${index}`]));
}

/**
 * Deal a fresh round. Each player gets `handSize` cards plus whatever extra
 * they asked for in the lobby, and one card is turned up to seed the discard
 * pile, so a slap is legal from the first move.
 *
 * Hands are therefore not all the same size. Only the deal differs - every
 * rule after it already reads the hand it is given rather than assuming four,
 * because penalties have been growing hands since the first slap.
 */
export function startRound(state: GameState, rng: Rng): GameState {
  const deck = genCambioDeck(rng, state.rules.decks);
  const cards = new Map(deck.map((c) => [c.id, c]));
  const ids = deck.map((c) => c.id);

  let cursor = 0;
  const seats: Seat[] = state.seats.map((seat) => ({
    ...seat,
    hand: ids.slice(cursor, (cursor += state.rules.handSize + seat.extraCards)),
    initialPeeked: [],
    ready: false,
    calledCambio: false,
  }));

  const discardSeed = ids[cursor++];
  if (discardSeed === undefined) throw new Error("deck exhausted while dealing");

  return {
    ...state,
    version: state.version + 1,
    phase: "study",
    seats,
    cards,
    deck: ids.slice(cursor),
    discard: [discardSeed],
    publicIds: mintPublicIds(ids, rng),
    knownBy: new Map(),
    /*
     * Drawn, not seat zero.
     *
     * Seat zero is whoever made the table, and the player who opens has a
     * real edge - they act on a table nobody has touched, and they are the
     * one who can call Cambio before anyone has improved a hand. Handing
     * that to the host every round because they clicked Create is not a
     * rule, it is an accident of how the room was built.
     */
    turnIndex: seats.length === 0 ? 0 : Math.floor(rng() * seats.length) % seats.length,
    turnEndsAt: null,
    held: null,
    pendingPower: null,
    kingPicks: [],
    slapGiveFor: null,
    slapLock: null,
    cambioCallerId: null,
    finalTurnsRemaining: null,
    slapSealedId: null,
    endingAt: null,
    winnerId: null,
    winningTeam: null,
    scores: null,
  };
}

/**
 * Put a finished table back in its lobby, ready to be dealt again.
 *
 * This is what "play again" does. It is deliberately not a fresh deal: the
 * host may want to change the deck count or let somebody else sit down first,
 * and a table that jumped straight into a new round gave them no chance to.
 */
export function returnToLobby(state: GameState): GameState {
  return {
    ...state,
    version: state.version + 1,
    phase: "lobby",
    seats: state.seats.map((seat) => ({
      ...seat,
      hand: [],
      initialPeeked: [],
      ready: false,
      calledCambio: false,
    })),
    cards: new Map(),
    deck: [],
    discard: [],
    publicIds: new Map(),
    knownBy: new Map(),
    turnIndex: 0,
    turnEndsAt: null,
    held: null,
    pendingPower: null,
    kingPicks: [],
    slapGiveFor: null,
    slapLock: null,
    cambioCallerId: null,
    finalTurnsRemaining: null,
    slapSealedId: null,
    endingAt: null,
    winnerId: null,
    winningTeam: null,
    scores: null,
  };
}

export function addSeat(state: GameState, spec: SeatSpec): GameState {
  const seat: Seat = {
    id: spec.id,
    name: spec.name,
    connected: true,
    hand: [],
    initialPeeked: [],
    ready: false,
    calledCambio: false,
    team: null,
    extraCards: 0,
    initialPeeks: state.rules.initialPeeks,
  };
  const seats = [...state.seats, seat];
  return { ...state, version: state.version + 1, seats, rules: followDefaultDecks(state, seats.length) };
}

/**
 * The deck count a table of `players` should be on, now that a seat has come
 * or gone.
 *
 * Only moves while the host has not picked a count: a default that overrode a
 * choice would be the lobby arguing with the person setting it. Called from
 * both ends - a seat sitting down here, a seat standing up in the room manager
 * - so that the count the host sees is the one the table would deal from, and
 * not a number that only catches up when somebody presses something.
 */
export function followDefaultDecks(state: GameState, players: number): RuleConfig {
  if (state.decksChosen) return state.rules;
  const decks = defaultDecks(players);
  return decks === state.rules.decks ? state.rules : { ...state.rules, decks };
}
