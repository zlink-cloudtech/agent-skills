import fs from "node:fs";
import type { Command } from "commander";
import { writeConfig, CONFIG_PATH } from "../lib/config-file.js";
import { listUpdateCheckerProtocols } from "../lib/update-checker-plugin.js";
import { addOutputFormatOption, maskSecret, Output } from "../lib/output.js";

const SECRET_KEY = /token|secret|password/i;

/** Recursively redact secret-looking fields before writing config as JSON. */
function redactConfig(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactConfig);
  if (value && typeof value === "object") {
    const result: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      result[key] = SECRET_KEY.test(key) ? maskSecret(entry) : redactConfig(entry);
    }
    return result;
  }
  return value;
}

/** skillkit config set-token <token> | set-registry <url> */
export function registerConfig(program: Command): void {
  const config = program.command("config").description("Manage CLI configuration");
  addOutputFormatOption(config);

  const setToken = config
    .command("set-token <token>")
    .description("Save auth token to ~/.skillkitrc.json (mode 600)");
  addOutputFormatOption(setToken);
  setToken.action(async (token: string, _options: unknown, cmd: Command) => {
    const out = new Output(cmd, "config set-token");
    try {
      await writeConfig({ token });
      if (out.isJson) {
        out.emit({ configPath: CONFIG_PATH, key: "token", value: "<redacted>" });
      } else {
        console.log(`Token saved to ${CONFIG_PATH}`);
      }
    } catch (err) {
      out.fail(`Error: ${(err as Error).message}`);
    }
  });

  const setRegistry = config
    .command("set-registry <url>")
    .description("Save custom registry URL to ~/.skillkitrc.json");
  addOutputFormatOption(setRegistry);
  setRegistry.action(async (url: string, _options: unknown, cmd: Command) => {
    const out = new Output(cmd, "config set-registry");
    try {
      await writeConfig({ registry: url });
      if (out.isJson) {
        out.emit({ configPath: CONFIG_PATH, key: "registry", value: url });
      } else {
        console.log(`Registry URL saved to ${CONFIG_PATH}`);
      }
    } catch (err) {
      out.fail(`Error: ${(err as Error).message}`);
    }
  });

  const setReleaseToken = config
    .command("set-release-token <token>")
    .description("Save GitHub Releases bearer token to ~/.skillkitrc.json");
  addOutputFormatOption(setReleaseToken);
  setReleaseToken.action(async (releaseToken: string, _options: unknown, cmd: Command) => {
    const out = new Output(cmd, "config set-release-token");
    try {
      await writeConfig({ releaseToken });
      if (out.isJson) {
        out.emit({ configPath: CONFIG_PATH, key: "releaseToken", value: "<redacted>" });
      } else {
        console.log(`Release token saved to ${CONFIG_PATH}`);
      }
    } catch (err) {
      out.fail(`Error: ${(err as Error).message}`);
    }
  });

  const setUpdateCheck = config
    .command("set-update-check <enabled>")
    .description('Enable or disable automatic update checks: "true" or "false"');
  addOutputFormatOption(setUpdateCheck);
  setUpdateCheck.action(async (enabled: string, _options: unknown, cmd: Command) => {
    const out = new Output(cmd, "config set-update-check");
    const normalized = enabled.toLowerCase();
    if (normalized !== "true" && normalized !== "false") {
      out.fail(`Error: invalid value "${enabled}". Expected "true" or "false".`, {
        code: "invalid_value",
      });
      return;
    }
    const checkUpdates = normalized === "true";
    try {
      await writeConfig({ checkUpdates });
      if (out.isJson) {
        out.emit({ configPath: CONFIG_PATH, key: "checkUpdates", value: checkUpdates });
      } else {
        console.log(`Update check ${checkUpdates ? "enabled" : "disabled"} in ${CONFIG_PATH}`);
      }
    } catch (err) {
      out.fail(`Error: ${(err as Error).message}`);
    }
  });

  const setUpdateProtocol = config
    .command("set-update-protocol <protocol>")
    .description("Set the update-checker protocol (e.g. github-release)");
  addOutputFormatOption(setUpdateProtocol);
  setUpdateProtocol.action(async (protocol: string, _options: unknown, cmd: Command) => {
    const out = new Output(cmd, "config set-update-protocol");
    const known = listUpdateCheckerProtocols();
    let warning: string | null = null;
    if (!known.includes(protocol.toLowerCase())) {
      warning =
        `Warning: "${protocol}" is not a registered protocol. ` +
        `Known protocols: ${known.join(", ")}.\n` +
        `The value will be saved — register the protocol before the next update check.\n`;
      out.warn(warning);
    }
    try {
      await writeConfig({ updateProtocol: protocol.toLowerCase() });
      if (out.isJson) {
        out.emit({
          configPath: CONFIG_PATH,
          key: "updateProtocol",
          value: protocol.toLowerCase(),
          warning,
        });
      } else {
        console.log(`Update protocol set to "${protocol.toLowerCase()}" in ${CONFIG_PATH}`);
      }
    } catch (err) {
      out.fail(`Error: ${(err as Error).message}`);
    }
  });

  const setUpdateCooldown = config
    .command("set-update-cooldown <enabled>")
    .description('Enable or disable the update-check cooldown gate: "true" or "false"');
  addOutputFormatOption(setUpdateCooldown);
  setUpdateCooldown.action(async (enabled: string, _options: unknown, cmd: Command) => {
    const out = new Output(cmd, "config set-update-cooldown");
    const normalized = enabled.toLowerCase();
    if (normalized !== "true" && normalized !== "false") {
      out.fail(`Error: invalid value "${enabled}". Expected "true" or "false".`, {
        code: "invalid_value",
      });
      return;
    }
    try {
      await writeConfig({ cooldownEnabled: normalized === "true" });
      if (out.isJson) {
        out.emit({
          configPath: CONFIG_PATH,
          key: "cooldownEnabled",
          value: normalized === "true",
        });
      } else {
        console.log(
          `Update cooldown ${normalized === "true" ? "enabled" : "disabled"} in ${CONFIG_PATH}`,
        );
      }
    } catch (err) {
      out.fail(`Error: ${(err as Error).message}`);
    }
  });

  const setCooldownThreshold = config
    .command("set-cooldown-threshold <count>")
    .description("Set the failure count required before the cooldown warning gate activates");
  addOutputFormatOption(setCooldownThreshold);
  setCooldownThreshold.action(async (count: string, _options: unknown, cmd: Command) => {
    const out = new Output(cmd, "config set-cooldown-threshold");
    const number = Number(count);
    if (!Number.isInteger(number) || number < 1) {
      out.fail(`Error: invalid threshold "${count}". Expected an integer >= 1.`, {
        code: "invalid_value",
      });
      return;
    }
    try {
      await writeConfig({ cooldownFailureThreshold: number });
      if (out.isJson) {
        out.emit({
          configPath: CONFIG_PATH,
          key: "cooldownFailureThreshold",
          value: number,
        });
      } else {
        console.log(`Update cooldown threshold set to ${number} in ${CONFIG_PATH}`);
      }
    } catch (err) {
      out.fail(`Error: ${(err as Error).message}`);
    }
  });

  const setCooldownDuration = config
    .command("set-cooldown-duration <milliseconds>")
    .description("Set the cooldown duration in milliseconds before warnings are shown again");
  addOutputFormatOption(setCooldownDuration);
  setCooldownDuration.action(async (milliseconds: string, _options: unknown, cmd: Command) => {
    const out = new Output(cmd, "config set-cooldown-duration");
    const number = Number(milliseconds);
    if (!Number.isFinite(number) || number < 0) {
      out.fail(`Error: invalid duration "${milliseconds}". Expected a number >= 0.`, {
        code: "invalid_value",
      });
      return;
    }
    try {
      await writeConfig({ cooldownDurationMs: number });
      if (out.isJson) {
        out.emit({ configPath: CONFIG_PATH, key: "cooldownDurationMs", value: number });
      } else {
        console.log(`Update cooldown duration set to ${number}ms in ${CONFIG_PATH}`);
      }
    } catch (err) {
      out.fail(`Error: ${(err as Error).message}`);
    }
  });

  const resetCooldown = config
    .command("reset-update-cooldown")
    .description("Reset the stored update-check failure cooldown state");
  addOutputFormatOption(resetCooldown);
  resetCooldown.action(async (_options: unknown, cmd: Command) => {
    const out = new Output(cmd, "config reset-update-cooldown");
    try {
      const { resetUpdateCooldown, UPDATE_CACHE_PATH } = await import("../lib/update-notifier.js");
      await resetUpdateCooldown();
      if (out.isJson) {
        out.emit({ cachePath: UPDATE_CACHE_PATH, reset: true });
      } else {
        console.log(`Update cooldown state reset in ${UPDATE_CACHE_PATH}`);
      }
    } catch (err) {
      out.fail(`Error: ${(err as Error).message}`);
    }
  });

  const show = config
    .command("show")
    .description("Show config file location and its current contents");
  addOutputFormatOption(show);
  show.action(async (_options: unknown, cmd: Command) => {
    const out = new Output(cmd, "config show");
    let content: string | null = null;
    try {
      content = await fs.promises.readFile(CONFIG_PATH, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
        out.fail(`Error: ${(err as Error).message}`);
        return;
      }
    }

    if (out.isJson) {
      if (content === null) {
        out.emit({ configPath: CONFIG_PATH, exists: false, config: null });
        return;
      }
      try {
        out.emit({
          configPath: CONFIG_PATH,
          exists: true,
          config: redactConfig(JSON.parse(content) as unknown),
        });
      } catch (err) {
        out.emit({
          configPath: CONFIG_PATH,
          exists: true,
          config: null,
          parseError: (err as Error).message,
        });
      }
      return;
    }

    console.log(`Config file: ${CONFIG_PATH}`);
    if (content === null) {
      console.log("\n(no config file found)");
    } else {
      console.log(content);
    }
  });
}
