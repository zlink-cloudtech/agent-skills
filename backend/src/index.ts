import "dotenv/config";
import { createRegistry } from "./app.js";
import { loadConfig, maskToken } from "./config.js";

const config = loadConfig();
const { app, upstreamSync } = createRegistry();
upstreamSync.start();

const server = app.listen(config.port, () => {
  console.log(`Skills registry listening on port ${config.port}`);
  console.log("Configuration:");
  console.log(`  SKILLREG_PORT: ${config.port}`);
  console.log(`  SKILLREG_STORAGE_DIR: ${config.storageDir}`);
  console.log(`  SKILLREG_PUBLIC_READ: ${config.publicRead}`);
  console.log(`  SKILLREG_TOKEN: ${maskToken(config.registryToken)}`);
  const upstreams = upstreamSync.configured();
  if (upstreams.length) {
    console.log(`  UPSTREAMS: ${upstreams.map((u) => `${u.id} (${u.type})`).join(", ")}`);
    console.log(
      `  SKILLREG_UPSTREAM_SYNC_INTERVAL_SECONDS: ${config.upstreamSyncIntervalMs / 1000}`,
    );
  } else {
    console.log("  UPSTREAMS: none configured");
  }
});

process.on("SIGTERM", () => {
  server.close();
  void upstreamSync.stop().then(() => process.exit(0));
});
