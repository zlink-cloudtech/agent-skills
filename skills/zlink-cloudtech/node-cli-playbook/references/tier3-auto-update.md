# Auto-Update System — Plugin Framework + Built-in Protocols

## Contents

- Architecture
- Plugin Contract
- Registry API
- Self-Registration Pattern
- Built-in: GitHub Release
- Built-in: NPM Registry
- Protocol Comparison
- Notifier: Failure Tolerance + Cooldown
- Config Commands

## Architecture

```
CLI Startup → checkForUpdates()
                  │ reads config.updateProtocol
                  ▼
              Plugin Registry (Map<string, Plugin>)
                  │
           ┌──────┼──────┐
           ▼      ▼      ▼
     github-release  npm-registry  (custom)
```

## Plugin Contract

```typescript
export interface UpdateCheckerContext {
  currentVersion: string;    // pure semver
  releaseToken?: string;     // Bearer token (private repos)
  timeoutMs: number;         // network timeout
}

export interface PluginFetchResult {
  version: string | null;
  failure?: { request?: string; reason: string };
}

export interface UpdateCheckerPlugin {
  readonly name: string;
  fetchLatestVersion(ctx: UpdateCheckerContext): Promise<PluginFetchResult>;
}
```

## Registry API

```typescript
const registry = new Map<string, UpdateCheckerPlugin>();

export function registerUpdateChecker(protocol: string, plugin: UpdateCheckerPlugin): void {
  registry.set(protocol.toLowerCase(), plugin);  // key auto-lowercased
}

export function getUpdateChecker(protocol: string): UpdateCheckerPlugin | undefined {
  return registry.get(protocol.toLowerCase());
}

export function listUpdateCheckerProtocols(): string[] {
  return [...registry.keys()].sort();
}
```

## Self-Registration Pattern

Each plugin self-registers at module load — zero config:

```typescript
// github-release-checker.ts (bottom)
registerUpdateChecker("github-release", githubReleasePlugin);

// npm-registry-checker.ts (bottom)
registerUpdateChecker("npm-registry", npmRegistryPlugin);
```

## Built-in: GitHub Release

```typescript
const githubReleasePlugin: UpdateCheckerPlugin = {
  name: "github-release",
  async fetchLatestVersion(ctx) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ctx.timeoutMs);
    try {
      const headers: Record<string, string> = { Accept: "application/vnd.github.v3+json" };
      if (ctx.releaseToken) headers.Authorization = `Bearer ${ctx.releaseToken}`;
      const res = await fetch(GITHUB_RELEASES_API, { headers, signal: controller.signal });
      if (!res.ok) return { version: null, failure: { reason: `HTTP ${res.status}` } };
      const data = (await res.json()) as { tag_name?: string };
      return { version: data.tag_name?.replace(/^v/, "") ?? null };
    } catch (err) {
      return { version: null, failure: { reason: String(err) } };
    } finally {
      clearTimeout(timer);
    }
  },
};
```

## Built-in: NPM Registry

```typescript
const npmRegistryPlugin: UpdateCheckerPlugin = {
  name: "npm-registry",
  async fetchLatestVersion(ctx) {
    const base = process.env.MYTOOL_NPM_REGISTRY || "https://registry.npmjs.org";
    const url = `${base}/${encodeURIComponent(NPM_PACKAGE)}`;
    // Same fetch + AbortController pattern ...
    const data = await res.json();
    return { version: data["dist-tags"]?.latest ?? null };
  },
};
```

## Protocol Comparison

| | GitHub Release | NPM Registry |
|-|---------------|--------------|
| Source | GitHub Releases API | npm registry HTTP API |
| Version field | `tag_name` (strip `v` prefix) | `dist-tags.latest` |
| Auth | Bearer token (private repos) | Usually none |
| Custom source | — | `MYTOOL_NPM_REGISTRY` env var |

## Notifier: Failure Tolerance + Cooldown

```typescript
export async function checkForUpdates(): Promise<void> {
  if (!config.checkUpdates) return;
  const result = await fetchLatestVersion(config.releaseToken, config.updateProtocol);
  if (result.version && semver.gt(result.version, currentVersion)) {
    console.log(`⚡ Update available! ${currentVersion} → ${result.version}`);
    resetFailureCache();
  } else if (!result.version) {
    incrementFailureCount(result.failure);
    // 3+ consecutive failures && >24h since last warning → show warning
    if (failureCount >= 3 && cooldownExpired()) {
      console.warn(`⚠  Update check failed (${failureCount} consecutive).`);
    }
  }
}
```

## Config Commands

| Command | Description |
|---------|-------------|
| `mytool config set-update-check <true\|false>` | Enable/disable auto-update checking |
| `mytool config set-update-protocol <protocol>` | Set which protocol plugin to use |
