import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const SERVER_PORT = process.env.SERVER_PORT ?? "8080";

/**
 * The guard that stands in for the old same-origin guarantee.
 *
 * While one process served both the page and the socket, a build could not
 * point the client at the wrong host because it was never pointed anywhere.
 * Splitting the static client onto Vercel gives that up, so the failure it
 * used to prevent - a bundle shipped dialling a host that answers nothing -
 * has to be caught somewhere. Here: a Vercel build without VITE_WS_URL fails
 * rather than deploying a game that silently cannot connect.
 *
 * Everywhere else the variable stays unset and the client falls back to its
 * own origin, which is still the truth in dev and on the Render origin.
 */
const WS_URL = process.env.VITE_WS_URL;
const ON_VERCEL = process.env.VERCEL !== undefined;

if (ON_VERCEL && (WS_URL === undefined || WS_URL === "")) {
  throw new Error(
    "VITE_WS_URL is required for a Vercel build. Vercel serves the static client only, " +
      "so the bundle cannot find the socket on its own origin. Set it to the Render " +
      "service's socket URL, e.g. wss://socket.onlinecambio.com/ws.",
  );
}

if (WS_URL !== undefined && WS_URL !== "" && !/^wss?:\/\/.+/.test(WS_URL)) {
  throw new Error(`VITE_WS_URL must be a ws:// or wss:// URL, got: ${WS_URL}`);
}

const entry = (file: string): string => fileURLToPath(new URL(file, import.meta.url));

/**
 * The pages that are documents rather than the app: the rule book, and the two
 * legal ones. Each is its own HTML file, and each answers on a clean URL with
 * no `.html` on the end - so the list is written once here and used twice
 * below, as the build's entry points and as the dev server's routes.
 */
const DOC_PAGES = ["how-to-play", "privacy", "terms"] as const;

/**
 * In production the server routes /how-to-play to the built file. Vite's dev
 * server would only answer /how-to-play.html, so the clean URL would be a
 * 404 in development and work in production - exactly the asymmetry that gets
 * a link shipped broken. This teaches dev the same route.
 */
const cleanUrls = {
  name: "cambio-clean-urls",
  configureServer(server: { middlewares: { use: (fn: CleanUrlMiddleware) => void } }) {
    server.middlewares.use((req, _res, next) => {
      for (const page of DOC_PAGES) {
        if (req.url === `/${page}` || req.url === `/${page}/`) {
          req.url = `/${page}.html`;
          break;
        }
      }
      next();
    });
  },
};

type CleanUrlMiddleware = (req: { url?: string }, res: unknown, next: () => void) => void;

export default defineConfig({
  plugins: [react(), cleanUrls],
  /**
   * Several entries, and they are two different kinds of thing.
   *
   * `index.html` is the game: a shell React fills in. The pages in DOC_PAGES -
   * the rule book, the privacy policy and the terms - are documents, and are
   * deliberately plain HTML with no bundle behind them, so a crawler and a
   * reader on a slow connection are both served the whole text rather than a
   * loading state. Vite still processes them for their stylesheet.
   *
   * dev.html and seat.html are left out on purpose - the table-in-one-tab
   * harness exists only in a dev build.
   */
  build: {
    rollupOptions: {
      input: {
        index: entry("index.html"),
        ...Object.fromEntries(DOC_PAGES.map((page) => [page, entry(`${page}.html`)])),
      },
    },
  },
  server: {
    port: 5173,
    /**
     * In production the server serves this bundle itself, so the client always
     * opens its socket against its own origin. Proxying /ws in dev preserves
     * that single-origin assumption and keeps the client free of any
     * environment-specific URL.
     */
    proxy: {
      "/ws": { target: `ws://localhost:${SERVER_PORT}`, ws: true },
      "/health": { target: `http://localhost:${SERVER_PORT}` },
    },
  },
});
