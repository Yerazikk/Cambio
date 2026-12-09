import { startServer } from "./server.js";

const port = Number(process.env.PORT ?? 8080);

/**
 * Comma-separated, and unset means accept any origin - which is still right
 * for the Render origin serving its own copy of the client, and for local
 * runs. Set it on the service that only answers sockets, to the origins the
 * static client is served from:
 *
 *   ALLOWED_ORIGINS=https://www.onlinecambio.com,https://onlinecambio.com
 */
const allowedOrigins =
  process.env.ALLOWED_ORIGINS === undefined
    ? null
    : process.env.ALLOWED_ORIGINS.split(",")
        .map((origin) => origin.trim())
        .filter((origin) => origin !== "");

const running = await startServer({ port, allowedOrigins });
console.log(`cambio listening on :${running.port}`);

function shutdown(): void {
  void running.close();
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
