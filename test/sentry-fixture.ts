import http from "node:http";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { openDb } from "../src/db.js";

const db = openDb(":memory:");
const config = loadConfig({ ...process.env, DB_PATH: ":memory:" });
const server = http.createServer(createApp({
  db,
  push: { async send() {} },
  config: { ...config, dbPath: ":memory:" },
  now: () => {
    throw new Error("sentry fixture route failure");
  },
}));

server.listen(0, "127.0.0.1", () => {
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("fixture server failed to bind");
  process.stdout.write(`PORT=${address.port}\n`);
});

process.on("SIGTERM", () => {
  server.close(() => {
    db.close();
    process.exit(0);
  });
});
