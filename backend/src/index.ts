import "dotenv/config";
import { createRegistry } from "./app.js";
import { loadConfig, maskToken } from "./config.js";

const config = loadConfig();
const { app, upstreamSync } = createRegistry();
upstreamSync.start();

const server = app.listen(config.port, () => {
  console.log(`Skills registry listening on port ${config.port}`);
  console.log("Configuration:");
  console.log(`  PORT: ${config.port}`);
  console.log(`  STORAGE_DIR: ${config.storageDir}`);
  console.log(`  REGISTRY_PUBLIC_READ: ${config.publicRead}`);
  console.log(`  REGISTRY_TOKEN: ${maskToken(config.registryToken)}`);
  const upstreams = upstreamSync.configured();
  if (upstreams.length) {
    console.log(`  UPSTREAMS: ${upstreams.map((u) => `${u.id} (${u.type})`).join(", ")}`);
    console.log(`  UPSTREAM_SYNC_INTERVAL_SECONDS: ${config.upstreamSyncIntervalMs / 1000}`);
  } else {
    console.log("  UPSTREAMS: none configured");
  }
});

process.on("SIGTERM", () => {
  server.close();
  void upstreamSync.stop().then(() => process.exit(0));
});
