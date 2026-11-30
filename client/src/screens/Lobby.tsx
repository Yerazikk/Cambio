import {
  CARDS_PER_DECK,
  CARD_BACKS,
  DECK_CHOICES,
  HAND_SIZE,
  INITIAL_PEEKS,
  MAX_EXTRA_CARDS,
  MIN_PLAYERS,
  TEAMS,
  dealBudget,
  dealFits,
  teamsInPlay,
  type GameView,
  type PlayerId,
  type TeamId,
} from "@cambio/shared";
import { backImageUrl } from "../backs.js";
import { Crowned } from "../components/Crown.js";

export type LobbyProps = {
  view: GameView;
  me: PlayerId;
  onKick: (playerId: PlayerId) => void;
  onDecks: (decks: number) => void;
  onBack: (back: string) => void;
  onPowers: (optional: boolean) => void;
  onChainSlaps: (allow: boolean) => void;
  /** Anyone, not just the host: the side you play for. */
  onTeam: (team: TeamId | null) => void;
  /** Anyone, not just the host: how many cards over the usual four to be dealt. */
  onExtraCards: (extra: number) => void;
  onStart: () => void;
  onLeave: () => void;
  /** Says the code has been copied, in the place every other notice appears. */
  onNotify: (text: string) => void;
};

export function Lobby({
  view,
  me,
  onKick,
  onDecks,
  onBack,
  onPowers,
  onChainSlaps,
  onTeam,
  onExtraCards,
  onStart,
  onLeave,
  onNotify,
}: LobbyProps): React.JSX.Element {
  const amHost = view.players.find((p) => p.id === me)?.isHost === true;
  const enough = view.players.length >= MIN_PLAYERS;
  const myTeam = view.players.find((p) => p.id === me)?.team ?? null;
  /*
   * Teams are only worth saying anything about once somebody has a partner.
   * A letter one player holds alone scores exactly as that player does, so the
   * hint under the picker reads as the invitation it is until then.
   */
  const teamed = teamsInPlay(view.players);

  /*
   * Extra cards, and whether the deck can stand any more of them.
   *
   * `left` is what the deal would leave to play the round out of, which is
   * worth printing: extra cards come off the same deck everybody draws from,
   * so a table that loads up on them is also shortening the round.
   */
  const myExtra = view.players.find((p) => p.id === me)?.extraCards ?? 0;
  const hands = view.players.map((p) => HAND_SIZE + p.extraCards);
  const { left } = dealBudget(hands, view.decks);
  const roomForMore = dealFits(
    view.players.map((p) => HAND_SIZE + p.extraCards + (p.id === me ? 1 : 0)),
    view.decks,
  );
  const dealFitsNow = dealFits(hands, view.decks);

  /**
   * The capsule is a button and the code is all that is printed in it, so
   * what it does has to be said when it is pressed rather than labelled.
   * Silence on failure would be worse than useless - the player would be
   * pasting nothing - so a refused clipboard says so.
   */
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(view.code);
      onNotify("Copied to clipboard");
    } catch {
      onNotify("Could not copy - the code is on screen");
    }
  };

  return (
    <main className="lobby">
      <header className="lobby__head">
        <h1 className="lobby__title">Table</h1>
        <button type="button" className="code" onClick={copy} data-testid="room-code" title="Copy the code">
          <span className="code__value">{view.code}</span>
        </button>
      </header>

      <p className="lobby__blurb">Share the code.</p>

      <ul className="lobby__players">
        {view.players.map((player) => (
          <li key={player.id} className="lobby__player" data-testid={`lobby-player-${player.name}`}>
            <span className="lobby__playerName">
              <Crowned name={player.name} isHost={player.isHost} />
              {/*
                The letter a player holds - set in ink when it is yours too.
                This is what makes joining somebody possible: you read their
                letter off their row and tap it in the picker below.
              */}
              {player.team !== null && (
                <span
                  className={`chip chip--team${player.team === myTeam ? " chip--team-mine" : ""}`}
                  data-testid={`team-of-${player.name}`}
                >
                  {player.team}
                </span>
              )}
              {/*
                How many cards over the usual four they asked for. Shown here
                because it is a handicap, and a handicap nobody can see is
                just a player quietly losing.
              */}
              {player.extraCards > 0 && (
                <span className="chip chip--quiet" data-testid={`extra-of-${player.name}`}>
                  +{player.extraCards}
                </span>
              )}
              {player.id === me && <span className="chip chip--quiet">you</span>}
              {!player.connected && <span className="chip chip--quiet">away</span>}
            </span>
            {amHost && player.id !== me && (
              <button
                type="button"
                className="button button--ghost button--small"
                onClick={() => onKick(player.id)}
                data-testid={`kick-${player.name}`}
              >
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>

      {/*
        Your side. Everyone sets their own rather than the host assigning them,
        because the letters are on the rows above: joining a partner is tapping
        the one they already hold.
      */}
      <section className="setting setting--said" aria-label="Your team">
        <span className="setting__label">Team</span>
        <div className="decks__choices" role="group">
          <button
            type="button"
            className={`decks__choice decks__choice--wide${myTeam === null ? " decks__choice--on" : ""}`}
            aria-pressed={myTeam === null}
            onClick={() => onTeam(null)}
            data-testid="team-solo"
          >
            Solo
          </button>
          {TEAMS.map((team) => {
            const chosen = myTeam === team;
            return (
              <button
                key={team}
                type="button"
                className={`decks__choice decks__choice--team${chosen ? " decks__choice--on" : ""}`}
                aria-pressed={chosen}
                onClick={() => onTeam(team)}
                data-testid={`team-${team}`}
              >
                {team}
              </button>
            );
          })}
        </div>
        <p className="setting__hint" data-testid="team-hint">
          {teamed
            ? "Scores are totalled per team at the end of the round"
            : "Pick the letter a partner is on and your scores are totalled together"}
        </p>
      </section>

      {/*
        Your own handicap. A stepper rather than a row of stops: it is a count
        you nudge up until the hand feels hard enough, and the two buttons say
        which way without needing to read a number off a track first.
      */}
      <section className="setting setting--said" aria-label="Your extra cards">
        <span className="setting__label">Extras</span>
        <div className="decks__choices" role="group">
          <button
            type="button"
            className="decks__choice decks__choice--step"
            disabled={myExtra <= 0}
            onClick={() => onExtraCards(myExtra - 1)}
            aria-label="one fewer extra card"
            data-testid="extra-fewer"
          >
            &minus;
          </button>
          <span className="setting__count" data-testid="extra-count">
            {HAND_SIZE + myExtra} cards
          </span>
          <button
            type="button"
            className="decks__choice decks__choice--step"
            disabled={myExtra >= MAX_EXTRA_CARDS || !roomForMore}
            onClick={() => onExtraCards(myExtra + 1)}
            aria-label="one more extra card"
            data-testid="extra-more"
          >
            +
          </button>
        </div>
        <p className="setting__hint" data-testid="extra-hint">
          {!dealFitsNow
            ? "Not enough cards in the deck for these hands - add a deck, or give some back"
            : myExtra === 0
              ? `Deal yourself more than four and you still only study ${INITIAL_PEEKS} of them`
              : `${HAND_SIZE + myExtra} to remember, still ${INITIAL_PEEKS} to study — ${left} left in the deck`}
        </p>
      </section>

      <section className="setting" aria-label="Decks in play">
        <span className="setting__label">Decks</span>
        <div className="decks__choices" role="group">
          {DECK_CHOICES.map((count) => {
            const chosen = view.decks === count;
            return (
              <button
                key={count}
                type="button"
                className={`decks__choice${chosen ? " decks__choice--on" : ""}`}
                aria-pressed={chosen}
                disabled={!amHost}
                onClick={() => onDecks(count)}
                data-testid={`decks-${count}`}
              >
                {count}
              </button>
            );
          })}
        </div>
        <p className="setting__hint" data-testid="decks-hint">
          {view.decks * CARDS_PER_DECK} cards
        </p>
      </section>

      {/*
        Whether a power you trigger is a power you have to use. It is the one
        setting that changes how a turn is played rather than what the table
        looks like, so it says what each choice means rather than leaving the
        host to find out mid-round.
      */}
      <section className="setting setting--said" aria-label="Powers">
        <span className="setting__label">Powers</span>
        <div className="decks__choices" role="group">
          <button
            type="button"
            className={`decks__choice decks__choice--wide${view.optionalPowers ? "" : " decks__choice--on"}`}
            aria-pressed={!view.optionalPowers}
            disabled={!amHost}
            onClick={() => onPowers(false)}
            data-testid="powers-required"
          >
            Must use
          </button>
          <button
            type="button"
            className={`decks__choice decks__choice--wide${view.optionalPowers ? " decks__choice--on" : ""}`}
            aria-pressed={view.optionalPowers}
            disabled={!amHost}
            onClick={() => onPowers(true)}
            data-testid="powers-optional"
          >
            Optional
          </button>
        </div>
        <p className="setting__hint" data-testid="powers-hint">
          {view.optionalPowers
            ? "A power you trigger may be waved away"
            : "Discard from the deck and you use what the card does"}
        </p>
      </section>

      {/*
        Whether a card a slap puts on the pile is itself a live target. Off
        is the plainer game: one slap settles one card, and the next one has
        to wait for a card played off somebody's turn.
      */}
      <section className="setting setting--said" aria-label="Slapping">
        <span className="setting__label">Slapping</span>
        <div className="decks__choices" role="group">
          <button
            type="button"
            className={`decks__choice decks__choice--wide${view.chainSlaps ? "" : " decks__choice--on"}`}
            aria-pressed={!view.chainSlaps}
            disabled={!amHost}
            onClick={() => onChainSlaps(false)}
            data-testid="slaps-sealed"
          >
            One at a time
          </button>
          <button
            type="button"
            className={`decks__choice decks__choice--wide${view.chainSlaps ? " decks__choice--on" : ""}`}
            aria-pressed={view.chainSlaps}
            disabled={!amHost}
            onClick={() => onChainSlaps(true)}
            data-testid="slaps-chain"
          >
            Chained
          </button>
        </div>
        <p className="setting__hint" data-testid="slaps-hint">
          {view.chainSlaps
            ? "A slapped card can be slapped on in turn"
            : "A slapped card closes the pile until someone plays over it"}
        </p>
      </section>

      <section className="backs" aria-label="Card back">
        <span className="setting__label">Cards</span>
        <div className="backs__choices" role="group">
          {CARD_BACKS.map((back) => {
            const chosen = view.back === back.id;
            return (
              <button
                key={back.id}
                type="button"
                className={`backs__choice${chosen ? " backs__choice--on" : ""}`}
                style={{ backgroundImage: `url("${backImageUrl(back.id)}")` }}
                aria-pressed={chosen}
                aria-label={back.label}
                title={back.label}
                disabled={!amHost}
                onClick={() => onBack(back.id)}
                data-testid={`back-${back.id}`}
              />
            );
          })}
        </div>
      </section>

      <div className="lobby__actions">
        {amHost ? (
          <button
            type="button"
            className="button button--primary"
            disabled={!enough || !dealFitsNow}
            onClick={onStart}
            data-testid="start-button"
          >
            {!enough
              ? `Waiting for ${MIN_PLAYERS - view.players.length} more`
              : dealFitsNow
                ? "Start the round"
                : "Too many cards for the deck"}
          </button>
        ) : (
          <p className="lobby__waiting" data-testid="waiting-for-host">
            Waiting for the host to start&hellip;
          </p>
        )}
        <button type="button" className="button button--ghost" onClick={onLeave} data-testid="leave-button">
          Leave
        </button>
      </div>
    </main>
  );
}
