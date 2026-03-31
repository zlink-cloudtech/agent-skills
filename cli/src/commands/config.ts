import fs from "node:fs";
import type { Command } from "commander";
import { writeConfig, CONFIG_PATH } from "../lib/config-file.js";
import { listUpdateCheckerProtocols } from "../lib/update-checker-plugin.js";

/** skillkit config set-token <token> | set-registry <url> */
export function registerConfig(program: Command): void {
  const config = program.command("config").description("Manage CLI configuration");

  config
    .command("set-token <token>")
    .description("Save auth token to ~/.skillkitrc.json (mode 600)")
    .action(async (token: string) => {
      try {
        await writeConfig({ token });
        console.log(`Token saved to ${CONFIG_PATH}`);
      } catch (err) {
        process.stderr.write(`Error: ${(err as Error).message}\n`);
        process.exitCode = 1;
      }
    });

  config
    .command("set-registry <url>")
    .description("Save custom registry URL to ~/.skillkitrc.json")
    .action(async (url: string) => {
      try {
        await writeConfig({ registry: url });
        console.log(`Registry URL saved to ${CONFIG_PATH}`);
      } catch (err) {
        process.stderr.write(`Error: ${(err as Error).message}\n`);
        process.exitCode = 1;
      }
    });

  config
    .command("set-release-token <token>")
    .description("Save GitHub Releases bearer token to ~/.skillkitrc.json")
    .action(async (releaseToken: string) => {
      try {
        await writeConfig({ releaseToken });
        console.log(`Release token saved to ${CONFIG_PATH}`);
      } catch (err) {
        process.stderr.write(`Error: ${(err as Error).message}\n`);
        process.exitCode = 1;
      }
    });

  config
    .command("set-update-check <enabled>")
    .description('Enable or disable automatic update checks: "true" or "false"')
    .action(async (enabled: string) => {
      const normalized = enabled.toLowerCase();
      if (normalized !== "true" && normalized !== "false") {
        process.stderr.write(`Error: invalid value "${enabled}". Expected "true" or "false".\n`);
        process.exitCode = 1;
        return;
      }
      const checkUpdates = normalized === "true";
      try {
        await writeConfig({ checkUpdates });
        console.log(`Update check ${checkUpdates ? "enabled" : "disabled"} in ${CONFIG_PATH}`);
      } catch (err) {
        process.stderr.write(`Error: ${(err as Error).message}\n`);
        process.exitCode = 1;
      }
    });

  config
    .command("set-update-protocol <protocol>")
    .description("Set the update-checker protocol (e.g. github-release)")
    .action(async (protocol: string) => {
      const known = listUpdateCheckerProtocols();
      if (!known.includes(protocol.toLowerCase())) {
        process.stderr.write(
          `Warning: "${protocol}" is not a registered protocol. ` +
            `Known protocols: ${known.join(", ")}.\n` +
            `The value will be saved — register the protocol before the next update check.\n`,
        );
      }
      try {
        await writeConfig({ updateProtocol: protocol.toLowerCase() });
        console.log(`Update protocol set to "${protocol.toLowerCase()}" in ${CONFIG_PATH}`);
      } catch (err) {
        process.stderr.write(`Error: ${(err as Error).message}\n`);
        process.exitCode = 1;
      }
    });

  config
    .command("show")
    .description("Show config file location and its current contents")
    .action(async () => {
      console.log(`Config file: ${CONFIG_PATH}`);
      try {
        const content = await fs.promises.readFile(CONFIG_PATH, "utf8");
        console.log(content);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") {
          console.log("\n(no config file found)");
        } else {
          process.stderr.write(`Error: ${(err as Error).message}\n`);
          process.exitCode = 1;
        }
      }
    });
}
