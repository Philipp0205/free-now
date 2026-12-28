import { createApi } from "./api.ts";
import { loadConfig } from "./config.ts";
import { runOnce, syncGroupsOnce } from "./loop.ts";
import { startWhatsApp } from "./whatsapp.ts";

const log = (msg: string): void => console.log(`${new Date().toISOString()} ${msg}`);

/** Starts the bridge: link WhatsApp, sync groups, then poll for jobs until stopped. */
async function main(): Promise<void> {
  const cfg = loadConfig();
  const api = createApi(cfg.url, cfg.token);
  const wa = await startWhatsApp({ authDir: cfg.authDir, pairPhone: cfg.pairPhone, logLevel: cfg.logLevel, qrFile: cfg.qrFile, log });
  let stopping = false;
  const stop = (): void => {
    if (stopping) return;
    stopping = true;
    log("stopping");
    wa.close();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  await wa.ready;
  const guard = (name: string, fn: () => Promise<unknown>) => async (): Promise<void> => {
    try {
      await fn();
    } catch (err) {
      log(`${name} failed: ${err instanceof Error ? err.message : err}`);
    }
  };
  const syncGroups = guard("groups sync", async () => log(`synced ${await syncGroupsOnce({ listGroups: () => wa.listGroups(), syncGroups: (g) => api.syncGroups(g) })} groups`));
  const poll = guard("poll", () => runOnce({ claim: () => api.claim(), ack: (b) => api.ack(b), send: (g, t) => wa.send(g, t), log }));
  await syncGroups();
  setInterval(syncGroups, cfg.groupsMs);
  let polling = false;
  setInterval(async () => {
    if (polling) return;
    polling = true;
    await poll();
    polling = false;
  }, cfg.pollMs);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
