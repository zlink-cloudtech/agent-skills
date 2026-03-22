import type { AddressInfo } from 'node:net';
import { createApp } from '../../backend/src/app.js';

/**
 * Starts the registry server on a random port for integration tests.
 * Returns baseUrl and a cleanup function.
 */
export async function startMockServer(): Promise<{
  baseUrl: string;
  close: () => Promise<void>;
}> {
  return new Promise((resolve, reject) => {
    const app = createApp();
    const server = app.listen(0, () => {
      const address = server.address() as AddressInfo;
      resolve({
        baseUrl: `http://localhost:${address.port}`,
        close: () =>
          new Promise<void>((res, rej) =>
            server.close((err) => (err ? rej(err) : res())),
          ),
      });
    });
    server.on('error', reject);
  });
}

export { createApp };
export type { AddressInfo };
