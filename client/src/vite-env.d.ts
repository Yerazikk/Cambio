/// <reference types="vite/client" />

/**
 * The one environment value the client reads.
 *
 * Optional on purpose: unset means the socket is same-origin, which is true in
 * dev and on the Render origin. See net/socket.ts, and the guard in
 * vite.config.ts that stops a Vercel build shipping without it.
 */
interface ImportMetaEnv {
  readonly VITE_WS_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
