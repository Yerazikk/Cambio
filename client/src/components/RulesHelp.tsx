import { useCallback, useEffect } from "react";

/**
 * The rule book, one keystroke away.
 *
 * Cambio is a memory game with a race bolted on, and both halves have rules
 * people forget mid-round - what a nine does, what a king is worth, what
 * happens when two people slap at once. A player who has to leave the table to
 * look that up has lost their turn, so it lives here: a mark in the corner of
 * the screen, `i` to open it, `Esc` to put it away.
 *
 * What it holds is the two lookups and nothing else that can be cut. The
 * tables at the top - what each card does, what each card costs - are the only
 * things anyone actually opens this for mid-round, so they come first and the
 * prose comes after, three or four lines of it. `docs/RULES.md` is where the
 * long version lives.
 *
 * Open or shut is the caller's state rather than this component's, because the
 * table has to know: the keys that slap are live on every screen, and reading
 * the rules must not be a way to play your hand by accident.
 */
export type RulesHelpProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * Whether this table lets a power be declined. It is the host's choice and
   * it changes what a turn is, so the rule book has to say which game is
   * actually being played rather than describing a default.
   */
  optionalPowers: boolean;
  /**
   * Whether a card a slap put on the pile may itself be slapped on. Also the
   * host's choice, and it decides whether a second player can pile onto the
   * card the first one just slapped down.
   */
  chainSlaps: boolean;
};

export function RulesHelp({ open, onOpenChange, optionalPowers, chainSlaps }: RulesHelpProps): React.JSX.Element {
  const close = useCallback(() => onOpenChange(false), [onOpenChange]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      // Never while someone is typing their name or a room code.
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      if (event.key === "i" || event.key === "I") {
        onOpenChange(!open);
        return;
      }
      if (event.key === "Escape") onOpenChange(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  return (
    <>
      {open && <div className="help__scrim" onClick={close} aria-hidden="true" />}

      <div className="help">
        {open && (
          <section className="help__panel" role="dialog" aria-label="How to play" data-testid="rules-panel">
            <header className="help__head">
              <h2 className="help__title">How to play</h2>
              <button type="button" className="button button--ghost button--small" onClick={close}>
                Close
              </button>
            </header>

            <div className="help__body">
              <Rules optionalPowers={optionalPowers} chainSlaps={chainSlaps} />
            </div>
          </section>
        )}

        <button
          type="button"
          className="pip help__button"
          onClick={() => onOpenChange(!open)}
          aria-expanded={open}
          aria-label="How to play"
          title="How to play (i)"
          data-testid="rules-button"
        >
          i
        </button>
      </div>
    </>
  );
}

function Rules({
  optionalPowers,
  chainSlaps,
}: {
  optionalPowers: boolean;
  chainSlaps: boolean;
}): React.JSX.Element {
  return (
    <>
      <h3 className="help__h">Powers</h3>
      <p className="help__lede" data-testid="powers-rule">
        Discard a card straight from the deck and it does this.{" "}
        {optionalPowers ? (
          "Optional, every time - you can wave it away."
        ) : (
          <strong>Not optional: you trigger it, you use it.</strong>
        )}
      </p>
      <dl className="help__pairs">
        <dt>7 8</dt>
        <dd>Look at one of your own cards</dd>
        <dt>9 10</dt>
        <dd>Look at someone else&rsquo;s card</dd>
        <dt>J Q</dt>
        <dd>Swap any two cards on the table</dd>
        <dt>K</dt>
        <dd>Look at any two cards, then choose whether to swap them</dd>
      </dl>

      <h3 className="help__h">Points</h3>
      <p className="help__lede">Lowest hand wins the round.</p>
      <dl className="help__pairs help__pairs--tight">
        <dt>A</dt>
        <dd>1</dd>
        <dt>2&ndash;10</dt>
        <dd>Face value</dd>
        <dt>
          J Q K<span className="help__suit help__suit--black">&spades;&clubs;</span>
        </dt>
        <dd>10</dd>
        <dt>
          K<span className="help__suit help__suit--red">&hearts;&diams;</span>
        </dt>
        <dd>&minus;1</dd>
        <dt>Joker</dt>
        <dd>0</dd>
      </dl>

      <h3 className="help__h">Your turn</h3>
      <ul className="help__list">
        <li>Draw from the deck, or take the face-up discard.</li>
        <li>
          The deck is dealt once and never shuffled back. <strong>Run it dry and the round ends</strong> &mdash; that,
          or a Cambio call, and nothing else.
        </li>
        <li>A drawn card goes into your hand, or onto the pile &mdash; where it fires its power.</li>
        <li>A taken card must go into your hand, and fires nothing.</li>
        <li>Every move you make puts more time back on the clock, so a turn with a power in it is not rushed.</li>
      </ul>

      <h3 className="help__h">Slapping</h3>
      <ul className="help__list">
        <li>
          Any time, anyone: hit <strong>SLAP</strong> if a card matches the rank of the discard top.
        </li>
        <li>
          <strong>The table stops until you turn a card over.</strong> Nobody plays, and the clock on the turn you
          interrupted is held where it was.
        </li>
        <li>
          Right, and your card goes face up for everyone and leaves a hole where it was. Right on somebody
          else&rsquo;s, and you owe them one of yours &mdash; it fills the hole you just made in their hand.
        </li>
        <li>
          <strong>There is no clock on picking.</strong> The table waits for you.
        </li>
        <li>
          <strong>Every slap turns its card face up for the whole table</strong> &mdash; right or wrong. A wrong one
          goes back in your hand, but everyone has read it now.
        </li>
        <li>Wrong, and you take a card as well.</li>
        <li>
          {chainSlaps
            ? "A card that was slapped down can be slapped on in turn, so a rank can run round the table."
            : "A card that was slapped down closes the pile: the next slap has to wait for a card played off a turn."}
        </li>
        <li>
          Empty your hand and you hold the best one at the table &mdash; but you are not out, and the round does not
          stop. Your turn still comes round: draw and discard, and play whatever power that fires. You can still
          slap, and a wrong one deals you a card back.
        </li>
        <li>
          Slapping someone else&rsquo;s card with <strong>nothing in your hand</strong> pays them off the top of the
          deck instead, face down. Not your own partner, though &mdash; with an empty hand that one is waved away.
        </li>
      </ul>

      <h3 className="help__h">Slapping at the same moment</h3>
      <ul className="help__list">
        <li>It is a queue, not a duel. Being second never costs you anything by itself.</li>
        <li>
          The first slap is played. <strong>If it was right, the queue stops</strong> and everyone behind it walks away
          clean.
        </li>
        <li>If it was wrong, that player takes a card and the next in the queue has to turn one over.</li>
      </ul>

      <h3 className="help__h">Calling Cambio</h3>
      <ul className="help__list">
        <li>Call it instead of drawing. It is your whole turn.</li>
        <li>Everyone else gets one more turn, and then the round ends.</li>
        <li>
          Lowest hand wins, and you win ties. <strong>Calling costs you nothing</strong> &mdash; your score is the
          hand you are holding, called or not.
        </li>
        <li>
          Call without the lowest hand and you forfeit the tiebreak, which is the whole of what the call is worth.
          Being wrong is its own answer: you ended the round on a hand that loses.
        </li>
      </ul>

      <h3 className="help__h">Starting peek</h3>
      <ul className="help__list">
        <li>
          Before the first turn you study <strong>two of your own cards</strong> by default, the ones nearest you.
          Everybody studies at the same time, and the round starts once the whole table is ready.
        </li>
        <li>
          Set your own number in the lobby under <em>Your settings &rarr; Starting peek</em>: none, both, or every
          card you hold. Fewer is harder, more is easier, and the table can see what you picked.
        </li>
      </ul>

      <h3 className="help__h">Starting cards</h3>
      <ul className="help__list">
        <li>
          Ask for more than four in the lobby under <em>Your settings &rarr; Starting cards</em> &mdash; up to four
          extra, and you ask for your own. Everyone can see who took how many.
        </li>
        <li>
          It is a handicap, not a perk: more points to shed and more places to remember. Study the usual two of them
          and eight cards opens as six unknowns where four opens as two.
        </li>
        <li>They come off the same deck everyone draws from, so extras shorten the round for the whole table.</li>
      </ul>

      <h3 className="help__h">Teams</h3>
      <ul className="help__list">
        <li>
          Join a letter in the lobby and whoever else is on it plays with you. Nothing about a round changes: your
          cards are yours, you slap for yourself, and you call Cambio for yourself.
        </li>
        <li>
          At the end your hands are <strong>added together</strong>, and the lowest total takes the round. Calling
          Cambio is still a bet on your own hand: miss it and your whole side forfeits the tiebreak, however good
          your partner&rsquo;s hand was.
        </li>
      </ul>

      <h3 className="help__h">Last call</h3>
      <ul className="help__list">
        <li>
          <strong>No round ends on the move that ended it.</strong> Whether it was the last turn after a Cambio call
          or a draw against an empty deck, the move is played out and then the table has a few seconds in which the
          only legal move is a slap.
        </li>
        <li>That is your last chance to get rid of a card &mdash; and the rank that just landed is still sitting there.</li>
        <li>
          Then every hand goes face up and stays up, on the table, until the host ends the game. Read them before
          you lose them.
        </li>
      </ul>

      <h3 className="help__h">Keys</h3>
      <dl className="help__pairs help__pairs--tight">
        <dt>
          <kbd>S</kbd>
        </dt>
        <dd>Slap, then click the card</dd>
        <dt>
          <kbd>1</kbd>&ndash;<kbd>4</kbd>
        </dt>
        <dd>Slap your own card in that slot outright</dd>
        <dt>
          <kbd>I</kbd>
        </dt>
        <dd>Open and close this</dd>
      </dl>
    </>
  );
}
