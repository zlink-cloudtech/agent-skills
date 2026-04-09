# Config Persistence

## Priority Cascade

```
Environment variables (highest)   MY_TOOL_TOKEN, MY_TOOL_REGISTRY
  ↓
~/.mytoolrc.json (file config)
  ↓
Built-in defaults (lowest)
```

## Type Definition

```typescript
export interface CliConfig {
  token?: string;
  registry?: string;
  releaseToken?: string;
  checkUpdates?: boolean;
  updateProtocol?: string;
  env?: Record<string, string>;  // env vars to inject on startup (without overriding existing)
}
```

## Read / Write Implementation

```typescript
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

const RC_PATH = join(homedir(), ".mytoolrc.json");

const DEFAULTS: Required<CliConfig> = {
  token: "",
  registry: "http://localhost:3000",
  releaseToken: "",
  checkUpdates: true,
  updateProtocol: "github-release",
  env: {},
};

export function readConfig(): Required<CliConfig> {
  let fileConfig: Partial<CliConfig> = {};
  if (existsSync(RC_PATH)) {
    try {
      fileConfig = JSON.parse(readFileSync(RC_PATH, "utf8"));
    } catch {
      // ignore corrupt file
    }
  }

  // Inject env vars defined in rc file without overriding existing env
  if (fileConfig.env) {
    for (const [k, v] of Object.entries(fileConfig.env)) {
      if (!process.env[k]) process.env[k] = v;
    }
  }

  return {
    token:          process.env.MYTOOL_TOKEN          ?? fileConfig.token          ?? DEFAULTS.token,
    registry:       process.env.MYTOOL_REGISTRY       ?? fileConfig.registry       ?? DEFAULTS.registry,
    releaseToken:   process.env.MYTOOL_RELEASE_TOKEN  ?? fileConfig.releaseToken   ?? DEFAULTS.releaseToken,
    checkUpdates:   fileConfig.checkUpdates                                        ?? DEFAULTS.checkUpdates,
    updateProtocol: fileConfig.updateProtocol                                      ?? DEFAULTS.updateProtocol,
    env:            fileConfig.env                                                 ?? DEFAULTS.env,
  };
}

export function writeConfig(patch: Partial<CliConfig>): void {
  let existing: Partial<CliConfig> = {};
  if (existsSync(RC_PATH)) {
    try { existing = JSON.parse(readFileSync(RC_PATH, "utf8")); } catch { /* ignore */ }
  }
  const merged = { ...existing, ...patch };
  writeFileSync(RC_PATH, JSON.stringify(merged, null, 2) + "\n", { mode: 0o600 });
}
```

## Security: File Permissions

All files containing tokens use `0o600` (owner-only read/write):

```typescript
writeFileSync(path, content, { mode: 0o600 });
```

## Postinstall Bootstrap

Design: **idempotent + silent failure + first-write only**

```javascript
// cli/scripts/postinstall.js
export async function applyDefaults(configPath, defaultConfigPath) {
  try {
    await fs.promises.access(configPath);
    return; // already exists — skip
  } catch { /* doesn't exist — continue */ }

  try {
    const content = await fs.promises.readFile(defaultConfigPath, "utf8");
    await fs.promises.writeFile(configPath, content, { mode: 0o600 });
  } catch (err) {
    console.warn("[mytool] postinstall:", err.message);
    // Silent failure — never block npm install
  }
}
```

Default config template (git-tracked, configure before publishing):

```json
{
  "registry": "https://registry.example.com"
}
```

## Config Subcommand System

| Command | Description |
|---------|-------------|
| `config set-token <tok>` | Save API auth token |
| `config set-registry <url>` | Save registry URL |
| `config set-release-token <tok>` | Save GitHub Release token |
| `config set-update-check <bool>` | Enable/disable auto-update check |
| `config set-update-protocol <name>` | Set update checker protocol |
| `config show` | Display config file location + content |
