/**
 * Runtime configuration loaded from environment variables.
 * Env vars always take precedence over defaults.
 *
 * FR-017: REGISTRY_TOKEN
 * FR-018: REGISTRY_PUBLIC_READ
 */
import path from 'node:path';

export interface ServerConfig {
  port: number;
  registryToken: string;
  publicRead: boolean;
  storageDir: string;
}

export function loadConfig(): ServerConfig {
  const port = parseInt(process.env.PORT ?? '3000', 10);
  const registryToken = process.env.REGISTRY_TOKEN ?? '';
  const publicRead = (process.env.REGISTRY_PUBLIC_READ ?? 'true') !== 'false';
  // Always resolve to absolute path so it is immune to process.chdir() in tests
  const storageDir = path.resolve(process.env.STORAGE_DIR ?? './storage/skills');

  return { port, registryToken, publicRead, storageDir };
}

/**
 * Mask sensitive token: shows first 3 chars, rest as asterisks
 */
export function maskToken(token: string): string {
  if (!token) return '(not set)';
  if (token.length <= 3) return token;
  return token.slice(0, 3) + '*'.repeat(token.length - 3);
}
