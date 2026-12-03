import { useCallback, useEffect, useState } from "react";

/**
 * Which light the table is under.
 *
 * The theme has three words in `index.html` - the colourway, the ground, and
 * this one - and of the three it is the only one a player gets an opinion
 * about, because it is the only one that is about the room they are sitting in
 * rather than about the game. So it is the only one with a switch on it.
 *
 * There are three answers and two lights. `auto` is the answer nobody has
 * given: the page follows the device, and goes on following it, so a phone
 * that turns itself dark at sunset turns the table with it mid-round. The
 * other two are the player's own answer, and once given it outranks both the
 * device and the word in `index.html` - it is their screen.
 *
 * The attribute on `<html>` is only ever `light` or `dark`. `auto` is settled
 * before the page paints, by the short script at the top of `index.html`, so
 * no stylesheet ever has to know the word exists and nothing flashes the wrong
 * colour on the way in. Everything below keeps that attribute true; theme.css
 * does the rest.
 */
export type Mode = "auto" | "light" | "dark";

/** What `auto` settles into, and the only two values the attribute takes. */
export type Light = "light" | "dark";

/**
 * In `localStorage` rather than `sessionStorage`, like the name on the Home
 * screen and unlike the seat token: two tabs are two players, but the light in
 * the room is the same light in both of them, and the same again tomorrow.
 */
const MODE_KEY = "cambio.mode";

const DARK = "(prefers-color-scheme: dark)";

function remembered(): Mode {
  try {
    const stored = localStorage.getItem(MODE_KEY);
    return stored === "light" || stored === "dark" ? stored : "auto";
  } catch {
    // A private window still plays; it just starts from the device each time.
    return "auto";
  }
}

function remember(mode: Mode): void {
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {
    /* nothing to do */
  }
}

/** What the device is asking for, for as long as nobody has answered. */
function deviceLight(): Light {
  return window.matchMedia(DARK).matches ? "dark" : "light";
}

/**
 * Put the page under a light.
 *
 * Two things: the attribute every rule in theme.css hangs off, and the colour
 * the browser paints its own furniture with - the address bar on a phone, the
 * strip behind a rubber-band scroll. That second one is read back off the page
 * rather than written down here, because it is the ground's flat colour and
 * the ground is theme.css's business. Asking the body what colour it ended up
 * is the one way to name it that cannot drift.
 */
function paint(light: Light): void {
  document.documentElement.dataset.mode = light;

  const tag = document.querySelector('meta[name="theme-color"]');
  if (tag === null) return;
  const ground = getComputedStyle(document.body).backgroundColor;
  if (ground !== "") tag.setAttribute("content", ground);
}

export type Lights = {
  /** The answer on file: `auto` until the player gives one of their own. */
  mode: Mode;
  /** The light actually in force, which is what the pip draws. */
  light: Light;
  /** Turn them down, or back up. */
  flip: () => void;
};

export function useLights(): Lights {
  const [mode, setMode] = useState<Mode>(remembered);
  const [device, setDevice] = useState<Light>(deviceLight);

  /*
   * Follow the device for as long as `auto` stands. The listener is live even
   * once a player has answered, which costs nothing and means that clearing
   * their answer starts following again without a reload.
   */
  useEffect(() => {
    const query = window.matchMedia(DARK);
    const onChange = (event: MediaQueryListEvent): void => setDevice(event.matches ? "dark" : "light");
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  const light: Light = mode === "auto" ? device : mode;

  useEffect(() => {
    paint(light);
  }, [light]);

  /*
   * The press flips what is on the screen, rather than stepping through the
   * three answers: two of those three look identical from where the player is
   * sitting, so a cycle would spend every third press appearing to do nothing.
   * Flipping means a player who has never touched this is followed by their
   * device, and one who has touched it gets exactly what they pressed.
   */
  const flip = useCallback((): void => {
    setMode((current) => {
      const next: Light = (current === "auto" ? deviceLight() : current) === "dark" ? "light" : "dark";
      remember(next);
      return next;
    });
  }, []);

  return { mode, light, flip };
}
