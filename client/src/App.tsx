import { useEffect, useRef, useState } from "react";
import { celebrationFor, type GameView, type PlayerId } from "@cambio/shared";
import { backImageUrl } from "./backs.js";
import { FunContext } from "./fun.js";
import { GameOver } from "./screens/GameOver.js";
import { Home } from "./screens/Home.js";
import { Lobby } from "./screens/Lobby.js";
import { Table } from "./screens/Table.js";
import { Confetti, type Burst } from "./components/Confetti.js";
import { Lights } from "./components/Lights.js";
import { RulesHelp } from "./components/RulesHelp.js";
import { Toasts } from "./components/Toasts.js";
import { useGame, type GameStore } from "./state/useGame.js";
import { APP_VERSION } from "./version.js";

export function App(): React.JSX.Element {
  const game = useGame();
  return <Game game={game} />;
}

/**
 * The whole interface, over a store handed to it rather than one it opens for
 * itself. The seam exists for the dev harness, which drives the seat it is
 * rendering - every other caller is `App` above.
 */
export function Game({ game }: { game: GameStore }): React.JSX.Element {
  const { view, me, status } = game;
  /**
   * The rule book lives up here rather than inside its own component because
   * the table listens for the same keys that slap, and must stand down while
   * somebody is reading.
   */
  const [helpOpen, setHelpOpen] = useState(false);
  const burst = useCelebration(view, me);

  // The back is one table-wide setting, so it rides down as a custom property
  // rather than threading a prop through every card on screen.
  const backStyle = { "--card-back": `url("${backImageUrl(view?.back)}")` } as React.CSSProperties;

  return (
    <FunContext.Provider value={view?.funMode ?? true}>
      <div className="app" style={backStyle}>
        {status !== "open" && (
          <div className="banner" data-testid="connection-banner">
            {status === "connecting"
              ? "Connecting to an available server — please wait :D"
              : "Connection lost — retrying…"}
          </div>
        )}

        {game.kicked !== null && (
          <div className="banner banner--bad" data-testid="kicked-banner">
            {game.kicked}
            <button type="button" className="button button--small" onClick={game.dismissKick}>
              Dismiss
            </button>
          </div>
        )}

        {view === null || me === null ? (
          <Home onCreate={game.createRoom} onJoin={game.joinRoom} disabled={status !== "open"} />
        ) : view.phase === "lobby" ? (
          <Lobby
            view={view}
            me={me}
            onKick={game.kick}
            onDecks={game.setDecks}
            onBack={game.setBack}
            onPowers={game.setPowers}
            onChainSlaps={game.setChainSlaps}
            onFunMode={game.setFunMode}
            onTeam={game.setTeam}
            onExtraCards={game.setExtraCards}
            onPeeks={game.setPeeks}
            onRename={game.setName}
            onReset={game.resetSettings}
            onStart={game.start}
            onLeave={game.leave}
            onNotify={game.notify}
          />
        ) : view.phase === "finished" ? (
          <GameOver view={view} me={me} onRestart={game.restart} onLeave={game.leave} />
        ) : (
          <Table
            view={view}
            me={me}
            slapArmed={game.slapArmed}
            lateSlap={game.lateSlap}
            slapPending={game.slapPending}
            slapPulse={game.slapPulse}
            keysHeld={helpOpen}
            dealing={game.dealing}
            pick={game.pick}
            log={game.log}
            flights={game.flights}
            landed={game.landed}
            held={game.held}
            act={game.act}
            slap={game.slap}
            claimSlap={game.claimSlap}
            setPick={game.setPick}
            endGame={game.endGame}
            revealFor={game.revealFor}
            flashFor={game.flashFor}
            pileFlash={game.pileFlash}
            onLeave={game.leave}
          />
        )}

        <Toasts toasts={game.toasts} />

        <Confetti burst={burst} />

        {/*
          The build, beside the rule book's pip. Every screen carries it, lobby
          included, because the screen somebody is on when something looks wrong
          is the screen they will say it from.
        */}
        <span className="version" data-testid="app-version">
          v{APP_VERSION}
        </span>

        {/*
          The lights, between the two. Outside every screen, like the rule book,
          because which light the table is under is about the room the player is
          sitting in and not about the game.
        */}
        <Lights />

        {/* The rule book sits in the corner of every screen, lobby included. */}
        <RulesHelp
          open={helpOpen}
          onOpenChange={setHelpOpen}
          optionalPowers={view?.optionalPowers ?? false}
          chainSlaps={view?.chainSlaps ?? false}
        />
      </div>
    </FunContext.Provider>
  );
}

/**
 * The burst owed to this screen, once per round.
 *
 * Held in a ref rather than worked out from the phase, because the result
 * outlives the moment it arrives: the cards go over, the table sits in the
 * showdown for as long as it likes, and the scoreboard comes after that.
 * Firing on every view that carries a winner would shower the player again
 * on every slap, reconnection and repaint between those three screens.
 *
 * The ref clears itself when the table has no result, which is the lobby and
 * the next deal - so a table that plays five rounds celebrates five times.
 */
function useCelebration(view: GameView | null, me: PlayerId | null): Burst | null {
  const [burst, setBurst] = useState<Burst | null>(null);
  const fired = useRef(false);

  useEffect(() => {
    const settled = view !== null && (view.winnerId !== null || view.winningTeam !== null);
    if (!settled || me === null) {
      fired.current = false;
      return;
    }
    if (fired.current) return;
    fired.current = true;

    const kind = celebrationFor(view, me);
    if (kind !== null) setBurst({ id: Date.now(), kind });
  }, [view, me]);

  return burst;
}
