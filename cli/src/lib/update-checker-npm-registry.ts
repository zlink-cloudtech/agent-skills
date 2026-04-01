/**
 * Update-checker plugin: npm-registry
 *
 * Fetches the latest published version of skillkit from any npm-compatible registry
 * (npm, Verdaccio, Gitea Package Registry, etc.).
 *
 * Configuration:
 *   SKILLKIT_NPM_REGISTRY   Registry base URL (default: https://registry.npmjs.org)
 *
 * The package name queried is always "@zlink-cloudtech/skillkit".
 * The `Authorization: Bearer <token>` header is sent when `releaseToken` is set,
 * which enables access to private registries (e.g. Verdaccio with auth enabled).
 */

import {
  registerUpdateChecker,
  type UpdateCheckerPlugin,
  type UpdateCheckerContext,
  type PluginFetchResult,
} from "./update-checker-plugin.js";

/** Package name published to the npm registry. */
const NPM_PACKAGE = "@zlink-cloudtech/skillkit";

/** Default public npm registry. Override with SKILLKIT_NPM_REGISTRY env var. */
const DEFAULT_REGISTRY = "https://registry.npmjs.org";

/** Abbreviated npm registry response shape. */
interface NpmPackageMeta {
  "dist-tags"?: {
    latest?: string;
  };
}

const npmRegistryPlugin: UpdateCheckerPlugin = {
  name: "npm-registry",

  async fetchLatestVersion(ctx: UpdateCheckerContext): Promise<PluginFetchResult> {
    const registryBase = (process.env.SKILLKIT_NPM_REGISTRY ?? DEFAULT_REGISTRY).replace(
      /\/+$/,
      "",
    );
    const url = `${registryBase}/${encodeURIComponent(NPM_PACKAGE)}`;
    const requestDesc = `GET ${url}`;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), ctx.timeoutMs);
      try {
        const headers: Record<string, string> = {
          Accept: "application/json",
          "User-Agent": "skillkit-cli",
        };
        if (ctx.releaseToken) {
          headers.Authorization = `Bearer ${ctx.releaseToken}`;
        }
        const res = await fetch(url, { headers, signal: controller.signal });
        if (!res.ok) {
          return {
            version: null,
            failure: { request: requestDesc, reason: `HTTP ${res.status} ${res.statusText}` },
          };
        }
        const data = (await res.json()) as NpmPackageMeta;
        return { version: data["dist-tags"]?.latest ?? null };
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      return { version: null, failure: { request: requestDesc, reason } };
    }
  },
};

// Self-register.
registerUpdateChecker("npm-registry", npmRegistryPlugin);
