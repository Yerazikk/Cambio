import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const SERVER_PORT = process.env.SERVER_PORT ?? "8080";

const entry = (file: string): string => fileURLToPath(new URL(file, import.meta.url));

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
      if (req.url === "/how-to-play" || req.url === "/how-to-play/") req.url = "/how-to-play.html";
      next();
    });
  },
};

type CleanUrlMiddleware = (req: { url?: string }, res: unknown, next: () => void) => void;

export default defineConfig({
  plugins: [react(), cleanUrls],
  /**
   * Two entries, and they are different kinds of thing.
   *
   * `index.html` is the game: a shell React fills in. `how-to-play.html` is the
   * rule book, and it is deliberately plain HTML with no bundle behind it, so a
   * crawler and a player on a slow connection are both served the whole text
   * rather than a loading state. Vite still processes it for the stylesheet.
   *
   * dev.html and seat.html are left out on purpose - the table-in-one-tab
   * harness exists only in a dev build.
   */
  build: {
    rollupOptions: {
      input: {
        index: entry("index.html"),
        "how-to-play": entry("how-to-play.html"),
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
