import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  Action,
  Card,
  ClientMsg,
  ErrorCode,
  GameView,
  LobbyReset,
  Phase,
  PlayerId,
  ServerEvent,
  SlotRef,
  TableEventKind,
  TeamId,
} from "@cambio/shared";
import type { Flash } from "../components/Card.js";
import type { Flight } from "../components/Flights.js";
import { clearToken, connect, readToken, type ConnectionStatus, type Connection } from "../net/socket.js";

/**
 * A card currently face up on this player's screen, and when it flips back.
 *
 * `expiresAt` of Infinity is a card with no clock on it: the opening study
 * cards, which stay up until the whole table is ready rather than expiring
 * under whoever was slowest to look, and the two a king is comparing, which
 * stay up until it has answered swap-or-keep. Those go down when the phase
 * holding them ends - see `HOLDS_REVEALS` and the `game.state` handling.
 */
export type Reveal = { ownerId: PlayerId; slot: number; card: Card; expiresAt: number };

export type Toast = { id: number; kind: "info" | "good" | "bad"; text: string };

/** A card mid-gesture: flipped, swapped, slapped. Everyone sees the same one. */
export type SlotFlash = { ownerId: PlayerId; slot: number; kind: Flash; expiresAt: number };

/** Which pile just moved, so it can pulse along with the hands. */
export type PileFlash = { pile: "deck" | "discard"; expiresAt: number };

/** One line of the table's running account of itself. */
export type LogLine = { id: number; text: string };

/**
 * Two-step powers need somewhere to hold the first click. A queen's first click
 * can land on anyone's card, so the owner is part of the pick rather than
 * assumed to be you.
 */
export type PickOne = { ownerId: PlayerId; slot: number } | null;

/**
 * The card somebody has picked up, and whether the table is still settling
 * after they played it.
 *
 * Picking a card up moves the table: your own seat draws back up the felt to
 * make room for the hand that comes up in front of you, and an opponent's
 * seat grows a row to stand their card in. Putting it down puts all of that
 * back - and the move that puts it down is the same moment a card is thrown
 * across the table, which is the problem this type exists to solve.
 *
 * A flight measures both its ends off the laid-out table, once, as it leaves.
 * If the seat it is aimed at is on its way back down at that instant, the
 * flight is measured against a layout that no longer exists by the time it
 * lands: the card flies to where the slot was and the slot slides out from
 * under it. Worse, a transitioned property reads as its *old* value at
 * transition time zero, so the card is aimed at the picked-up layout and then
 * watches the hand glide away from it.
 *
 * So the table does not settle on the state that says the card is gone. It
 * holds the picked-up layout - seat drawn back, row still standing, both
 * anchors still where the flight measured them - until the cards in the air
 * have landed, and only then puts itself back. `settling` is that interval:
 * the card itself has been played and is hidden, but its place is still held.
 */
export type Held = {
  by: PlayerId;
  /** The face, where this viewer is entitled to it. */
  card: Card | null;
  /** Whether it came off the discard pile, which grants no power. */
  fromDiscard: boolean;
  /**
   * Set once the card has actually been played. The seat keeps the shape it
   * had while the card was in it; the card is no longer drawn in it.
   */
  settling: boolean;
};

export type GameStore = {
  status: ConnectionStatus;
  view: GameView | null;
  me: PlayerId | null;
  kicked: string | null;
  toasts: Toast[];
  reveals: Reveal[];
  /** The last few moves, in the words everyone at the table would use. */
  log: LogLine[];
  /** Set for as long as a fresh hand is being dealt out to the seats. */
  dealing: boolean;
  /** Cards currently crossing the table, so a move can be watched happening. */
  flights: Flight[];
  /**
   * The card somebody is holding, or the place still being held for one that
   * has just been played. Presentation only - what is legal is still read off
   * the view's phase.
   */
  held: Held | null;
  /** Drop a flight that has landed. */
  landed: (id: number) => void;
  /**
   * Set between pressing SLAP and the server confirming the table has stopped
   * on you. Local, and optimistic: once the lock arrives in the view, that is
   * the authority on who is picking.
   */
  slapArmed: boolean;
  /** Somebody else's slap just landed: pressing now only logs how late I was. */
  lateSlap: boolean;
  /** Set the instant a slap is sent, for feedback that does not wait for the server. */
  slapPending: boolean;
  /** True while the table is still flashing red from a slap that landed. */
  slapPulse: boolean;
  pick: PickOne;

  createRoom: (name: string) => void;
  joinRoom: (code: string, name: string) => void;
  leave: () => void;
  kick: (playerId: PlayerId) => void;
  setDecks: (decks: number) => void;
  setBack: (back: string) => void;
  /** Host only, lobby only: whether a triggered power may be declined. */
  setPowers: (optional: boolean) => void;
  /** Host only, lobby only: whether a slapped card may itself be slapped on. */
  setChainSlaps: (allow: boolean) => void;
  /** Host only, any time: whether the cards wear their portraits and the table celebrates. */
  setFunMode: (fun: boolean) => void;
  /** Lobby only, anyone: the side you play for, or null to play for yourself. */
  setTeam: (team: TeamId | null) => void;
  /** Lobby only, anyone: how many cards over the usual four to deal you. */
  setExtraCards: (extra: number) => void;
  /** Lobby only, anyone: how many of your own cards you study before the first turn. */
  setPeeks: (peeks: number) => void;
  /** Lobby only, anyone: the name you are playing under. */
  setName: (name: string) => void;
  /**
   * Lobby only: put one group of settings back to its defaults. Your own seat
   * is yours to reset; the table's rules and its look are the host's.
   */
  resetSettings: (what: LobbyReset) => void;
  start: () => void;
  /** Host only: leave the showdown and put the scores up. */
  endGame: () => void;
  restart: () => void;
  act: (action: Action) => void;
  /** Say something in passing, in the same place every other notice appears. */
  notify: (text: string) => void;

  /** Press SLAP: claims a place in the queue and stops the table. */
  claimSlap: () => void;
  slap: (targetId: PlayerId, slot: number) => void;
  setPick: (pick: PickOne) => void;
  dismissKick: () => void;
  revealFor: (ownerId: PlayerId, slot: number) => Card | null;
  /** The gesture a given card is in the middle of, for everyone watching. */
  flashFor: (ownerId: PlayerId, slot: number) => Flash | null;
  pileFlash: (pile: "deck" | "discard") => boolean;
};

/**
 * The phases that hold a reveal with no clock on it.
 *
 * A card shown with a ttl of zero is not on a timer: it is held by the thing
 * that is still being decided, and goes down when that is over. Study holds
 * the cards you were dealt to learn until the last player hits Ready, and a
 * king's choice holds the two it is comparing until it has answered. A slap
 * being paid stops the table in the middle of either without ending it - the
 * reducer puts the phase back afterwards - so it holds them too.
 */
const HOLDS_REVEALS: ReadonlySet<Phase> = new Set<Phase>(["study", "powerKingChoice", "slapGiveCard"]);

const TOAST_MS = 3_500;
/**
 * How long a move stays visible as an animation.
 *
 * Generous, on purpose. This is the only way anyone finds out what another
 * player just did: the game is face down, so a card lighting up for a moment
 * is the entire report. A flash short enough to miss while you were looking
 * at your own hand may as well not have happened.
 */
const FLASH_MS = 2_600;
/**
 * How long a slapped card stays face up for the whole table.
 *
 * It went onto the pile in front of everyone, so there is nothing left to
 * hide - and a slap is the one moment in the game worth watching land.
 */
const SLAP_REVEAL_MS = 2_600;
/** How many past moves the table log keeps on screen. */
const LOG_LINES = 8;
/** How long a beaten slap can still be pressed, just to be timed in the log. */
const LATE_PRESS_MS = 1_000;
/**
 * How long the deal takes to reach every seat. Long enough to cover the last
 * card of a six-handed table, which goes out last.
 */
const DEAL_MS = 1_400;
/**
 * The longest a seat will hold its picked-up shape waiting for the cards in
 * the air to land.
 *
 * The flights themselves release it, so this never normally fires. It is here
 * because a seat stuck in the wrong shape would be a seat that is wrong for
 * the rest of the round, and a layout should not be able to be held hostage
 * by an animation that never reported back.
 */
const SETTLE_MAX_MS = 1_600;

export function useGame(): GameStore {
  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  const [view, setView] = useState<GameView | null>(null);
  const [me, setMe] = useState<PlayerId | null>(null);
  const [kicked, setKicked] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [reveals, setReveals] = useState<Reveal[]>([]);
  const [flashes, setFlashes] = useState<SlotFlash[]>([]);
  const [piles, setPiles] = useState<PileFlash[]>([]);
  const [log, setLog] = useState<LogLine[]>([]);
  const [dealing, setDealing] = useState(false);
  const [flights, setFlights] = useState<Flight[]>([]);
  /**
   * The seat whose picked-up shape is being held while its cards land. Set
   * only in that interval; who is holding a card for real is read off the view.
   */
  const [settling, setSettling] = useState<Held | null>(null);
  const [slapArmed, setSlapArmed] = useState(false);
  const [slapPending, setSlapPending] = useState(false);
  /** When the red the table flashes on a landed slap finishes fading. */
  const [slapPulse, setSlapPulse] = useState(0);
  const [lateSlap, setLateSlap] = useState(false);
  const [pick, setPick] = useState<PickOne>(null);

  const connection = useRef<Connection | null>(null);
  const toastId = useRef(0);
  const flightId = useRef(0);
  const logId = useRef(0);
  /** The phase we last saw, so a fresh deal can be told from a normal update. */
  const phaseRef = useRef<Phase | null>(null);
  /**
   * The card somebody was holding as of the last state we saw, so the moment
   * it is played can be told from every other update - that is the moment the
   * seat's shape has to be held rather than let go. It keeps the face too:
   * the view stops carrying it the instant the card is played.
   */
  const heldRef = useRef<Held | null>(null);
  const namesRef = useRef<Map<PlayerId, string>>(new Map());
  /**
   * Who is on which side, for the same reason the names are kept here: the
   * round-over event arrives on a handler captured once, and reading state
   * inside it would read it from first render.
   */
  const teamsRef = useRef<Map<PlayerId, TeamId | null>>(new Map());
  /**
   * Our own id, in a ref as well as state.
   *
   * The socket is opened once, so the event handler it is given is captured
   * once too. Reading `me` from state inside that handler would read the value
   * from first render - null - forever, which is how "You slapped" came out as
   * the player's own name.
   */
  const meRef = useRef<PlayerId | null>(null);
  /**
   * Cards waiting to cross the table, held until the table catches up.
   *
   * A move arrives as two messages - what happened, and then the new state -
   * and they are separate socket events, so they are separate renders. A
   * flight drawn on the first of them measures a table that has not moved
   * yet and reads a discard pile whose top card is still the old one, which
   * is how a card on its way to the pile came out printed as the card
   * already lying on it.
   *
   * So `fly` queues here and `flush` lets go, on the state that follows.
   * Every path on the server broadcasts state after its events, so one
   * always does - and `flush` runs on a timer too, in case a day comes when
   * one does not.
   */
  const pending = useRef<Omit<Flight, "id">[]>([]);

  const pushToast = useCallback((kind: Toast["kind"], text: string) => {
    const id = ++toastId.current;
    setToasts((current) => [...current, { id, kind, text }]);
    setTimeout(() => setToasts((current) => current.filter((t) => t.id !== id)), TOAST_MS);
  }, []);

  /** Start the animation for a move, on every card it touched. */
  const markFlash = useCallback((kind: Flash, slots: readonly SlotRef[]) => {
    if (slots.length === 0) return;
    const expiresAt = Date.now() + FLASH_MS;
    setFlashes((current) => [
      // A card can only be doing one thing at a time; the newest move wins.
      ...current.filter((f) => !slots.some((s) => s.ownerId === f.ownerId && s.slot === f.slot)),
      ...slots.map((s) => ({ ownerId: s.ownerId, slot: s.slot, kind, expiresAt })),
    ]);
  }, []);

  const markPile = useCallback((pile: PileFlash["pile"]) => {
    const expiresAt = Date.now() + FLASH_MS;
    setPiles((current) => [...current.filter((p) => p.pile !== pile), { pile, expiresAt }]);
  }, []);

  /**
   * Let go of the trips `fly` has been holding. See `pending`.
   */
  const flush = useCallback(() => {
    const trips = pending.current;
    if (trips.length === 0) return;
    pending.current = [];
    setFlights((current) => [...current, ...trips.map((trip) => ({ ...trip, id: ++flightId.current }))]);
  }, []);

  const fly = useCallback(
    (trips: Omit<Flight, "id">[]) => {
      if (trips.length === 0) return;
      // A table with motion turned off gets none of this. The rings still say
      // what happened; they just say it without anything moving.
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
      pending.current.push(...trips);
      setTimeout(flush, 120);
    },
    [flush],
  );

  const landed = useCallback((id: number) => {
    setFlights((current) => current.filter((f) => f.id !== id));
  }, []);

  const pushLog = useCallback((text: string) => {
    const id = ++logId.current;
    setLog((current) => [...current, { id, text }].slice(-LOG_LINES));
  }, []);

  const onEvent = useCallback(
    (event: ServerEvent) => {
      switch (event.t) {
        case "hello": {
          meRef.current = event.playerId;
          setMe(event.playerId);
          setKicked(null);
          return;
        }

        case "game.state": {
          // A fresh deal wipes the slate: last round's peeks, animations and
          // log lines describe cards that are no longer on the table.
          if (phaseRef.current !== "study" && event.view.phase === "study") {
            setReveals([]);
            setFlashes([]);
            setPiles([]);
            setFlights([]);
            pending.current = [];
            setLog([]);
            // Nothing is owed a landing any more, so no seat is holding a
            // shape for one.
            setSettling(null);
            heldRef.current = null;
            // A new hand is on its way out to the seats.
            setDealing(true);
          }
          /*
           * Whatever was holding the unclocked cards up has let go of them, so
           * they go down - all at once, the moment the phase moves on. That is
           * what the opening peek is: everybody looking until everybody is
           * done, rather than each player racing their own four-second timer.
           * It is also how a king's two cards come back over, once it has
           * said whether to swap them.
           */
          if (!HOLDS_REVEALS.has(event.view.phase)) {
            setReveals((current) =>
              current.some((r) => !Number.isFinite(r.expiresAt))
                ? current.filter((r) => Number.isFinite(r.expiresAt))
                : current,
            );
          }
          phaseRef.current = event.view.phase;

          /*
           * The card that was in somebody's hand has been played.
           *
           * This is the one update that must not be allowed to change the
           * table's shape, because it is also the update the flights are
           * measured against: the seat keeps the shape it had while the card
           * was in it until those cards have landed. See `Held`.
           */
          const wasHeld = heldRef.current;
          heldRef.current =
            event.view.heldBy === null
              ? null
              : {
                  by: event.view.heldBy,
                  card: event.view.heldCard,
                  fromDiscard: event.view.heldFromDiscard,
                  settling: false,
                };
          if (heldRef.current !== null) {
            // Somebody is holding one for real, which is its own shape.
            setSettling(null);
          } else if (wasHeld !== null) {
            setSettling({ ...wasHeld, settling: true });
          }

          setView((previous) => {
            // A view that arrives out of order would rewind the table.
            if (previous !== null && event.view.version < previous.version) return previous;
            return event.view;
          });
          // The table has moved, so whatever was waiting to cross it can go.
          flush();
          for (const player of event.view.players) {
            namesRef.current.set(player.id, player.name);
            teamsRef.current.set(player.id, player.team);
          }
          return;
        }

        case "card.revealed": {
          // Peeks are transient by design: this is the only time the server
          // sends this face, so remembering it is the player's job. A ttl of
          // zero is the exception - a card with no clock, held until the
          // phase that showed it is over.
          const expiresAt = event.ttlMs <= 0 ? Number.POSITIVE_INFINITY : Date.now() + event.ttlMs;
          setReveals((current) => [
            ...current.filter((r) => !(r.ownerId === event.ownerId && r.slot === event.slot)),
            { ownerId: event.ownerId, slot: event.slot, card: event.card, expiresAt },
          ]);
          return;
        }

        case "table.event": {
          // Everything the table would have watched happen, replayed on every
          // screen at once: the card that was flipped, the two that changed
          // places, the pile that moved.
          const flash = FLASH_FOR[event.kind];
          if (flash !== null) markFlash(flash, event.slots);
          const pile = PILE_FOR[event.kind];
          if (pile !== null) markPile(pile);
          fly(tripsFor(event.kind, event.byId, event.slots));
          pushLog(describeTableEvent(event.kind, event.byId, event.slots, namesRef.current, meRef.current));
          return;
        }

        case "slap.logged": {
          const mine = event.playerId === meRef.current;
          if (mine) setLateSlap(false);
          else if (event.behindMs === null) setLateSlap(true);
          pushLog(describeSlapTime(event.playerId, event.behindMs, namesRef.current, meRef.current));
          return;
        }

        case "slap.resolved": {
          // A contested race arrives as several of these, one per slap the
          // queue reached. Only the one about my own slap settles my pending
          // flash; the rest are other people's slaps, to watch and be told of.
          if (event.slapperId === meRef.current) {
            setSlapPending(false);
            setSlapArmed(false);
          }
          if (
            event.outcome !== "noLongerValid" &&
            event.outcome !== "lostRace" &&
            event.outcome !== "cannotPayPartner"
          ) {
            markFlash("slap", [{ ownerId: event.targetId, slot: event.slot }]);
            if (event.outcome !== "wrongRankPenalty") markPile("discard");
          }
          /*
           * Every slap turns its card face up for everybody, in the place it
           * was slapped out of. Slapping is a card being flipped on the table
           * in front of the whole room, so the whole room reads it - and that
           * holds for a wrong slap too, which puts the card back but cannot
           * put the secret back.
           */
          if (event.card !== null) {
            const card = event.card;
            // Only a slap that landed crosses the table: a wrong one leaves
            // the card where it was, so nothing travels to the pile.
            if (event.outcome !== "wrongRankPenalty") {
              fly([
                {
                  from: [`slot:${event.targetId}:${event.slot}`, `seat:${event.targetId}`],
                  to: ["discard"],
                  face: card,
                },
              ]);
            }
            setReveals((current) => [
              ...current.filter((r) => !(r.ownerId === event.targetId && r.slot === event.slot)),
              { ownerId: event.targetId, slot: event.slot, card, expiresAt: Date.now() + SLAP_REVEAL_MS },
            ]);
            setSlapPulse(Date.now() + SLAP_REVEAL_MS);
          }
          pushToast(...describeSlap(event, namesRef.current, meRef.current));
          return;
        }

        case "game.over": {
          const team = event.winningTeam;
          // Said as a side when the table is playing sides: the hands were
          // totalled per team, so naming one player would be the wrong answer
          // to who won even when they held the best hand in it.
          if (team !== null) {
            const mine = teamsRef.current.get(meRef.current ?? "") === team;
            pushToast(mine ? "good" : "info", mine ? "Your team wins the round" : `Team ${team} wins the round`);
            return;
          }
          const winner = namesRef.current.get(event.winnerId) ?? "someone";
          const mine = event.winnerId === meRef.current;
          pushToast(mine ? "good" : "info", mine ? "You win the round" : `${winner} wins the round`);
          return;
        }

        case "kicked": {
          clearToken();
          meRef.current = null;
          setKicked(event.reason);
          setView(null);
          setMe(null);
          return;
        }

        case "error": {
          if (event.code === "sessionInvalid" && readToken() !== null) {
            // A stale token from a finished or reaped game: forget it quietly
            // rather than showing the player an error they cannot act on.
            clearToken();
            return;
          }
          setSlapPending(false);
          pushToast("bad", event.message);
          return;
        }

        default:
          return;
      }
    },
    [pushToast, markFlash, markPile, pushLog, fly, flush],
  );

  useEffect(() => {
    const conn = connect({ onEvent, onStatus: setStatus });
    connection.current = conn;
    return () => {
      conn.close();
      connection.current = null;
    };
    // One connection for the life of the component: `onEvent` depends only on
    // `pushToast`, which is stable, so this never needs to reconnect.
  }, [onEvent]);

  /** Drop reveals whose time is up, which is what flips the card back over. */
  useEffect(() => {
    // A card with no clock on it is not waiting for anything; it goes down
    // when its phase ends, not when a timer says so.
    const timed = reveals.filter((r) => Number.isFinite(r.expiresAt));
    if (timed.length === 0) return;
    const soonest = Math.min(...timed.map((r) => r.expiresAt));
    const timer = setTimeout(
      () => setReveals((current) => current.filter((r) => r.expiresAt > Date.now())),
      Math.max(50, soonest - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [reveals]);

  /**
   * Let a seat go back to its own shape, once the cards it threw have landed.
   *
   * The flights release it rather than a timer, so the settle happens on the
   * card arriving however long the trip took - and where there are no flights
   * at all, which is every table with motion turned off, it releases on the
   * next render and the layout simply follows the state as it used to.
   */
  useEffect(() => {
    if (settling === null) return;
    if (flights.length === 0) {
      setSettling(null);
      return;
    }
    const timer = setTimeout(() => setSettling(null), SETTLE_MAX_MS);
    return () => clearTimeout(timer);
  }, [settling, flights.length]);

  /** Animations are transient; drop them once they have played out. */
  useEffect(() => {
    if (flashes.length === 0) return;
    const soonest = Math.min(...flashes.map((f) => f.expiresAt));
    const timer = setTimeout(
      () => setFlashes((current) => current.filter((f) => f.expiresAt > Date.now())),
      Math.max(50, soonest - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [flashes]);

  useEffect(() => {
    if (piles.length === 0) return;
    const soonest = Math.min(...piles.map((p) => p.expiresAt));
    const timer = setTimeout(
      () => setPiles((current) => current.filter((p) => p.expiresAt > Date.now())),
      Math.max(50, soonest - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [piles]);

  /** The red fades on its own; this is what takes the class back off. */
  useEffect(() => {
    if (slapPulse <= Date.now()) return;
    const timer = setTimeout(() => setSlapPulse(0), slapPulse - Date.now());
    return () => clearTimeout(timer);
  }, [slapPulse]);

  /** The deal is over once the last card has reached the last seat. */
  useEffect(() => {
    if (!dealing) return;
    const timer = setTimeout(() => setDealing(false), DEAL_MS);
    return () => clearTimeout(timer);
  }, [dealing]);

  /*
   * Once the table has actually stopped on the slap, the view is the authority
   * on who is picking and the optimistic flag has done its job. It is dropped
   * rather than left to time out: a claimed slap is not a mode you can fall
   * out of, you owe the table a card either way.
   */
  useEffect(() => {
    if (!slapArmed) return;
    if (view?.slapLock != null) setSlapArmed(false);
  }, [slapArmed, view?.slapLock]);

  const send = useCallback((msg: ClientMsg) => connection.current?.send(msg), []);

  const act = useCallback((action: Action) => send({ t: "act", action }), [send]);

  const slap = useCallback(
    (targetId: PlayerId, slot: number) => {
      // Flash locally at once. The server is still the authority, and will
      // correct this with a slap.resolved either way.
      setSlapPending(true);
      setSlapArmed(false);
      setPick(null);
      send({ t: "act", action: { a: "slap", targetId, slot } });
    },
    [send],
  );

  /**
   * Press SLAP without naming a card yet.
   *
   * This is the gesture that stops the table: from here the game waits on you
   * until you flip a card over, so there is nothing to cancel and nothing to
   * time out locally - the server is holding the queue.
   */
  const slapOpen = view?.slapOpen === true;
  const claimSlap = useCallback(() => {
    // Too late to be played: it is only sent to be timed, so nothing is armed.
    if (slapOpen) {
      setSlapArmed(true);
      setPick(null);
    }
    send({ t: "act", action: { a: "slapClaim" } });
  }, [send, slapOpen]);

  useEffect(() => {
    if (!lateSlap) return;
    const timer = setTimeout(() => setLateSlap(false), LATE_PRESS_MS);
    return () => clearTimeout(timer);
  }, [lateSlap]);

  const revealFor = useCallback(
    (ownerId: PlayerId, slot: number): Card | null =>
      reveals.find((r) => r.ownerId === ownerId && r.slot === slot)?.card ?? null,
    [reveals],
  );

  const flashFor = useCallback(
    (ownerId: PlayerId, slot: number): Flash | null =>
      flashes.find((f) => f.ownerId === ownerId && f.slot === slot)?.kind ?? null,
    [flashes],
  );

  const pileFlash = useCallback(
    (pile: PileFlash["pile"]): boolean => piles.some((p) => p.pile === pile),
    [piles],
  );

  /*
   * Somebody holding a card outranks a seat still settling after one: the
   * view is the truth about the table, and the settle is only the moment
   * after it that the table has not caught up with yet.
   */
  const held = useMemo<Held | null>(() => {
    if (view?.heldBy == null) return settling;
    return { by: view.heldBy, card: view.heldCard, fromDiscard: view.heldFromDiscard, settling: false };
  }, [view?.heldBy, view?.heldCard, view?.heldFromDiscard, settling]);

  return useMemo<GameStore>(
    () => ({
      status,
      view,
      me,
      kicked,
      toasts,
      reveals,
      log,
      dealing,
      flights,
      held,
      landed,
      slapArmed,
      lateSlap,
      slapPending,
      slapPulse: slapPulse > Date.now(),
      pick,
      createRoom: (name) => send({ t: "room.create", name }),
      joinRoom: (code, name) => send({ t: "room.join", code: code.trim().toUpperCase(), name }),
      leave: () => {
        clearToken();
        send({ t: "room.leave" });
        meRef.current = null;
        setView(null);
        setMe(null);
      },
      kick: (playerId) => send({ t: "lobby.kick", playerId }),
      setDecks: (decks) => send({ t: "lobby.decks", decks }),
      setBack: (back) => send({ t: "lobby.back", back }),
      setPowers: (optional) => send({ t: "lobby.powers", optional }),
      setChainSlaps: (allow) => send({ t: "lobby.chainSlaps", allow }),
      setFunMode: (fun) => send({ t: "lobby.funMode", fun }),
      setTeam: (team) => send({ t: "lobby.team", team }),
      setExtraCards: (extra) => send({ t: "lobby.extraCards", extra }),
      setPeeks: (peeks) => send({ t: "lobby.peeks", peeks }),
      setName: (name) => send({ t: "lobby.name", name }),
      resetSettings: (what) => send({ t: "lobby.reset", what }),
      start: () => send({ t: "lobby.start" }),
      endGame: () => send({ t: "lobby.endGame" }),
      restart: () => send({ t: "lobby.restart" }),
      act,
      notify: (text) => pushToast("info", text),
      claimSlap,
      slap,
      setPick,
      dismissKick: () => setKicked(null),
      revealFor,
      flashFor,
      pileFlash,
    }),
    [
      status,
      view,
      me,
      kicked,
      toasts,
      reveals,
      log,
      dealing,
      flights,
      held,
      landed,
      slapArmed,
      lateSlap,
      slapPending,
      slapPulse,
      pick,
      send,
      act,
      pushToast,
      slap,
      claimSlap,
      revealFor,
      flashFor,
      pileFlash,
    ],
  );
}

/**
 * Which cards a move sends across the table, and between where.
 *
 * Every end is a list, because a trip can start somewhere that has stopped
 * existing by the time it is drawn: the card somebody has drawn is gone from
 * the table the instant they play it, so the seat it was held at stands in
 * behind it.
 *
 * `peek` and `cambio` send nothing. Nothing moved - a look is a look - and a
 * card gliding about to say otherwise would be a lie about the state.
 */
function tripsFor(kind: TableEventKind, byId: PlayerId, slots: readonly SlotRef[]): Omit<Flight, "id">[] {
  const held = [`held:${byId}`, `seat:${byId}`];
  const at = (ref: SlotRef): string[] => [`slot:${ref.ownerId}:${ref.slot}`, `seat:${ref.ownerId}`];
  const [a, b] = slots;

  switch (kind) {
    case "draw":
      return [{ from: ["deck"], to: held, face: "down" }];
    // Face up both ways: it was the top of the pile, so the table read it on
    // the way out and there is nothing to hide on the way across.
    case "take":
      return [{ from: ["discard"], to: held, face: "heldCard" }];
    case "discard":
      return [{ from: held, to: ["discard"], face: "discardTop" }];
    /*
     * Two cards, in opposite directions: the drawn one going into the hand,
     * and the one it displaces leaving for the pile. Both ends of the trade
     * are the same slot, which is exactly what the move is.
     */
    case "replace":
      return a === undefined
        ? []
        : [
            { from: held, to: at(a), face: "down" },
            { from: at(a), to: ["discard"], face: "discardTop" },
          ];
    case "swap":
      return a === undefined || b === undefined
        ? []
        : [
            { from: at(a), to: at(b), face: "down" },
            { from: at(b), to: at(a), face: "down" },
          ];
    case "give":
      return a === undefined || b === undefined ? [] : [{ from: at(a), to: at(b), face: "down" }];
    case "penalty":
      return a === undefined ? [] : [{ from: ["deck"], to: at(a), face: "down" }];
    case "peek":
    case "cambio":
    case "lastCall":
      return [];
    default:
      return [];
  }
}

/** The animation each move plays on the cards it touched. */
const FLASH_FOR: Record<TableEventKind, Flash | null> = {
  draw: null,
  take: null,
  discard: null,
  replace: "replace",
  peek: "peek",
  swap: "swap",
  give: "give",
  penalty: "penalty",
  cambio: null,
  lastCall: null,
};

/** The pile each move makes move, so it pulses at the same time. */
const PILE_FOR: Record<TableEventKind, PileFlash["pile"] | null> = {
  draw: "deck",
  take: "discard",
  discard: "discard",
  replace: "discard",
  peek: null,
  swap: null,
  give: null,
  penalty: "deck",
  cambio: null,
  lastCall: null,
};

/**
 * A move in one line, the way a player at the table would say it. Written
 * from the reader's point of view, so your own moves read as "You".
 */
function describeTableEvent(
  kind: TableEventKind,
  byId: PlayerId,
  slots: readonly SlotRef[],
  names: Map<PlayerId, string>,
  me: PlayerId | null,
): string {
  const who = byId === me ? "You" : (names.get(byId) ?? "Someone");
  const verb = (plural: string, singular: string): string => (byId === me ? plural : singular);
  /** A card's owner, possessively, collapsing to "their own" for the mover. */
  const owner = (id: PlayerId): string =>
    id === byId ? (byId === me ? "your own" : "their own") : id === me ? "your" : `${names.get(id) ?? "someone"}'s`;

  switch (kind) {
    case "draw":
      return `${who} ${verb("draw", "draws")} from the deck`;
    case "take":
      return `${who} ${verb("take", "takes")} the discard`;
    case "discard":
      return `${who} ${verb("discard", "discards")} the drawn card`;
    case "replace":
      return `${who} ${verb("swap", "swaps")} it into ${byId === me ? "your" : "their"} hand`;
    case "peek": {
      const target = slots[0];
      return target === undefined
        ? `${who} ${verb("look", "looks")} at a card`
        : `${who} ${verb("look", "looks")} at ${owner(target.ownerId)} card`;
    }
    case "swap": {
      const [a, b] = slots;
      if (a === undefined || b === undefined) return `${who} ${verb("swap", "swaps")} two cards`;
      return a.ownerId === b.ownerId
        ? `${who} ${verb("swap", "swaps")} two of ${owner(a.ownerId)} cards`
        : `${who} ${verb("swap", "swaps")} ${owner(a.ownerId)} card with ${owner(b.ownerId)}`;
    }
    case "give": {
      const target = slots[0];
      const to = target === undefined || target.ownerId === me ? "you" : (names.get(target.ownerId) ?? "them");
      return `${who} ${verb("hand", "hands")} ${to} a card`;
    }
    case "penalty":
      return `${who} ${verb("take", "takes")} a penalty card`;
    case "cambio":
      return `${who} ${verb("call", "calls")} Cambio`;
    // Said without a name: the round ending is the table's business, not the
    // business of whoever happened to make the last move.
    case "lastCall":
      return "Last call - slap now or the cards go over";
    default:
      return "";
  }
}

/** One slap in the log: who, and how far behind the first one it was. */
function describeSlapTime(
  playerId: PlayerId,
  behindMs: number | null,
  names: Map<PlayerId, string>,
  me: PlayerId | null,
): string {
  const who = playerId === me ? "You" : (names.get(playerId) ?? "Someone");
  if (behindMs === null) return `${who} slapped`;
  const ms = Math.round(behindMs);
  return `${who} slapped ${ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`} after`;
}

function describeSlap(
  event: Extract<ServerEvent, { t: "slap.resolved" }>,
  names: Map<PlayerId, string>,
  me: PlayerId | null,
): [Toast["kind"], string] {
  const mine = event.slapperId === me;
  const nameOf = (id: PlayerId): string => (id === me ? "You" : (names.get(id) ?? "someone"));
  const slapper = nameOf(event.slapperId);
  const by = event.marginMs !== null && event.marginMs > 0 ? ` by ${Math.round(event.marginMs)}ms` : "";

  switch (event.outcome) {
    case "ownCardDiscarded":
      return [mine ? "good" : "info", `${slapper} slapped${by}`];
    case "otherCardDiscarded":
      return [mine ? "good" : "info", `${slapper} slapped someone else's card${by}`];
    case "cannotPayPartner":
      // Not a wrong slap - an impossible one, and the reason is worth saying:
      // the player is holding nothing, which is exactly why they tried it.
      return [
        "info",
        mine
          ? "Nothing in your hand to hand your partner - slap an opponent"
          : `${slapper} had nothing to hand their partner`,
      ];
    case "wrongRankPenalty":
      return [mine ? "bad" : "info", `${slapper} slapped wrong and took a card`];
    case "noPickPenalty":
      return [
        mine ? "bad" : "info",
        mine ? "You ran out of time to pick and took a card" : `${slapper} never picked and took a card`,
      ];
    case "lostRace":
      // Being behind in the queue is a reprieve, not a loss: the slap ahead of
      // yours was right, so yours never had to be played.
      return event.endedById === null
        ? ["info", "Your slap was too late"]
        : ["info", `${nameOf(event.endedById)} got there first - your slap was not played`];
    case "sealedTop":
      // Not a wrong slap - an impossible one. It costs nothing, so it is
      // worth saying why rather than leaving the player to guess.
      return ["info", "That card was slapped down - play over it first"];
    case "noLongerValid":
      return ["info", "That slap was no longer valid"];
    default:
      return ["info", "Slap"];
  }
}

export type { ErrorCode };
