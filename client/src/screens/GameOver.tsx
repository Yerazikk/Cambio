import { sidesOf, type GameView, type PlayerId, type PlayerView } from "@cambio/shared";

export type GameOverProps = {
  view: GameView;
  me: PlayerId;
  onRestart: () => void;
  onLeave: () => void;
};

/**
 * The scoreboard.
 *
 * It is a list of sides rather than a list of players, because a side is what
 * the round is actually won by. At a table where nobody picked a partner every
 * side is one player and this is the plain scoreboard it always was; where two
 * players share a letter their row carries the total and the hands that made
 * it up sit under it.
 */
export function GameOver({ view, me, onRestart, onLeave }: GameOverProps): React.JSX.Element {
  const sides = sidesOf(view.players).map((side) => ({
    team: side.team,
    members: side.members,
    score: side.members.reduce((sum, player) => sum + (player.score ?? 0), 0),
  }));
  const teamed = sides.some((side) => side.team !== null);

  const caller = view.players.find((p) => p.calledCambio);
  const myTeam = view.players.find((p) => p.id === me)?.team ?? null;
  const won = (side: (typeof sides)[number]): boolean =>
    side.team !== null ? side.team === view.winningTeam : side.members.some((m) => m.id === view.winnerId);

  // Lowest total first, and the winner ahead of anyone it tied with: ties are
  // settled by the Cambio call or by seat order, neither of which a column of
  // equal numbers shows.
  const ranked = [...sides].sort(
    (a, b) => a.score - b.score || Number(won(b)) - Number(won(a)),
  );

  const title =
    view.winningTeam !== null
      ? myTeam === view.winningTeam
        ? "Your team wins"
        : `Team ${view.winningTeam} wins`
      : view.winnerId === me
        ? "You win"
        : `${view.players.find((p) => p.id === view.winnerId)?.name ?? "Nobody"} wins`;

  return (
    <section className="over" data-testid="game-over">
      <h2 className="over__title">{title}</h2>
      <p className="over__sub">
        {caller === undefined
          ? "The deck ran out, so the round ended where it stood."
          : `${caller.id === me ? "You" : caller.name} called Cambio. ${
              teamed
                ? "Lowest total wins, and the caller's side takes ties."
                : "Lowest hand wins, and the caller takes ties."
            }`}
      </p>

      <ol className="over__scores">
        {ranked.map((side, index) => {
          const solo = side.members[0];
          return (
            <li key={side.team ?? solo?.id} className={won(side) ? "over__row over__row--win" : "over__row"}>
              <span className="over__rank">{index + 1}</span>
              {/*
                A side of one is printed as the player, not as a team of them
                with itself nested underneath - which is the whole scoreboard
                at a table playing the ordinary game.
              */}
              {side.members.length === 1 && solo !== undefined ? (
                <Hand player={solo} />
              ) : (
                <span className="over__name">
                  Team {side.team}
                  <span className="over__members">
                    {side.members.map((player) => (
                      <span key={player.id} className="over__member">
                        <Hand player={player} />
                        <span className="over__memberScore" data-testid={`final-${player.name}`}>
                          {player.score}
                        </span>
                      </span>
                    ))}
                  </span>
                </span>
              )}
              <span
                className="over__score"
                data-testid={side.team !== null ? `final-team-${side.team}` : `final-${solo?.name}`}
              >
                {side.score}
              </span>
            </li>
          );
        })}
      </ol>

      <div className="over__actions">
        {/*
          Anyone may do this, and it goes back to the lobby rather than
          straight into another deal. Between rounds is when a table changes
          its mind - another pack, a different back, somebody joining - and
          it is also where a player who dropped last round is picked back up.
        */}
        <button type="button" className="button button--primary" onClick={onRestart} data-testid="play-again">
          Play again
        </button>
        <button type="button" className="button button--ghost" onClick={onLeave} data-testid="over-leave">
          Leave the table
        </button>
      </div>
    </section>
  );
}

/**
 * One player on the scoreboard: their name, what the round charged them, and
 * the hand it was charged on.
 *
 * The penalty is printed rather than only folded into the number. A caller who
 * went out on a single ten and finished on twenty was reading a sum with half
 * of it missing, and the missing half is the price of the call.
 */
function Hand({ player }: { player: PlayerView }): React.JSX.Element {
  return (
    <span className="over__name">
      {player.name}
      {player.calledCambio && <span className="chip chip--red">Cambié</span>}
      {player.penalty > 0 && (
        <span className="chip chip--quiet" data-testid={`penalty-${player.name}`}>
          +{player.penalty} for calling
        </span>
      )}
      <span className="over__cards">
        {player.slots
          .map((slot) => (slot.kind === "up" ? labelOf(slot.card.rank) : slot.kind === "gap" ? "-" : "?"))
          .join("  ")}
      </span>
    </span>
  );
}

function labelOf(rank: number | "joker"): string {
  if (rank === "joker") return "JK";
  const names: Record<number, string> = { 1: "A", 11: "J", 12: "Q", 13: "K" };
  return names[rank] ?? String(rank);
}
