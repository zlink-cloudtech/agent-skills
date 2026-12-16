---
name: skillkit-update-protocol-guide
description: Guide for developing custom update-checker plugins for the skillkit CLI. Use when users want to create a plugin that fetches the latest version from a custom upstream release source (e.g. GitLab, Gitea, npm registry, or a proprietary API). Covers the plugin interface, registration, built-in protocol reference, and end-to-end development workflow.
license: MIT
metadata:
  organization: zlink-cloudtech
  author: zlink-cloudtech
  version: 1.10.0
  homepage: https://github.com/zlink-cloudtech/agent-skills
  tags:
    - skillkit
    - plugin
    - update-checker
    - protocol
    - development
    - guide
---

# Update-Checker Plugin Guide

The skillkit CLI auto-update system uses a pluggable protocol architecture. Each protocol
is a small module that knows how to fetch the latest version string from a specific upstream
release source. The built-in protocol is `github-release`; custom protocols can be registered
to support GitLab, Gitea, npm, or any proprietary release API.

## Architecture Overview

```
┌────────────────────┐
│  checkForUpdates() │  (cli/src/lib/update-notifier.ts)
└────────┬───────────┘
         │ config.updateProtocol
         ▼
┌────────────────────────────┐
│  Plugin Registry           │  (cli/src/lib/update-checker-plugin.ts)
│  ┌──────────────────────┐  │
│  │ "github-release"     │◀─── built-in, self-registered
│  │ "my-custom-protocol" │◀─── your plugin
│  └──────────────────────┘  │
└────────────────────────────┘
         │
         ▼
   UpdateCheckerPlugin.fetchLatestVersion(ctx)
         │
         ▼
   returns semver string | null
```

## Plugin Interface

```typescript
import type {
  UpdateCheckerPlugin,
  UpdateCheckerContext,
} from "@zlink-cloudtech/skillkit/lib/update-checker-plugin.js";
```

### `UpdateCheckerContext`

| Field            | Type     | Description                                       |
|------------------|----------|---------------------------------------------------|
| `currentVersion` | `string` | Current CLI version (plain semver, e.g. `"1.2.3"`) |
| `releaseToken`   | `string?`| Optional bearer token for authenticated APIs       |
| `timeoutMs`      | `number` | Network timeout in ms (default: 3000)              |

### `UpdateCheckerPlugin`

| Member                | Type                                                 | Description                              |
|-----------------------|------------------------------------------------------|------------------------------------------|
| `name`                | `string` (readonly)                                  | Human-readable name for diagnostics      |
| `fetchLatestVersion`  | `(ctx: UpdateCheckerContext) => Promise<string\|null>` | Fetch latest version; return `null` on failure |

## Plugin Development Workflow

### Step 1 — Create the plugin module

Create a TypeScript file that implements `UpdateCheckerPlugin`:

```typescript
// my-gitea-checker.ts
import type {
  UpdateCheckerPlugin,
  UpdateCheckerContext,
} from "@zlink-cloudtech/skillkit/lib/update-checker-plugin.js";

const GITEA_API = "https://gitea.example.com/api/v1/repos/org/repo/releases/latest";

export const giteaChecker: UpdateCheckerPlugin = {
  name: "gitea-release",

  async fetchLatestVersion(ctx: UpdateCheckerContext): Promise<string | null> {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), ctx.timeoutMs);
      try {
        const headers: Record<string, string> = { Accept: "application/json" };
        if (ctx.releaseToken) {
          headers.Authorization = `token ${ctx.releaseToken}`;
        }
        const res = await fetch(GITEA_API, {
          headers,
          signal: controller.signal,
        });
        if (!res.ok) return null;
        const data = (await res.json()) as { tag_name?: string };
        return data.tag_name?.replace(/^v/, "") ?? null;
      } finally {
        clearTimeout(timer);
      }
    } catch {
      return null;
    }
  },
};
```

### Step 2 — Register the plugin

Call `registerUpdateChecker` before the CLI's update check runs. The recommended approach
is to add the registration call in the CLI entry point or in a startup module that is
imported early:

```typescript
import { registerUpdateChecker } from "@zlink-cloudtech/skillkit/lib/update-checker-plugin.js";
import { giteaChecker } from "./my-gitea-checker.js";

registerUpdateChecker("gitea-release", giteaChecker);
```

### Step 3 — Configure the protocol

Tell the CLI to use your new protocol:

```bash
skillkit config set-update-protocol gitea-release
```

This writes `"updateProtocol": "gitea-release"` to `~/.skillkitrc.json`.

### Step 4 — Test the plugin

Write a test that mocks the network call and verifies the plugin returns the expected
version string:

```typescript
import { describe, it, expect, vi } from "vitest";
import { giteaChecker } from "./my-gitea-checker.js";

describe("gitea-release plugin", () => {
  it("returns version from Gitea API", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ tag_name: "v2.5.0" }),
    } as Response);

    const result = await giteaChecker.fetchLatestVersion({
      currentVersion: "1.0.0",
      timeoutMs: 3000,
    });

    expect(result).toBe("2.5.0");
  });

  it("returns null on network error", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("timeout"));

    const result = await giteaChecker.fetchLatestVersion({
      currentVersion: "1.0.0",
      timeoutMs: 100,
    });

    expect(result).toBeNull();
  });
});
```

## Built-in Protocols

### `github-release` (default)

See [references/github-release.md](references/github-release.md) for implementation details and configuration options.

### `npm-registry`

Queries any npm-compatible registry for the `dist-tags.latest` field of the `@zlink-cloudtech/skillkit` package. Supports Verdaccio and other self-hosted npm proxies.

**Configuration:**

| Env var | Default | Description |
|---------|---------|-------------|
| `SKILLKIT_NPM_REGISTRY` | `https://registry.npmjs.org` | Base URL of the npm registry to query |
| `SKILLKIT_RELEASE_TOKEN` | — | Sent as `Authorization: Bearer <token>` (for authenticated registries) |

**Usage:**

```bash
export SKILLKIT_NPM_REGISTRY=https://verdaccio.example.com
skillkit config set-update-protocol npm-registry
```

This protocol is self-registered at CLI startup — no manual `registerUpdateChecker` call is needed.

## Key Design Rules

1. **Never throw** — `fetchLatestVersion` must catch all errors and return `null`.
2. **Respect `timeoutMs`** — use `AbortController` with the provided timeout value.
3. **Return plain semver** — strip any `v` prefix (e.g. `"v1.2.3"` → `"1.2.3"`).
4. **Protocol keys are case-insensitive** — `"GitHub-Release"` and `"github-release"` resolve the same.
5. **Registration is idempotent** — registering the same key again replaces the previous plugin.

## Registry API Reference

| Function                          | Description                                      |
|-----------------------------------|--------------------------------------------------|
| `registerUpdateChecker(key, plugin)` | Register a plugin under a protocol key        |
| `getUpdateChecker(key)`           | Retrieve a plugin by protocol key                |
| `listUpdateCheckerProtocols()`    | Return all registered protocol keys (sorted)     |
