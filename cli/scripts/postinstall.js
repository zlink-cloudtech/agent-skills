import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Writes the bundled skillkitrc.default.json to configPath with mode 600,
 * but only if the file does not already exist. Safe to call multiple times.
 *
 * @param {string} configPath       - destination path (typically ~/.skillkitrc.json)
 * @param {string} defaultConfigPath - source path (bundled skillkitrc.default.json)
 */
export async function applyDefaults(configPath, defaultConfigPath) {
  try {
    await fs.promises.access(configPath);
    return; // already exists — skip
  } catch {
    // file doesn't exist — continue
  }

  try {
    const content = await fs.promises.readFile(defaultConfigPath, "utf8");
    await fs.promises.writeFile(configPath, content, { mode: 0o600 });
  } catch (err) {
    console.warn("[skillkit] postinstall: could not write default config:", err.message);
  }
}

/**
 * On Windows, appends a PowerShell completion loader to the CurrentUserAllHosts
 * profile for both PS 7 (PowerShell/) and PS 5.1 (WindowsPowerShell/).
 * Skips silently if the profile already contains a skillkit entry.
 * Safe to call multiple times (idempotent).
 *
 * @param {string} [homedir]   - override home directory (used in tests)
 * @param {string} [platform]  - override process.platform (used in tests; default: process.platform)
 */
export async function applyPowerShellCompletion(homedir, platform = process.platform) {
  if (platform !== "win32") return;

  const home = homedir ?? os.homedir();
  const loaderLine =
    "\r\n# skillkit shell completion (added by postinstall)\r\n" +
    "if (Get-Command skillkit -ErrorAction SilentlyContinue) { Invoke-Expression (& skillkit completion powershell | Out-String) }\r\n";

  const profilePaths = [
    path.join(home, "Documents", "PowerShell", "profile.ps1"),
    path.join(home, "Documents", "WindowsPowerShell", "profile.ps1"),
  ];

  for (const profilePath of profilePaths) {
    try {
      // idempotency: skip if profile already contains a skillkit entry
      try {
        const existing = await fs.promises.readFile(profilePath, "utf8");
        if (existing.includes("skillkit")) continue;
      } catch {
        // file doesn't exist yet — continue to create it
      }

      // ensure profile directory exists
      fs.mkdirSync(path.dirname(profilePath), { recursive: true });

      // append loader line
      await fs.promises.appendFile(profilePath, loaderLine);
      console.log("[skillkit] PowerShell completion registered:", profilePath);
    } catch (err) {
      console.warn(
        "[skillkit] postinstall: could not register PowerShell completion for",
        profilePath + ":",
        err.message,
      );
    }
  }
}

const isMain = process.argv[1] === fileURLToPath(import.meta.url);
if (isMain) {
  const configPath = path.join(os.homedir(), ".skillkitrc.json");
  const defaultConfigPath = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "skillkitrc.default.json",
  );
  await applyDefaults(configPath, defaultConfigPath);
  await applyPowerShellCompletion();
}
