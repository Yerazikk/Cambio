import { useRef, useState } from "react";
import {
  CARDS_PER_DECK,
  CARD_BACKS,
  DECK_CHOICES,
  HAND_SIZE,
  INITIAL_PEEKS,
  MAX_EXTRA_CARDS,
  MAX_NAME_LENGTH,
  MIN_PLAYERS,
  TEAMS,
  dealFits,
  teamsInPlay,
  type GameView,
  type PlayerId,
  type TeamId,
} from "@cambio/shared";
import { backImageUrl } from "../backs.js";
import { Crown, Crowned } from "../components/Crown.js";
import { rememberName } from "../name.js";

export type LobbyProps = {
  view: GameView;
  me: PlayerId;
  onKick: (playerId: PlayerId) => void;
  onDecks: (decks: number) => void;
  onBack: (back: string) => void;
  onPowers: (optional: boolean) => void;
  onChainSlaps: (allow: boolean) => void;
  /** Host only: whether the cards wear their portraits and the table celebrates. */
  onFunMode: (fun: boolean) => void;
  /** Anyone, not just the host: the side you play for. */
  onTeam: (team: TeamId | null) => void;
  /** Anyone, not just the host: how many cards over the usual four to be dealt. */
  onExtraCards: (extra: number) => void;
  /** Anyone, not just the host: how many of your own cards you study before the first turn. */
  onPeeks: (peeks: number) => void;
  /** Anyone, lobby only: the name you play under. Yours alone - see `MyName`. */
  onRename: (name: string) => void;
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
  onFunMode,
  onTeam,
  onExtraCards,
  onPeeks,
  onRename,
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
   * line behind the name reads as the invitation it is until then.
   */
  const teamed = teamsInPlay(view.players);

  /*
   * Extra cards, the hand they add up to, and whether the deck can stand any
   * more of them - extras come off the same pack everybody draws from, so a
   * table that loads up on them is also shortening its own round.
   *
   * The study is capped by the hand rather than by a constant: ask for four
   * extra cards and you may start the round knowing all eight.
   */
  const myExtra = view.players.find((p) => p.id === me)?.extraCards ?? 0;
  const myHand = HAND_SIZE + myExtra;
  const myPeeks = view.players.find((p) => p.id === me)?.initialPeeks ?? INITIAL_PEEKS;
  /*
   * Said three ways: the two ends of the range are the whole point of the
   * control, and everything between them is a count.
   */
  const studySay =
    myPeeks === 0
      ? "Start without seeing your cards"
      : myPeeks >= myHand
        ? "See your entire hand before playing"
        : `See ${myPeeks} card${myPeeks === 1 ? "" : "s"} before playing`;
  const hands = view.players.map((p) => HAND_SIZE + p.extraCards);
  const roomForMore = dealFits(
    view.players.map((p) => HAND_SIZE + p.extraCards + (p.id === me ? 1 : 0)),
    view.decks,
  );
  const dealFitsNow = dealFits(hands, view.decks);

  /*
   * How this table has been set, said in words.
   *
   * These are the host's four, and they are the host's alone: the same
   * sentences that sit behind the names on the host's own controls, read off
   * rather than pressed. A player used to get the controls too, greyed out -
   * four rows of buttons that look like the game is asking and then refuse
   * the tap. Saying what the rule is costs a line each and answers the only
   * question a player actually has about them.
   */
  const gameRules = [
    { what: "Decks", is: `${view.decks} (${view.decks * CARDS_PER_DECK} cards)`, testId: "rule-decks" },
    { what: "Powers", is: view.optionalPowers ? "Optional" : "Must use", testId: "rule-powers" },
    { what: "Slapping", is: view.chainSlaps ? "Chained" : "One at a time", testId: "rule-slaps" },
    { what: "Fun", is: view.funMode ? "On" : "Off", testId: "rule-fun" },
  ];

  /**
   * The capsule is a button and the code is all that is printed in it, so
   * what it does has to be said when it is pressed rather than labelled.
   * Silence on failure would be worse than useless - the player would be
   * pasting nothing - so a refused clipboard says so.
   */
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(view.code);
      onNotify("Code copied");
    } catch {
      onNotify("Couldn't copy code");
    }
  };

  return (
    <main className="lobby">
      <header className="lobby__head">
        <h1 className="lobby__title">Table</h1>
        <button type="button" className="code" onClick={copy} data-testid="room-code" title="Copy code">
          <span className="code__value">{view.code}</span>
        </button>
      </header>

      <p className="lobby__blurb">Share the room code</p>

      <ul className="lobby__players">
        {view.players.map((player) => (
          <li key={player.id} className="lobby__player" data-testid={`lobby-player-${player.name}`}>
            <span className="lobby__playerName">
              {/*
                Your own name is the one thing on this list you can change, so
                on your row it is a field waiting to be opened and on every
                other row it is just a name.
              */}
              {player.id === me ? (
                <MyName name={player.name} isHost={player.isHost} onRename={onRename} />
              ) : (
                <Crowned name={player.name} isHost={player.isHost} />
              )}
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
              {/*
                And how much of their hand they start the round knowing. Shown
                for the same reason the extras are: it is half of how hard a
                player has made their own round, and the only half the table
                cannot read off the felt once the cards are down.
              */}
              {player.initialPeeks !== INITIAL_PEEKS && (
                <span className="chip chip--quiet" data-testid={`peeks-of-${player.name}`}>
                  studies {player.initialPeeks}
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
      <section className="setting" aria-label="Your team">
        <SettingName
          label="Team"
          say={
            teamed
              ? "Scores are combined at the end of each round"
              : "Match a player's letter to combine scores"
          }
          testId="team-hint"
        />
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
      </section>

      {/*
        Your own hand: how big it is, and how much of it you start the round
        knowing. Two steppers on one line because they are one decision - the
        second is bounded by the first, and nudging either moves the same
        hand. Steppers rather than rows of stops: these are counts you push
        until the hand feels right, and the two buttons say which way without
        needing to read a number off a track first.
      */}
      <section className="setting setting--hand" aria-label="Your hand">
        <SettingName label="Extras" say="Adds more cards to your starting hand" testId="extra-hint" />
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
        {/*
          The half of the hand you start the round knowing, and the half that
          can run the generous way: two is the game as it is played, none is a
          round played from a memory you never had, and all of it is the whole
          hand in front of you before the first turn.
        */}
        {/*
          Name and stepper in one box, so that when the row runs out of width
          the two of them go over the fold together rather than leaving the
          word "Study" stranded on the line above its own control.
        */}
        <span className="setting__pair">
          <SettingName label="Study" say={studySay} testId="peeks-hint" inline />
          <div className="decks__choices" role="group">
            <button
              type="button"
              className="decks__choice decks__choice--step"
              disabled={myPeeks <= 0}
              onClick={() => onPeeks(myPeeks - 1)}
              aria-label="study one fewer card"
              data-testid="peeks-fewer"
            >
              &minus;
            </button>
            <span className="setting__count" data-testid="peeks-count">
              {myPeeks} of {myHand}
            </span>
            <button
              type="button"
              className="decks__choice decks__choice--step"
              disabled={myPeeks >= myHand}
              onClick={() => onPeeks(myPeeks + 1)}
              aria-label="study one more card"
              data-testid="peeks-more"
            >
              +
            </button>
          </div>
        </span>
        {/*
          The one line that does not go behind a name. Everything else here
          describes a setting, and a description is read once; this is the
          reason the round will not start, and a reason you have to point at
          to find is a dead end.
        */}
        {!dealFitsNow && (
          <p className="setting__warn" data-testid="deal-warning">
            Not enough cards — add a deck or reduce hand sizes
          </p>
        )}
      </section>

      {/*
        The table as it has been set, for the players who did not set it. The
        host's controls are not here at all, because a control a player cannot
        move is the screen asking a question and then refusing the answer - so
        what is left on a player's screen is exactly the things they get to
        press, and everything else is read. The back is the one host setting
        with no line of its own: it is printed on every card they are about to
        hold, which says it better than a word would.
      */}
      {!amHost && (
        <section className="setting setting--rules" aria-label="Game rules">
          <span className="setting__label setting__label--over">Game rules</span>
          <ul className="rules" data-testid="game-rules">
            {gameRules.map((rule) => (
              <li key={rule.what} className="rules__rule">
                <span className="rules__what">{rule.what}</span>
                <span className="rules__is" data-testid={rule.testId}>
                  {rule.is}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/*
        The host's end of the lobby: the rules of the table, which one player
        sets for everybody. Every control below moves something the whole
        table plays by, which is why this is the host's screen and not
        everyone's with the buttons dimmed.
      */}
      {amHost && (
        <>
          <section className="setting" aria-label="Decks in play">
            {/*
              The one setting whose sentence stays on the screen. It is not a
              description that is read once and done with - it is a count that
              moves when the control does, and a number you are choosing
              against.
            */}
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
            Whether a power you trigger is a power you have to use. No sentence
            behind the name: "Must use" and "Optional" are the sentence, and the
            rule book has the long version.
          */}
          <section className="setting" aria-label="Powers">
            <span className="setting__label">Powers</span>
            <div className="decks__choices" role="group">
              <button
                type="button"
                className={`decks__choice decks__choice--wide${view.optionalPowers ? "" : " decks__choice--on"}`}
                aria-pressed={!view.optionalPowers}
                onClick={() => onPowers(false)}
                data-testid="powers-required"
              >
                Must use
              </button>
              <button
                type="button"
                className={`decks__choice decks__choice--wide${view.optionalPowers ? " decks__choice--on" : ""}`}
                aria-pressed={view.optionalPowers}
                onClick={() => onPowers(true)}
                data-testid="powers-optional"
              >
                Optional
              </button>
            </div>
          </section>

          {/*
            Whether a card a slap puts on the pile is itself a live target. Off
            is the plainer game: one slap settles one card, and the next one has
            to wait for a card played off somebody's turn.
          */}
          <section className="setting" aria-label="Slapping">
            <SettingName
              label="Slapping"
              say={
                view.chainSlaps
                  ? "Slapped cards can be slapped again"
                  : "Slapped cards cannot be slapped again"
              }
              testId="slaps-hint"
            />
            <div className="decks__choices" role="group">
              <button
                type="button"
                className={`decks__choice decks__choice--wide${view.chainSlaps ? "" : " decks__choice--on"}`}
                aria-pressed={!view.chainSlaps}
                onClick={() => onChainSlaps(false)}
                data-testid="slaps-sealed"
              >
                One at a time
              </button>
              <button
                type="button"
                className={`decks__choice decks__choice--wide${view.chainSlaps ? " decks__choice--on" : ""}`}
                aria-pressed={view.chainSlaps}
                onClick={() => onChainSlaps(true)}
                data-testid="slaps-chain"
              >
                Chained
              </button>
            </div>
          </section>

          {/*
            The table with its character on: portraits on the jacks, the jokers
            and the red kings, and a shower of sixes and sevens for whoever ends
            the round holding both. Off is the plain deck, set in type end to
            end - and the round is still won with confetti, because that one is
            not decoration, it is the result.

            Under Slapping rather than under the card backs, because it belongs
            with the rules of the table: it is a word the host says once for
            everybody, and it changes what is printed on the cards they all
            play with.
          */}
          <section className="setting" aria-label="Fun mode">
            <span className="setting__label">Fun</span>
            <div className="decks__choices" role="group">
              <button
                type="button"
                className={`decks__choice decks__choice--wide${view.funMode ? " decks__choice--on" : ""}`}
                aria-pressed={view.funMode}
                onClick={() => onFunMode(true)}
                data-testid="fun-on"
              >
                On
              </button>
              <button
                type="button"
                className={`decks__choice decks__choice--wide${view.funMode ? "" : " decks__choice--on"}`}
                aria-pressed={!view.funMode}
                onClick={() => onFunMode(false)}
                data-testid="fun-off"
              >
                Off
              </button>
            </div>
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
                    onClick={() => onBack(back.id)}
                    data-testid={`back-${back.id}`}
                  />
                );
              })}
            </div>
          </section>
        </>
      )}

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
                ? "Start round"
                : "Not enough cards"}
          </button>
        ) : (
          <p className="lobby__waiting" data-testid="waiting-for-host">
            Waiting for host&hellip;
          </p>
        )}
        <button type="button" className="button button--ghost" onClick={onLeave} data-testid="leave-button">
          Leave
        </button>
      </div>
    </main>
  );
}

/**
 * A setting's name, with what the setting does kept behind it.
 *
 * Every one of these settings used to print its sentence under its control,
 * which is five lines of explanation on a screen whose real content is a list
 * of names - and a sentence you have read once you do not need again. So the
 * name holds it: point at "Extras" and it says what extras are, in the same
 * ink pill the crown wears to say "host".
 *
 * It is a button so a keyboard can reach it and a tap can open it, and it
 * does nothing at all when pressed - there is nothing here to press, only
 * something to point at. The sentence sits inside the button rather than
 * beside it, so a screen reader reads the name and what it means as one thing
 * instead of finding a label with a secret.
 */
export type SettingNameProps = {
  label: string;
  say: string;
  /** Goes on the pill, because the pill is where the sentence now lives. */
  testId: string;
  /**
   * A second name on a row that already has one. It gives up the fixed column
   * the first name holds, so the two controls sit side by side rather than
   * the second one starting a third of the way across the row.
   */
  inline?: boolean;
};

function SettingName({ label, say, testId, inline = false }: SettingNameProps): React.JSX.Element {
  return (
    <button type="button" className={`setting__name${inline ? " setting__name--inline" : ""}`}>
      {label}
      <span className="setting__say" data-testid={testId}>
        {say}
      </span>
    </button>
  );
}

/**
 * Your own name on your own row, which is a field as much as it is a label.
 *
 * The name is the one thing about yourself the lobby shows that you cannot
 * otherwise change: you typed it on the way in, and before this the only way
 * to fix a typo in it was to leave the table and come back. So the row you are
 * already looking at is where it is changed - click your name and it opens.
 *
 * Nothing is added to the screen to say so. A rename is a rare thing to want
 * and a button for it would sit on every lobby for ever to be pressed once;
 * the name underlines itself under the pointer, which is how the rest of this
 * interface says "this does something" too.
 *
 * Opening and closing is all this knows. Whether the name is free is the
 * server's to say - two players answering to one name is a seat that cannot
 * be reclaimed - and it says so the way it refuses anything else, in the
 * corner where every other notice appears.
 */
export type MyNameProps = {
  name: string;
  isHost: boolean;
  onRename: (name: string) => void;
};

function MyName({ name, isHost, onRename }: MyNameProps): React.JSX.Element {
  const [draft, setDraft] = useState<string | null>(null);
  /*
   * Set by Escape on its way out. Escape has to blur the field to close it,
   * and a blur is what commits - so without a flag the edit Escape just threw
   * away would be sent by the blur that threw it away. A ref rather than
   * state because the blur handler runs before any re-render and would read
   * the old value of a state flag.
   */
  const dropping = useRef(false);

  const commit = (): void => {
    const wanted = (draft ?? "").trim();
    const dropped = dropping.current;
    dropping.current = false;
    setDraft(null);
    if (dropped) return;
    // An empty field is a cancelled edit rather than an error to report: there
    // is nothing to send, and the name you already have is the obvious thing
    // to keep.
    if (wanted.length > 0 && wanted !== name) {
      rememberName(wanted);
      onRename(wanted);
    }
  };

  /*
   * The crown sits beside the name rather than inside it: the name is a
   * button here, and a button may not hold another one. `.crowned` is the box
   * the crown measures its place on the first letter from, so it wraps both.
   */
  if (draft === null) {
    return (
      <span className="crowned">
        <button
          type="button"
          className="lobby__rename"
          onClick={() => setDraft(name)}
          title="Change your name"
          aria-label={`Your name is ${name}. Change it`}
          data-testid="rename-open"
        >
          {name}
        </button>
        {isHost && <Crown name={name} />}
      </span>
    );
  }

  return (
    <input
      className="lobby__renameInput"
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      /*
       * Blur commits, so the edit is finished by doing anything else - which
       * is what clicking away from a field means everywhere. Enter is the
       * same thing said deliberately, and Escape is the one way back to the
       * name you started with.
       */
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") {
          dropping.current = true;
          event.currentTarget.blur();
        }
      }}
      maxLength={MAX_NAME_LENGTH}
      aria-label="Your name"
      autoFocus
      data-testid="rename-input"
    />
  );
}
