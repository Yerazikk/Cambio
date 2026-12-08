import { useLights } from "../lights.js";

/**
 * The lights, in the top-right corner.
 *
 * Cambio is played in the evening more often than not, and a pale screen in a
 * dark room is the one piece of this interface that can actually hurt - so the
 * table has a dark one, and this is the switch. It is the same pip as the rule
 * book, for the same reason: it is furniture, not part of the game, and it has
 * to be findable without ever being in the way. It sits in the opposite corner
 * from the rule book because that is where a screen's settings live everywhere
 * else, and because the bottom of the screen is where the game's own controls
 * are - this is pressed once when a player sits down, not during a hand.
 *
 * It says what it will do rather than what it is - "lights down" while the
 * table is pale, "lights up" while it is dark - because a sun on a pale page
 * can honestly be read either way, and the only thing a player wants to know
 * before pressing is what they are going to get. The mark goes with it: the
 * moon when there is a dark table to switch to, the sun when there is a pale
 * one.
 *
 * No state of its own. `useLights` holds the answer, writes it down, and keeps
 * the attribute on `<html>` true; everything this draws comes back out of it.
 */
export function Lights(): React.JSX.Element {
  const { light, flip } = useLights();
  const down = light === "light";
  const say = down ? "lights down" : "lights up";

  return (
    <button
      type="button"
      className="pip lights"
      onClick={flip}
      aria-label={down ? "Turn the lights down" : "Turn the lights up"}
      title={say}
      data-light={light}
      data-testid="lights-button"
    >
      {down ? (
        /* A crescent: the dark table, waiting to be switched to. */
        <svg className="lights__art" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M20.6 15.2A8.4 8.4 0 0 1 9.3 3.9 8.9 8.9 0 1 0 20.6 15.2Z" />
        </svg>
      ) : (
        /* A sun, drawn the way the kit draws a mark: a body and eight hairs. */
        <svg className="lights__art" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <circle cx="12" cy="12" r="4.4" />
          <path
            className="lights__rays"
            d="M12 1.9v2.5M12 19.6v2.5M1.9 12h2.5M19.6 12h2.5M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M19.1 4.9l-1.8 1.8M6.7 17.3l-1.8 1.8"
          />
        </svg>
      )}
      <span className="pip__say">{say}</span>
    </button>
  );
}
