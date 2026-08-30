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

const isMain = process.argv[1] === fileURLToPath(import.meta.url);
if (isMain) {
  const configPath = path.join(os.homedir(), ".skillkitrc.json");
  const defaultConfigPath = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "skillkitrc.default.json",
  );
  await applyDefaults(configPath, defaultConfigPath);
}
