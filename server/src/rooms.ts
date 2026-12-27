import {
  CHAIN_SLAPS,
  DEFAULT_BACK,
  DEFAULT_RULES,
  FUN_MODE,
  INITIAL_PEEKS,
  OPTIONAL_POWERS,
  defaultDecks,
  isCardBack,
  MAX_DECKS,
  MAX_PLAYERS,
  MIN_DECKS,
  initialPeekSlots,
  LATE_SLAP_MS,
  MIN_PLAYERS,
  RECONNECT_GRACE_LOBBY_MS,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  ROOM_REAP_IDLE_MS,
  MAX_EXTRA_CARDS,
  MAX_NAME_LENGTH,
  dealFits,
  isTeamId,
  type Action,
  type EngineAction,
  type ErrorCode,
  type LobbyReset,
  type PlayerId,
  type RoomCode,
  type RuleConfig,
  type TeamId,
} from "@cambio/shared";
import { reduce, slapLanded, type Outbound, type ReduceCtx } from "./engine/reduce.js";
import { addSeat, emptyState, followDefaultDecks, returnToLobby, startRound } from "./engine/setup.js";
import {
  isLocked,
  lockHolder,
  seatOf,
  slapOpen,
  topIsSealed,
  discardTopId,
  viewFor,
  type GameState,
  type SlapQueueEntry,
} from "./engine/state.js";
import type { Rng } from "./rng.js";
import { RttTracker } from "./rtt.js";
import { SlapArbiter, realScheduler, type Scheduler, type SlapRace } from "./slap.js";

export type Session = { token: string; playerId: PlayerId; code: RoomCode };

export type Room = {
  code: RoomCode;
  state: GameState;
  arbiter: SlapArbiter;
  rtt: RttTracker;
  /** Seats whose player has dropped but whose grace period is still running. */
  graceHandles: Map<PlayerId, unknown>;
  turnHandle: unknown;
  /** Runs while a slapper holds the table and has not yet named a card. */
  lockHandle: unknown;
  /** Runs through last call, and turns the cards over when it fires. */
  endHandle: unknown;
  lastActivityAt: number;
};

/**
 * Phases with no turn running: nobody is on the clock and nothing auto-plays.
 *
 * Last call and the showdown are in here with the lobby and the scoreboard.
 * The round's moves are over in all four - last call is only still accepting
 * slaps - so a turn clock armed in any of them would be counting down a turn
 * that does not exist.
 */
const OFF_TURN_PHASES: ReadonlySet<string> = new Set(["lobby", "lastCall", "showdown", "finished"]);

export type Ok<T> = { ok: true } & T;
export type Err = { ok: false; code: ErrorCode; message: string };
export type Result<T> = Ok<T> | Err;

function err(code: ErrorCode, message: string): Err {
  return { ok: false, code, message };
}

export type RoomManagerOptions = {
  now: () => number;
  rng: Rng;
  /** Injected so tests get stable ids instead of nanoids. */
  newId?: () => string;
  scheduler?: Scheduler;
  rules?: Partial<RuleConfig>;
  /**
   * Override how long a dropped player's lobby seat is held. Tests shorten it.
   * There is no in-game equivalent: a seat in a round is held to the end of it.
   */
  graceMs?: { lobby?: number };
  /**
   * Output produced by a timer rather than by a client message: a settled slap
   * race, an expired grace period, a turn that ran out of clock.
   */
  onAsync?: (code: RoomCode, out: Outbound[]) => void;
};

/**
 * Owns every room, every session token, and the timers that go with them.
 *
 * All game rules live in the reducer; this layer is about identity and
 * lifecycle - who holds which seat, what survives a refresh, and when a
 * dropped player's seat is finally given up.
 */
export class RoomManager {
  private readonly rooms = new Map<RoomCode, Room>();
  private readonly sessions = new Map<string, Session>();
  private readonly scheduler: Scheduler;
  private idCounter = 0;

  constructor(private readonly opts: RoomManagerOptions) {
    this.scheduler = opts.scheduler ?? realScheduler;
  }

  private get rules(): RuleConfig {
    return { ...DEFAULT_RULES, ...this.opts.rules };
  }

  private nextId(): string {
    return this.opts.newId ? this.opts.newId() : `id${++this.idCounter}`;
  }

  private ctx(): ReduceCtx {
    return { now: this.opts.now(), rng: this.opts.rng };
  }

  /**
   * Hand timer-driven output to the transport. Always fires, even with nothing
   * to say, because the transport rebroadcasts personalized state on every
   * wake-up and a vacated seat changes that state with no event of its own.
   */
  private emitAsync(code: RoomCode, out: Outbound[]): void {
    this.opts.onAsync?.(code, out);
  }

  /* ----------------------------------------------------------- inspection */

  getRoom(code: RoomCode): Room | undefined {
    return this.rooms.get(code);
  }

  sessionFor(token: string): Session | undefined {
    return this.sessions.get(token);
  }

  get roomCount(): number {
    return this.rooms.size;
  }

  /** The personalized payload for one player. Every send goes through this. */
  stateView(code: RoomCode, playerId: PlayerId) {
    const room = this.rooms.get(code);
    return room ? viewFor(room.state, playerId) : null;
  }

  /** Who should currently receive broadcasts for this room. */
  membersOf(code: RoomCode): PlayerId[] {
    return this.rooms.get(code)?.state.seats.map((s) => s.id) ?? [];
  }

  /* -------------------------------------------------------------- codes */

  private freshCode(): RoomCode {
    for (let attempt = 0; attempt < 50; attempt++) {
      let code = "";
      for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
        const index = Math.floor(this.opts.rng() * ROOM_CODE_ALPHABET.length);
        code += ROOM_CODE_ALPHABET[index] ?? "A";
      }
      if (!this.rooms.has(code)) return code;
    }
    throw new Error("could not allocate an unused room code");
  }

  /* --------------------------------------------------------- membership */

  createRoom(name: string): Ok<{ code: RoomCode; playerId: PlayerId; token: string }> {
    const code = this.freshCode();
    const playerId = this.nextId();
    const token = this.nextId();

    let state = emptyState(code, playerId, this.rules);
    /*
     * A deck count handed in with the options is somebody's decision - a test
     * setting up a table, or a deployment's house rules - so it is held like
     * the host's own rather than drifting as the table fills.
     */
    state.decksChosen = this.opts.rules?.decks !== undefined;
    state = addSeat(state, { id: playerId, name: cleanName(name, playerId) });

    const room: Room = {
      code,
      state,
      rtt: new RttTracker(this.opts.now),
      arbiter: new SlapArbiter({
        windowMs: this.rules.slapWindowMs,
        now: this.opts.now,
        scheduler: this.scheduler,
        onResolve: (race) => this.onSlapRace(code, race),
      }),
      graceHandles: new Map(),
      turnHandle: null,
      lockHandle: null,
      endHandle: null,
      lastActivityAt: this.opts.now(),
    };
    this.rooms.set(code, room);
    this.sessions.set(token, { token, playerId, code });

    return { ok: true, code, playerId, token };
  }

  /**
   * Sit down at a table, or get back into one.
   *
   * The code and the name together are enough to reclaim a seat: a player who
   * dropped mid-round, cleared their storage, or came back on a different
   * device has no token left, and the alternative to letting the name back in
   * is telling them their game is gone. A seat somebody is still sitting in is
   * never handed over, so this cannot be used to steal one.
   */
  joinRoom(code: RoomCode, name: string): Result<{ code: RoomCode; playerId: PlayerId; token: string }> {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return err("roomNotFound", `no room with the code ${code}`);

    const wanted = cleanName(name, "player");
    const sameName = room.state.seats.find((s) => s.name.toLowerCase() === wanted.toLowerCase());

    if (sameName !== undefined) {
      if (sameName.connected) return err("nameTaken", `someone at that table is already called ${wanted}`);
      return this.reclaim(room, sameName.id);
    }

    if (room.state.phase !== "lobby") return err("gameAlreadyStarted", "that game is already under way");
    if (room.state.seats.length >= MAX_PLAYERS) return err("roomFull", `that table is full (${MAX_PLAYERS} players)`);

    const playerId = this.nextId();
    const token = this.nextId();
    room.state = addSeat(room.state, { id: playerId, name: wanted });
    room.lastActivityAt = this.opts.now();
    this.sessions.set(token, { token, playerId, code: room.code });

    return { ok: true, code: room.code, playerId, token };
  }

  /**
   * Hand an empty seat back to the player it belongs to, with a fresh token.
   *
   * Every token the seat had before is dropped: they are no use to whoever
   * held them, and leaving them live would let a stale tab answer for a player
   * who has already come back somewhere else.
   */
  private reclaim(room: Room, playerId: PlayerId): Ok<{ code: RoomCode; playerId: PlayerId; token: string }> {
    this.cancelGrace(room, playerId);
    this.revokeSessionsFor(playerId);

    const seat = seatOf(room.state, playerId);
    if (seat) seat.connected = true;
    room.state.version += 1;
    room.lastActivityAt = this.opts.now();

    const token = this.nextId();
    this.sessions.set(token, { token, playerId, code: room.code });
    return { ok: true, code: room.code, playerId, token };
  }

  /**
   * Reattach to a held seat after a refresh. The token is the only thing that
   * survives the page reload, and it is minted server-side.
   */
  resume(token: string): Result<{ code: RoomCode; playerId: PlayerId }> {
    const session = this.sessions.get(token);
    if (!session) return err("sessionInvalid", "that session is no longer valid");

    const room = this.rooms.get(session.code);
    if (!room) return err("roomNotFound", "that room no longer exists");

    const seat = seatOf(room.state, session.playerId);
    if (!seat) return err("sessionInvalid", "your seat has been given up");

    this.cancelGrace(room, session.playerId);
    seat.connected = true;
    room.state.version += 1;
    room.lastActivityAt = this.opts.now();

    return { ok: true, code: room.code, playerId: session.playerId };
  }

  /**
   * Mark a player as dropped. The seat is held so a dropped connection does
   * not cost them the game.
   *
   * In a round it is held with no timer at all: turn order steps over an empty
   * seat, slapping is not open to one, and the player walks back into it
   * whenever they manage to get back - by token if they still have one, by
   * name if they do not. Losing a round to a flaky connection is the worst
   * thing this game can do to someone, so it does not do it, and the host can
   * still remove anyone who is plainly not coming back.
   *
   * In the lobby a seat is cheap to retake, so a dropped one is cleared after
   * a couple of minutes rather than left as furniture.
   */
  disconnect(code: RoomCode, playerId: PlayerId): void {
    const room = this.rooms.get(code);
    if (!room) return;
    const seat = seatOf(room.state, playerId);
    if (!seat) return;

    seat.connected = false;
    room.state.version += 1;
    room.rtt.forget(playerId);
    room.lastActivityAt = this.opts.now();
    this.cancelGrace(room, playerId);

    /*
     * The one thing a dropped player must not do is leave the table stopped.
     * With no clock on naming a card, a slapper who vanishes mid-slap would
     * hold the game up for the rest of the round, so their place in the queue
     * goes with them.
     */
    this.dropFromSlapQueue(room, playerId);

    if (room.state.phase !== "lobby") return;

    const graceMs = this.opts.graceMs?.lobby ?? RECONNECT_GRACE_LOBBY_MS;
    room.graceHandles.set(
      playerId,
      this.scheduler.setTimeout(() => this.vacateSeat(code, playerId), graceMs),
    );
  }

  /**
   * Take a player out of the slap queue, and let the table go if they were
   * the one it was waiting on.
   */
  private dropFromSlapQueue(room: Room, playerId: PlayerId): void {
    const lock = room.state.slapLock;
    if (lock === null) return;
    const before = lock.queue.length;
    lock.queue = lock.queue.filter((entry) => entry.playerId !== playerId);
    if (lock.queue.length === before) return;

    room.state.version += 1;
    const out: Outbound[] = [];
    this.pumpLock(room, out);
    this.emitAsync(room.code, out);
  }

  /** Give up a seat for good, once its grace period has run out. */
  private vacateSeat(code: RoomCode, playerId: PlayerId): void {
    const room = this.rooms.get(code);
    if (!room) return;
    room.graceHandles.delete(playerId);

    const seat = seatOf(room.state, playerId);
    if (!seat || seat.connected) return;

    this.removeSeat(room, playerId);
    this.revokeSessionsFor(playerId);
    this.emitAsync(code, []);
  }

  private removeSeat(room: Room, playerId: PlayerId): void {
    const index = room.state.seats.findIndex((s) => s.id === playerId);
    if (index === -1) return;

    room.state.seats.splice(index, 1);
    room.state.version += 1;

    if (room.state.seats.length === 0) {
      this.closeRoom(room.code);
      return;
    }

    // A table that empties back below five goes back to one pack, unless the
    // host has picked a count of their own.
    room.state.rules = followDefaultDecks(room.state, room.state.seats.length);

    // Keep the turn pointing at the same player it was on.
    if (index < room.state.turnIndex) room.state.turnIndex -= 1;
    if (room.state.turnIndex >= room.state.seats.length) room.state.turnIndex = 0;

    // The host leaving promotes whoever is now first, so a table is never
    // stuck without someone able to start or kick.
    if (room.state.hostId === playerId) {
      const next = room.state.seats[0];
      if (next) room.state.hostId = next.id;
    }
  }

  private revokeSessionsFor(playerId: PlayerId): void {
    for (const [token, session] of this.sessions) {
      if (session.playerId === playerId) this.sessions.delete(token);
    }
  }

  private cancelGrace(room: Room, playerId: PlayerId): void {
    const handle = room.graceHandles.get(playerId);
    if (handle !== undefined) {
      this.scheduler.clearTimeout(handle);
      room.graceHandles.delete(playerId);
    }
  }

/**
   * Leave voluntarily.
   *
   * From the lobby the seat goes at once - there is nothing to come back to.
   * Mid-round it is held exactly like a dropped connection, because the two
   * are indistinguishable from the inside: closing the tab, losing signal and
   * hitting Leave by mistake all look the same an hour later, and only one of
   * them should cost somebody their round. The seat can be walked back into
   * with the same name, and the host can clear it.
   */
  leave(code: RoomCode, playerId: PlayerId): void {
    const room = this.rooms.get(code);
    if (!room) return;
    if (room.state.phase !== "lobby") {
      this.disconnect(code, playerId);
      return;
    }
    this.cancelGrace(room, playerId);
    this.removeSeat(room, playerId);
    this.revokeSessionsFor(playerId);
  }

  kick(code: RoomCode, byPlayerId: PlayerId, targetId: PlayerId): Result<{ targetId: PlayerId }> {
    const room = this.rooms.get(code);
    if (!room) return err("roomNotFound", "that room no longer exists");
    if (room.state.hostId !== byPlayerId) return err("notHost", "only the host can remove players");
    if (targetId === byPlayerId) return err("illegalAction", "you cannot remove yourself; leave instead");
    if (!seatOf(room.state, targetId)) return err("badTarget", "that player is not at this table");

    this.cancelGrace(room, targetId);
    this.removeSeat(room, targetId);
    // Revoking the token is what stops a kicked player resuming straight back in.
    this.revokeSessionsFor(targetId);
    room.lastActivityAt = this.opts.now();

    return { ok: true, targetId };
  }

  /**
   * Choose how many packs the table plays with. Lobby only, so the deck cannot
   * change under a round that is already being played.
   */
  setDecks(code: RoomCode, byPlayerId: PlayerId, decks: number): Result<{ decks: number }> {
    const room = this.rooms.get(code);
    if (!room) return err("roomNotFound", "that room no longer exists");
    if (room.state.hostId !== byPlayerId) return err("notHost", "only the host can change the deck");
    if (room.state.phase !== "lobby") return err("illegalAction", "the deck is set before the round starts");
    if (!Number.isInteger(decks) || decks < MIN_DECKS || decks > MAX_DECKS) {
      return err("malformed", `pick between ${MIN_DECKS} and ${MAX_DECKS} decks`);
    }

    room.state.rules = { ...room.state.rules, decks };
    // Picked, so the default stops following the table's size around.
    room.state.decksChosen = true;
    room.state.version += 1;
    room.lastActivityAt = this.opts.now();
    return { ok: true, decks };
  }

  /**
   * Choose whether a power may be declined. Lobby only, like the deck count:
   * it changes how a turn plays, and a rule cannot change under a round that
   * is already being played.
   */
  setPowers(code: RoomCode, byPlayerId: PlayerId, optional: boolean): Result<{ optionalPowers: boolean }> {
    const room = this.rooms.get(code);
    if (!room) return err("roomNotFound", "that room no longer exists");
    if (room.state.hostId !== byPlayerId) return err("notHost", "only the host can change the rules");
    if (room.state.phase !== "lobby") return err("illegalAction", "the rules are set before the round starts");
    if (typeof optional !== "boolean") return err("malformed", "powers are either optional or not");

    room.state.rules = { ...room.state.rules, optionalPowers: optional };
    room.state.version += 1;
    room.lastActivityAt = this.opts.now();
    return { ok: true, optionalPowers: optional };
  }

  /**
   * Whether a card a slap put on the pile may itself be slapped on.
   *
   * Lobby-only and host-only, like the deck count: it changes what is a legal
   * move, and a table that had it change under them mid-round would have
   * players slapping at a pile that was live a second ago.
   */
  setChainSlaps(code: RoomCode, byPlayerId: PlayerId, allow: boolean): Result<{ chainSlaps: boolean }> {
    const room = this.rooms.get(code);
    if (!room) return err("roomNotFound", "that room no longer exists");
    if (room.state.hostId !== byPlayerId) return err("notHost", "only the host can change the rules");
    if (room.state.phase !== "lobby") return err("gameAlreadyStarted", "that game is already under way");
    if (typeof allow !== "boolean") return err("malformed", "slaps either chain or they do not");

    room.state.rules = { ...room.state.rules, chainSlaps: allow };
    room.state.version += 1;
    room.lastActivityAt = this.opts.now();
    return { ok: true, chainSlaps: allow };
  }

  /**
   * Pick the side you play for, or null to be counted on your own.
   *
   * Every player sets their own, host or not: a team is two people agreeing,
   * and the lobby shows who holds which letter, so joining somebody is picking
   * theirs. Lobby only - a side the hands are totalled over cannot change once
   * those hands are being played.
   */
  setTeam(code: RoomCode, byPlayerId: PlayerId, team: TeamId | null): Result<{ team: TeamId | null }> {
    const room = this.rooms.get(code);
    if (!room) return err("roomNotFound", "that room no longer exists");
    if (room.state.phase !== "lobby") return err("illegalAction", "teams are picked before the round starts");
    if (team !== null && !isTeamId(team)) return err("malformed", `there is no team called ${team}`);

    const seat = seatOf(room.state, byPlayerId);
    if (!seat) return err("sessionInvalid", "you are not seated at this table");

    seat.team = team;
    room.state.version += 1;
    room.lastActivityAt = this.opts.now();
    return { ok: true, team };
  }

  /**
   * Ask to be dealt extra cards, or give them back.
   *
   * Each player sets their own, like a team and for the same reason: this is
   * how hard your own hand is, and nobody else gets a say in it. Lobby only -
   * the number is spent at the deal, and a hand already laid out cannot grow
   * because somebody pressed a button.
   */
  setExtraCards(code: RoomCode, byPlayerId: PlayerId, extra: number): Result<{ extraCards: number }> {
    const room = this.rooms.get(code);
    if (!room) return err("roomNotFound", "that room no longer exists");
    if (room.state.phase !== "lobby") return err("illegalAction", "extra cards are asked for before the deal");
    if (!Number.isInteger(extra) || extra < 0 || extra > MAX_EXTRA_CARDS) {
      return err("malformed", `extra cards run from 0 to ${MAX_EXTRA_CARDS}`);
    }

    const seat = seatOf(room.state, byPlayerId);
    if (!seat) return err("sessionInvalid", "you are not seated at this table");

    /*
     * Checked here rather than left for the deal, so the player who asked for
     * one card too many is told at the moment they ask. Checked again in
     * `start`, because a seat joining later can spend the same cards.
     */
    const hands = room.state.seats.map((s) => room.state.rules.handSize + (s.id === seat.id ? extra : s.extraCards));
    if (extra > seat.extraCards && !dealFits(hands, room.state.rules.decks)) {
      return err("illegalAction", "there are not enough cards in the deck for that - add a deck");
    }

    seat.extraCards = extra;
    /*
     * Giving cards back can leave a player studying more cards than they will
     * be dealt, so the study comes down with the hand rather than being
     * refused at the deal.
     */
    seat.initialPeeks = Math.min(seat.initialPeeks, room.state.rules.handSize + extra);
    room.state.version += 1;
    room.lastActivityAt = this.opts.now();
    return { ok: true, extraCards: extra };
  }

  /**
   * Set how many of your own cards you study before the first turn.
   *
   * Yours to set, like your extras: none of the hand, all of it, or anything
   * between. The ceiling is the hand you will actually be dealt - four plus
   * whatever extras you asked for - so the two settings move together, and
   * lobby only for the same reason extras are, since the study happens before
   * the first turn and cannot be reopened after it.
   */
  setPeeks(code: RoomCode, byPlayerId: PlayerId, peeks: number): Result<{ initialPeeks: number }> {
    const room = this.rooms.get(code);
    if (!room) return err("roomNotFound", "that room no longer exists");
    if (room.state.phase !== "lobby") return err("illegalAction", "the study is set before the deal");

    const seat = seatOf(room.state, byPlayerId);
    if (!seat) return err("sessionInvalid", "you are not seated at this table");

    const hand = room.state.rules.handSize + seat.extraCards;
    if (!Number.isInteger(peeks) || peeks < 0 || peeks > hand) {
      return err("malformed", `the study runs from 0 to ${hand} cards`);
    }

    seat.initialPeeks = peeks;
    room.state.version += 1;
    room.lastActivityAt = this.opts.now();
    return { ok: true, initialPeeks: peeks };
  }

  /**
   * Change the name you are playing under.
   *
   * Yours alone, like your team and your extras: the host sets the rules of
   * the table, not what the people at it are called. Lobby only, because a
   * name is how every seat, every line of the table log and every slap is
   * referred to - a rename mid-round would rewrite the record of who did what
   * while it was still being written.
   *
   * A name still in use by somebody else is refused the same way it is at the
   * door, because the two uses are the same: a seat is reclaimed by name, so
   * two players answering to one name at one table is a seat that cannot be
   * got back into. Your own name in different letters is not taken - it is
   * yours - so a player may fix their own capitals.
   */
  setName(code: RoomCode, byPlayerId: PlayerId, name: string): Result<{ name: string }> {
    const room = this.rooms.get(code);
    if (!room) return err("roomNotFound", "that room no longer exists");
    if (room.state.phase !== "lobby") return err("illegalAction", "names are changed before the round starts");

    const seat = seatOf(room.state, byPlayerId);
    if (!seat) return err("sessionInvalid", "you are not seated at this table");

    const wanted = cleanName(name, "");
    if (wanted.length === 0) return err("malformed", "a name cannot be empty");

    const taken = room.state.seats.some(
      (s) => s.id !== seat.id && s.name.toLowerCase() === wanted.toLowerCase(),
    );
    if (taken) return err("nameTaken", `someone at that table is already called ${wanted}`);

    seat.name = wanted;
    room.state.version += 1;
    room.lastActivityAt = this.opts.now();
    return { ok: true, name: wanted };
  }

  /**
   * Choose the table's card back. Allowed at any point, unlike the deck count:
   * it changes nothing but how the cards look, so there is no round it could
   * unsettle.
   */
  setBack(code: RoomCode, byPlayerId: PlayerId, back: string): Result<{ back: string }> {
    const room = this.rooms.get(code);
    if (!room) return err("roomNotFound", "that room no longer exists");
    if (room.state.hostId !== byPlayerId) return err("notHost", "only the host can change the cards");
    if (!isCardBack(back)) return err("malformed", `there is no card back called ${back}`);

    room.state.back = back;
    room.state.version += 1;
    room.lastActivityAt = this.opts.now();
    return { ok: true, back };
  }

  /**
   * Turn the table's character on or off.
   *
   * Allowed at any point, like the card back and for the same reason: it
   * changes what the cards look like and what happens when a round is won,
   * and neither of those is a card anybody is holding.
   */
  setFunMode(code: RoomCode, byPlayerId: PlayerId, fun: boolean): Result<{ funMode: boolean }> {
    const room = this.rooms.get(code);
    if (!room) return err("roomNotFound", "that room no longer exists");
    if (room.state.hostId !== byPlayerId) return err("notHost", "only the host can change the cards");
    if (typeof fun !== "boolean") return err("malformed", "fun mode is either on or off");

    room.state.funMode = fun;
    room.state.version += 1;
    room.lastActivityAt = this.opts.now();
    return { ok: true, funMode: fun };
  }

  /**
   * Put one group of the lobby's settings back to its defaults.
   *
   * Grouped the way the lobby groups them, and permissioned the same way: a
   * player's own settings are theirs, so anybody may reset theirs, and the
   * rules and the appearance belong to the host. One call rather than a run of setters
   * so the whole group moves on one version bump - a reset that arrived in
   * pieces would broadcast tables nobody had chosen on the way through.
   *
   * The deck count goes back to following the table's size rather than to a
   * fixed one: reset at a table of six is two packs, which is what a table of
   * six would have started on.
   */
  resetSettings(code: RoomCode, byPlayerId: PlayerId, what: LobbyReset): Result<{ what: LobbyReset }> {
    const room = this.rooms.get(code);
    if (!room) return err("roomNotFound", "that room no longer exists");
    if (room.state.phase !== "lobby") return err("illegalAction", "settings are reset before the round starts");
    if (what !== "seat" && what !== "rules" && what !== "appearance") {
      return err("malformed", `there is no setting group called ${what}`);
    }

    if (what === "seat") {
      const seat = seatOf(room.state, byPlayerId);
      if (!seat) return err("sessionInvalid", "you are not seated at this table");
      seat.team = null;
      seat.extraCards = 0;
      seat.initialPeeks = Math.min(INITIAL_PEEKS, room.state.rules.handSize);
    } else {
      if (room.state.hostId !== byPlayerId) return err("notHost", "only the host can reset the table");
      if (what === "rules") {
        room.state.rules = {
          ...room.state.rules,
          decks: defaultDecks(room.state.seats.length),
          optionalPowers: OPTIONAL_POWERS,
          chainSlaps: CHAIN_SLAPS,
        };
        // Back to following the table, which is what a default is.
        room.state.decksChosen = false;
      } else {
        room.state.funMode = FUN_MODE;
        room.state.back = DEFAULT_BACK;
      }
    }

    room.state.version += 1;
    room.lastActivityAt = this.opts.now();
    return { ok: true, what };
  }

  start(code: RoomCode, byPlayerId: PlayerId): Result<{ out: Outbound[] }> {
    const room = this.rooms.get(code);
    if (!room) return err("roomNotFound", "that room no longer exists");
    if (room.state.hostId !== byPlayerId) return err("notHost", "only the host can start the game");
    if (room.state.phase !== "lobby") return err("gameAlreadyStarted", "that game is already under way");
    if (room.state.seats.length < MIN_PLAYERS) {
      return err("notEnoughPlayers", `you need at least ${MIN_PLAYERS} players`);
    }
    /*
     * The deal has to leave a deck behind it. Extra cards and a late joiner
     * can between them ask for more than the packs hold, and a deal that ran
     * the deck out would end the round on its first turn - or, before this
     * check existed, throw halfway through dealing.
     */
    const hands = room.state.seats.map((seat) => room.state.rules.handSize + seat.extraCards);
    if (!dealFits(hands, room.state.rules.decks)) {
      return err("illegalAction", "there are not enough cards for those hands - add a deck or drop some extras");
    }

    room.state = startRound(room.state, this.opts.rng);
    room.lastActivityAt = this.opts.now();
    return { ok: true, out: [] };
  }

  /**
   * Play again: take the whole table back to its lobby.
   *
   * Not straight into a fresh deal. Between rounds is when a table changes its
   * mind - another pack, a different back, somebody joining or going - and
   * dealing immediately gave nobody the chance. The lobby is also where a
   * player who dropped in the last round is picked up again.
   *
   * Any player may do it rather than the host alone. The round is over, so
   * there is nothing left to disrupt, and a table whose host has wandered off
   * should not be stuck staring at a scoreboard.
   */
  restart(code: RoomCode, byPlayerId: PlayerId): Result<{ out: Outbound[] }> {
    const room = this.rooms.get(code);
    if (!room) return err("roomNotFound", "that room no longer exists");
    if (!seatOf(room.state, byPlayerId)) return err("sessionInvalid", "you are not seated at this table");
    if (room.state.phase !== "finished") return err("illegalAction", "finish this round first");

    room.arbiter.cancel();
    this.clearLockClock(room);
    this.clearEndClock(room);
    this.margins.delete(room.code);
    this.slapTimes.delete(room.code);
    room.state = returnToLobby(room.state);
    // A seat held open through the round is only held for that round. Back in
    // the lobby it is an ordinary empty chair, on the ordinary lobby clock.
    for (const seat of room.state.seats) {
      if (!seat.connected) this.disconnect(code, seat.id);
    }
    room.lastActivityAt = this.opts.now();
    return { ok: true, out: [] };
  }

  /* ------------------------------------------------------------ playing */

  act(code: RoomCode, playerId: PlayerId, action: Action): Result<{ out: Outbound[] }> {
    const room = this.rooms.get(code);
    if (!room) return err("roomNotFound", "that room no longer exists");

    if (action.a === "slapClaim") return this.claimSlap(room, playerId, null, null);
    if (action.a === "slap") {
      // While you hold the lock the table is already stopped on you, so naming
      // a card answers it rather than starting a second slap.
      if (lockHolder(room.state)?.playerId === playerId) {
        return this.answerSlap(room, playerId, action.targetId, action.slot);
      }
      return this.claimSlap(room, playerId, action.targetId, action.slot);
    }

    const result = reduce(room.state, playerId, action, this.ctx());
    if (!result.ok) return err(result.code, result.message);

    room.state = result.state;
    room.lastActivityAt = this.opts.now();
    this.armClocks(room);
    return { ok: true, out: result.out };
  }

  /**
   * Enter a slap into the queue.
   *
   * Nothing is applied yet. If the table is still running, the arbiter holds a
   * short window open so a player on a worse connection still gets a fair shot
   * at being first; if it is already stopped on somebody else's slap, this one
   * joins the back of their queue instead.
   */
  private claimSlap(
    room: Room,
    playerId: PlayerId,
    targetId: PlayerId | null,
    slot: number | null,
  ): Result<{ out: Outbound[] }> {
    if (!seatOf(room.state, playerId)) return err("sessionInvalid", "you are not seated at this table");
    const claim = { playerId, effectiveMs: this.opts.now() - room.rtt.oneWayFor(playerId) };
    if (!slapOpen(room.state)) {
      // Beaten by a slap that has already landed. There is nothing left to
      // play, but the table still gets to see how late it was.
      if ((topIsSealed(room.state) || room.state.slapGiveFor !== null) && this.isLateSlap(room, claim.effectiveMs)) {
        return { ok: true, out: this.slapTimes.get(room.code)?.seen.has(playerId) ? [] : this.logSlaps(room, [claim]) };
      }
      return err("illegalAction", "you cannot slap right now");
    }

    room.lastActivityAt = this.opts.now();

    const lock = room.state.slapLock;
    if (lock !== null) {
      const held = lock.queue.find((entry) => entry.playerId === playerId);
      if (held !== undefined) {
        // One place in the queue per player. A second press is the same finger,
        // not a second bet - but it may be the card arriving for a bare claim.
        if (held.targetId === null && targetId !== null) {
          held.targetId = targetId;
          held.slot = slot;
          room.state.version += 1;
        }
        return { ok: true, out: [] };
      }
      lock.queue.push({ playerId, targetId, slot });
      room.state.version += 1;
      return { ok: true, out: this.logSlaps(room, [claim]) };
    }

    room.arbiter.submit({ playerId, targetId, slot, oneWayMs: room.rtt.oneWayFor(playerId) });
    return { ok: true, out: [] };
  }

  /** The holder of the lock names the card their slap meant. */
  private answerSlap(room: Room, playerId: PlayerId, targetId: PlayerId, slot: number): Result<{ out: Outbound[] }> {
    const holder = lockHolder(room.state);
    if (holder === null || holder.playerId !== playerId) {
      return err("illegalAction", "the table is not waiting on your slap");
    }

    holder.targetId = targetId;
    holder.slot = slot;
    room.state.version += 1;
    room.lastActivityAt = this.opts.now();

    const out: Outbound[] = [];
    this.pumpLock(room, out);
    return { ok: true, out };
  }

  /**
   * Called when a slap window closes. The race becomes the queue, and the
   * table stops until that queue has emptied.
   *
   * Slapping at the same moment as someone else does not cancel your slap, it
   * puts you behind them: each slap in turn is played in full, and the queue
   * stops at the first one that is right. If the player ahead of you was
   * wrong, yours is still played - and you still owe the table a card.
   */
  private onSlapRace(code: RoomCode, race: SlapRace): void {
    const room = this.rooms.get(code);
    if (!room) return;

    const queue: SlapQueueEntry[] = [...race.order, ...race.late].map((claim) => ({
      playerId: claim.playerId,
      targetId: claim.targetId,
      slot: claim.slot,
    }));
    if (queue.length === 0) return;

    const out = this.logRace(room, [...race.order, ...race.late]);
    this.engageLock(room, queue, race);

    this.pumpLock(room, out);
    this.emitAsync(code, out);
  }

  /**
   * Stop the table on a slap.
   *
   * What is left of the interrupted turn's clock is put aside rather than left
   * to run down: a player must not lose their turn because somebody else
   * slapped during it.
   */
  private engageLock(room: Room, queue: SlapQueueEntry[], race: SlapRace | null): void {
    const now = this.opts.now();
    const remaining = room.state.turnEndsAt === null ? null : Math.max(0, room.state.turnEndsAt - now);

    room.state.slapLock = { queue, endsAt: null, turnRemainingMs: remaining };
    room.state.turnEndsAt = null;
    room.state.version += 1;
    this.armClocks(room);
    this.margins.set(room.code, race);
  }

  /**
   * When the first slap at the current card was made, and who has slapped at
   * it since. Kept after the queue empties, so a straggler can still be timed.
   */
  private readonly slapTimes = new Map<
    RoomCode,
    { firstMs: number; topId: string | undefined; seen: Set<PlayerId> }
  >();

  private isLateSlap(room: Room, effectiveMs: number): boolean {
    const times = this.slapTimes.get(room.code);
    return times !== undefined && effectiveMs - times.firstMs <= LATE_SLAP_MS;
  }

  /**
   * Log a race that has just closed. It starts the timing afresh, unless it is
   * only a straggler behind a wrong slap at the card still on top of the pile.
   */
  private logRace(room: Room, race: readonly { playerId: PlayerId; effectiveMs: number }[]): Outbound[] {
    const first = race[0];
    if (first === undefined) return [];

    const times = this.slapTimes.get(room.code);
    const topId = discardTopId(room.state);
    const straggling =
      times !== undefined &&
      times.topId === topId &&
      !times.seen.has(first.playerId) &&
      this.isLateSlap(room, first.effectiveMs);
    if (!straggling) this.slapTimes.set(room.code, { firstMs: first.effectiveMs, topId, seen: new Set() });

    return this.logSlaps(room, race);
  }

  /** Tell the whole table who slapped, and how far behind the first they were. */
  private logSlaps(room: Room, slaps: readonly { playerId: PlayerId; effectiveMs: number }[]): Outbound[] {
    const times = this.slapTimes.get(room.code);
    if (times === undefined) return [];
    return slaps.map(({ playerId, effectiveMs }) => {
      const behindMs = times.seen.size === 0 ? null : Math.max(0, effectiveMs - times.firstMs);
      times.seen.add(playerId);
      return { to: "all", event: { t: "slap.logged", playerId, behindMs } };
    });
  }

  /** How far apart the slaps in each room's open queue landed, for the report. */
  private readonly margins = new Map<RoomCode, SlapRace | null>();

  private marginFor(code: RoomCode, playerId: PlayerId, first: boolean): number | null {
    const race = this.margins.get(code) ?? null;
    if (race === null) return null;
    if (first) return race.marginMs;
    return [...race.order, ...race.late].find((c) => c.playerId === playerId)?.behindMs ?? null;
  }

  /**
   * Play the queue as far as it will go.
   *
   * It runs while the head of the queue has named a card and stops the moment
   * one has not - that stop is the pause the slapper is given to pick. A slap
   * that lands ends the queue outright: everyone behind it keeps their cards,
   * which is why being second only costs you anything when the player ahead of
   * you was wrong.
   */
  private pumpLock(room: Room, out: Outbound[]): void {
    let played = 0;

    for (;;) {
      const lock = room.state.slapLock;
      if (lock === null) return;

      const head = lock.queue[0];
      if (head === undefined) {
        this.releaseLock(room, out, null);
        return;
      }

      // A seat that has since been given up cannot answer for its slap.
      if (!seatOf(room.state, head.playerId)) {
        lock.queue.shift();
        room.state.version += 1;
        continue;
      }

      if (head.targetId === null || head.slot === null) {
        // The table is now waiting on this player, with a clock on it.
        this.armLockClock(room);
        return;
      }

      played += 1;
      const result = reduce(
        room.state,
        head.playerId,
        {
          a: "slapResolve",
          slapperId: head.playerId,
          targetId: head.targetId,
          slot: head.slot,
          // The first slap is reported by how far clear it was; every one
          // after it by how far behind the first it landed.
          marginMs: this.marginFor(room.code, head.playerId, played === 1),
        },
        this.ctx(),
      );
      if (!result.ok) {
        lock.queue.shift();
        room.state.version += 1;
        continue;
      }

      room.state = result.state;
      out.push(...result.out);

      if (landed(result.out)) {
        this.releaseLock(room, out, head.playerId);
        return;
      }

      room.state.slapLock?.queue.shift();
      room.state.version += 1;
    }
  }

  /**
   * Let the table go again.
   *
   * Everyone still queued is told, privately, that their slap was never played:
   * the one ahead of them was right, so it cost them nothing. The rest of the
   * table has already seen in the log that they slapped, and how late.
   */
  private releaseLock(room: Room, out: Outbound[], endedById: PlayerId | null): void {
    const lock = room.state.slapLock;
    if (lock === null) return;

    for (const spared of lock.queue.slice(1)) {
      out.push({
        to: spared.playerId,
        event: {
          t: "slap.resolved",
          slapperId: spared.playerId,
          targetId: spared.targetId ?? spared.playerId,
          slot: spared.slot ?? 0,
          outcome: "lostRace",
          // Nothing was turned over, so there is no card to show.
          card: null,
          endedById,
          marginMs: this.marginFor(room.code, spared.playerId, false),
        },
      });
    }

    this.clearLockClock(room);
    room.state.slapLock = null;
    this.margins.delete(room.code);

    // Give the interrupted turn back the clock it was holding when the slap
    // stopped the table.
    // A round that is ending or over has no turn to give the clock back to.
    const alive = !OFF_TURN_PHASES.has(room.state.phase);
    if (alive && lock.turnRemainingMs !== null && room.state.turnEndsAt === null) {
      room.state.turnEndsAt = this.opts.now() + lock.turnRemainingMs;
    }
    room.state.version += 1;
    this.armClocks(room);
  }

  private clearLockClock(room: Room): void {
    if (room.lockHandle !== null) {
      this.scheduler.clearTimeout(room.lockHandle);
      room.lockHandle = null;
    }
  }

/**
   * The holder's time to name a card, where a table has any.
   *
   * This one does not: `slapPickMs` is 0, so the table simply waits. What
   * keeps it from waiting for ever is the holder dropping, which gives up
   * their place in the queue - see `disconnect`.
   */
  private armLockClock(room: Room): void {
    this.clearLockClock(room);
    const lock = room.state.slapLock;
    if (lock === null) return;

    const pickMs = room.state.rules.slapPickMs;
    if (pickMs <= 0) return;

    lock.endsAt = this.opts.now() + pickMs;
    room.state.version += 1;
    room.lockHandle = this.scheduler.setTimeout(() => this.playLockTimeout(room.code), pickMs);
  }

  private playLockTimeout(code: RoomCode): void {
    const room = this.rooms.get(code);
    if (!room) return;
    room.lockHandle = null;

    const head = lockHolder(room.state);
    if (head === null) return;

    const out: Outbound[] = [];
    const result = reduce(room.state, head.playerId, { a: "slapForfeit", slapperId: head.playerId }, this.ctx());
    if (result.ok) {
      room.state = result.state;
      out.push(...result.out);
    }
    room.state.slapLock?.queue.shift();
    room.state.version += 1;

    this.pumpLock(room, out);
    this.emitAsync(code, out);
  }

  recordPong(code: RoomCode, playerId: PlayerId, nonce: number): void {
    this.rooms.get(code)?.rtt.recordPong(playerId, nonce);
  }

  issuePing(code: RoomCode, playerId: PlayerId): number | null {
    const room = this.rooms.get(code);
    return room ? room.rtt.issuePing(playerId) : null;
  }

  /* ------------------------------------------------------- round ending */

  /**
   * Re-arm whichever clock the state now calls for.
   *
   * Called wherever a reduce result is applied, because any move at all can
   * be the one that starts the round ending - the last turn after a Cambio
   * call, a draw against a deck with nothing left in it - and the clock that
   * turns the cards over has to start from the same place the turn clock
   * does.
   */
  private armClocks(room: Room): void {
    this.armTurnClock(room);
    this.armEndClock(room);
  }

  /**
   * Last call's clock: when it fires, the hands go over.
   *
   * Left alone if it is already running, so a slap landing inside the window
   * does not keep pushing the end of the round back - the deadline belongs to
   * the round, not to the last thing that happened in it.
   */
  private armEndClock(room: Room): void {
    const endsAt = room.state.endingAt;
    if (endsAt === null) {
      this.clearEndClock(room);
      return;
    }
    if (room.endHandle !== null) return;

    const delay = Math.max(0, endsAt - this.opts.now());
    room.endHandle = this.scheduler.setTimeout(() => this.playRoundEnd(room.code), delay);
  }

  private clearEndClock(room: Room): void {
    if (room.endHandle !== null) {
      this.scheduler.clearTimeout(room.endHandle);
      room.endHandle = null;
    }
  }

  /**
   * Turn the cards over, unless a slap is still being settled.
   *
   * A slap that landed in the last moment of the window is still worth
   * playing out - it is exactly what the window is for - so the end waits on
   * the queue rather than cutting it off, and `releaseLock` re-arms this.
   */
  private playRoundEnd(code: RoomCode): void {
    const room = this.rooms.get(code);
    if (!room) return;
    room.endHandle = null;

    // Settled already, by some other path. Nothing to do.
    if (room.state.endingAt === null) return;

    /*
     * Not ready yet. Either a slap is still being played out, or one landed
     * inside the window and the table is waiting on the card it owes - both
     * are exactly what last call is for, so the end waits on them rather
     * than cutting them off. The retry handle is taken here so that nothing
     * downstream re-arms this at zero delay and spins.
     */
    if (isLocked(room.state) || room.state.phase !== "lastCall") {
      room.endHandle = this.scheduler.setTimeout(() => this.playRoundEnd(code), 150);
      return;
    }

    const out: Outbound[] = [];
    const result = reduce(room.state, room.state.hostId, { a: "roundEnd" }, this.ctx());
    if (result.ok) {
      room.state = result.state;
      out.push(...result.out);
    }
    this.armClocks(room);
    this.emitAsync(code, out);
  }

  /**
   * Leave the showdown and put the scores up.
   *
   * The host's call, and nobody else's: the cards are face up and the whole
   * point of the showdown is that it lasts as long as the table needs to read
   * them. A clock here would take back exactly what it was added to give.
   */
  endGame(code: RoomCode, byPlayerId: PlayerId): Result<{ out: Outbound[] }> {
    const room = this.rooms.get(code);
    if (!room) return err("roomNotFound", "that room no longer exists");
    if (room.state.hostId !== byPlayerId) return err("notHost", "only the host can end the game");
    if (room.state.phase !== "showdown") return err("illegalAction", "the round is not over yet");

    room.state.phase = "finished";
    room.state.version += 1;
    room.lastActivityAt = this.opts.now();
    return { ok: true, out: [] };
  }

  /* -------------------------------------------------------- turn clock */

  /**
   * Keep a dropped or idle player from stalling the table. On expiry the server
   * plays the least damaging legal move rather than skipping the turn, so the
   * game state stays consistent.
   */
  private armTurnClock(room: Room): void {
    if (room.turnHandle !== null) {
      this.scheduler.clearTimeout(room.turnHandle);
      room.turnHandle = null;
    }
    const endsAt = room.state.turnEndsAt;
    if (endsAt === null || OFF_TURN_PHASES.has(room.state.phase)) return;
    // A stopped table has no turn clock; it is handed back when the slap queue
    // empties, with exactly what was left on it.
    if (isLocked(room.state)) return;

    const delay = Math.max(0, endsAt - this.opts.now());
    room.turnHandle = this.scheduler.setTimeout(() => this.playTurnTimeout(room.code), delay);
  }

  private playTurnTimeout(code: RoomCode): void {
    const room = this.rooms.get(code);
    if (!room) return;
    room.turnHandle = null;

    const out: Outbound[] = [];
    const before = room.state.turnIndex;

    for (let step = 0; step < 4; step++) {
      const action = autoPlay(room.state);
      if (action === null) break;
      const result = reduce(room.state, room.state.seats[room.state.turnIndex]?.id ?? "", action, this.ctx());
      if (!result.ok) break;
      room.state = result.state;
      out.push(...result.out);
      if (room.state.turnIndex !== before || OFF_TURN_PHASES.has(room.state.phase)) break;
    }

    this.armClocks(room);
    this.emitAsync(code, out);
  }

  /* ------------------------------------------------------------- reaping */

  /** Drop rooms nobody has touched, so the registry cannot grow without bound. */
  reapIdleRooms(idleMs: number = ROOM_REAP_IDLE_MS): RoomCode[] {
    const cutoff = this.opts.now() - idleMs;
    const closed: RoomCode[] = [];
    for (const [code, room] of this.rooms) {
      const empty = room.state.seats.every((s) => !s.connected);
      if (empty && room.lastActivityAt <= cutoff) {
        this.closeRoom(code);
        closed.push(code);
      }
    }
    return closed;
  }

  closeRoom(code: RoomCode): void {
    const room = this.rooms.get(code);
    if (!room) return;

    room.arbiter.cancel();
    this.slapTimes.delete(code);
    if (room.turnHandle !== null) this.scheduler.clearTimeout(room.turnHandle);
    if (room.lockHandle !== null) this.scheduler.clearTimeout(room.lockHandle);
    if (room.endHandle !== null) this.scheduler.clearTimeout(room.endHandle);
    for (const handle of room.graceHandles.values()) this.scheduler.clearTimeout(handle);

    for (const seat of room.state.seats) this.revokeSessionsFor(seat.id);
    this.rooms.delete(code);
  }
}

/** The least damaging legal move for the current phase. */
function autoPlay(state: GameState): EngineAction | null {
  switch (state.phase) {
    case "study": {
      // Ready now needs the cards actually looked at, so the clock has to look
      // at them on the player's behalf before it can call them ready.
      const seat = state.seats.find((s) => !s.ready);
      if (seat === undefined) return { a: "readyUp" };
      const unstudied = initialPeekSlots(seat.hand.length, seat.initialPeeks).find(
        (slot) => !seat.initialPeeked.includes(slot),
      );
      return unstudied === undefined ? { a: "readyUp" } : { a: "initialPeek", slot: unstudied };
    }
    case "awaitingAction":
      return { a: "drawDeck" };
    case "holdingCard":
      // Discarding keeps the player's hand as it was; a swap would change it.
      return { a: "discardDrawn" };
    case "powerPeekOwn":
    case "powerPeekOther":
    case "powerFreeSwap":
    case "powerKing":
      // Not `forfeitPower`: at a table where powers are compulsory no player
      // may decline one, and the clock is not a player.
      return { a: "powerTimeout" };
    case "powerKingChoice":
      // The king has already had its look. Leaving both cards where they are
      // is the move that changes nobody's hand.
      return { a: "kingSkip" };
    case "slapGiveCard":
      return { a: "slapGive", slot: firstHeldSlot(state) };
    default:
      return null;
  }
}

/** The first slot the card-payer still has a card in. Holes are not payable. */
function firstHeldSlot(state: GameState): number {
  const seat = state.slapGiveFor === null ? undefined : seatOf(state, state.slapGiveFor.slapperId);
  if (seat === undefined) return 0;
  const index = seat.hand.findIndex((id) => id !== null);
  return index === -1 ? 0 : index;
}

function cleanName(raw: string, fallback: string): string {
  const trimmed = raw.trim().slice(0, MAX_NAME_LENGTH);
  return trimmed.length > 0 ? trimmed : fallback;
}

/** Did the slap just reduced actually land, and so end the queue behind it? */
function landed(out: readonly Outbound[]): boolean {
  return out.some((o) => o.event.t === "slap.resolved" && slapLanded(o.event.outcome));
}
