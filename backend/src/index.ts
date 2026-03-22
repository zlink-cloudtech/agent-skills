import 'dotenv/config';
import { createApp } from './app.js';
import { loadConfig, maskToken } from './config.js';

const config = loadConfig();
const app = createApp();

const server = app.listen(config.port, () => {
  console.log(`Skills registry listening on port ${config.port}`);
  console.log('Configuration:');
  console.log(`  PORT: ${config.port}`);
  console.log(`  STORAGE_DIR: ${config.storageDir}`);
  console.log(`  REGISTRY_PUBLIC_READ: ${config.publicRead}`);
  console.log(`  REGISTRY_TOKEN: ${maskToken(config.registryToken)}`);
});

process.on('SIGTERM', () => {
  server.close(() => process.exit(0));
});
