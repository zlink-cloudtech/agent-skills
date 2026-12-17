import path from "node:path";
import chalk from "chalk";
import type { Command } from "commander";
import { readConfig } from "../lib/config-file.js";
import { RegistryClient } from "../lib/registry-client.js";
import {
  AGENT_PATHS,
  describeSkillsBase,
  listInstallLocations,
  resolveSkillsBase,
  resolveSkillInstallDir,
} from "../lib/agent-paths.js";
import type { AgentName, InstallLocation } from "../lib/agent-paths.js";
import { setInstalledEntry } from "../lib/meta-store.js";
import { downloadExtract } from "../lib/installer.js";
import {
  UPDATE_CHECK_TIMEOUT_MS,
  findSkillUpdates,
  scanInstalledSkills,
} from "../lib/skill-update-checker.js";
import type { SkillUpdate, UpdateCheckFailure } from "../lib/skill-update-checker.js";
import { runUpdateSelect } from "../lib/interactive-flow.js";
import { addOutputFormatOption, Output } from "../lib/output.js";

/** Options accepted by `skillkit update`. */
interface UpdateOpts {
  /** Apply every available update without prompting. */
  yes?: boolean;
  /** Only report available updates; install nothing. */
  check?: boolean;
  /** Limit the scan to one agent. */
  agent?: string;
  /** Limit the scan to a custom skills directory (overrides --agent). */
  output?: string;
  /** Limit the scan to the home-directory skills path. */
  global?: boolean;
}

/** Per-skill update outcome. */
interface UpdateOutcome {
  name: string;
  ref: string;
  from: string;
  to: string;
  path: string;
  success: boolean;
  error?: string;
}

/** Structured result emitted by `--output-format json`. */
interface UpdateResult {
  registry: string;
  locations: string[];
  checked: number;
  updates: Array<{ name: string; ref: string; currentVersion: string; latestVersion: string }>;
  checkFailures: Array<{ ref: string; reason: string }>;
  applied: Array<{ name: string; ref: string; from: string; to: string; path: string }>;
  failed: Array<{ name: string; ref: string; error: string }>;
  cancelled: boolean;
}

/** Resolve the locations this run scans: one explicit scope, or every known location. */
function resolveLocations(opts: UpdateOpts): InstallLocation[] {
  const scoped = opts.agent !== undefined || opts.output !== undefined || opts.global === true;
  if (!scoped) return listInstallLocations();

  const agent = (opts.agent as AgentName | undefined) ?? "copilot";
  return [
    {
      skillsBase: path.resolve(
        resolveSkillsBase({ agent, output: opts.output, global: opts.global }),
      ),
      agent,
      global: opts.global === true,
    },
  ];
}

/** Print the aligned "updates available" table. */
function printAvailableUpdates(updates: SkillUpdate[]): void {
  const nameW = Math.max(...updates.map((u) => u.name.length));
  const verW = Math.max(...updates.map((u) => `${u.currentVersion} → ${u.latestVersion}`.length));
  process.stdout.write(`\n${updates.length} skill update(s) available:\n\n`);
  for (const update of updates) {
    const versions = `${update.currentVersion} → ${update.latestVersion}`;
    process.stdout.write(
      `  ${update.name.padEnd(nameW)}  ${chalk.dim(update.currentVersion)} → ${chalk.cyan(update.latestVersion)}` +
        `${" ".repeat(verW - versions.length)}  ${chalk.dim(`(${describeSkillsBase(update.skillsBase)})`)}\n`,
    );
  }
  process.stdout.write("\n");
}

/** Build the JSON result document from the pieces collected during a run. */
function buildResult(params: {
  registry: string;
  locations: InstallLocation[];
  checked: number;
  updates: SkillUpdate[];
  failures: UpdateCheckFailure[];
  outcomes: UpdateOutcome[];
  cancelled?: boolean;
}): UpdateResult {
  return {
    registry: params.registry,
    locations: params.locations.map((location) => location.skillsBase),
    checked: params.checked,
    updates: params.updates.map((update) => ({
      name: update.name,
      ref: update.ref,
      currentVersion: update.currentVersion,
      latestVersion: update.latestVersion,
    })),
    checkFailures: params.failures.map((failure) => ({
      ref: failure.skill.ref,
      reason: failure.reason,
    })),
    applied: params.outcomes
      .filter((outcome) => outcome.success)
      .map((outcome) => ({
        name: outcome.name,
        ref: outcome.ref,
        from: outcome.from,
        to: outcome.to,
        path: outcome.path,
      })),
    failed: params.outcomes
      .filter((outcome) => !outcome.success)
      .map((outcome) => ({
        name: outcome.name,
        ref: outcome.ref,
        error: outcome.error ?? "unknown error",
      })),
    cancelled: params.cancelled === true,
  };
}

/** skillkit update [--yes] [--check] [--agent <name>] [--output <path>] [--global] */
export function registerUpdate(program: Command): void {
  const command = program
    .command("update")
    .description("Update installed skills to their latest registry versions")
    .option("-y, --yes", "update every skill that has an update, without prompting")
    .option("--check", "only report available updates; install nothing")
    .option(
      "--agent <name>",
      "only scan one agent (copilot | claude | roo | costrict | hermes | dsh)",
    )
    .option("--output <path>", "only scan a custom skills directory (overrides --agent)")
    .option("--global", "only scan the global (home-directory) skills path");
  addOutputFormatOption(command);

  command.action(async (opts: UpdateOpts, cmd: Command) => {
    const out = new Output(cmd, "update");
    try {
      if (opts.agent && !(opts.agent in AGENT_PATHS)) {
        out.fail(
          `Error: unknown agent "${opts.agent}" — must be one of: ${Object.keys(AGENT_PATHS).join(", ")}`,
          { code: "invalid_agent" },
        );
        return;
      }

      const config = await readConfig();
      const locations = resolveLocations(opts);
      const installed = await scanInstalledSkills(locations);
      const baseResult = {
        registry: config.registry,
        locations,
        checked: installed.length,
        updates: [] as SkillUpdate[],
        failures: [] as UpdateCheckFailure[],
        outcomes: [] as UpdateOutcome[],
      };

      if (installed.length === 0) {
        out.info("No skills installed.\n");
        out.emit(buildResult(baseResult));
        return;
      }

      out.info(`Checking ${installed.length} installed skill(s) for updates...\n`);
      const { updates, failures } = await findSkillUpdates(
        config.registry,
        installed,
        config.token || undefined,
        UPDATE_CHECK_TIMEOUT_MS,
      );
      baseResult.updates = updates;
      baseResult.failures = failures;

      for (const failure of failures) {
        out.warn(`⚠ Could not check ${failure.skill.ref}: ${failure.reason}\n`);
      }

      if (updates.length === 0) {
        if (failures.length > 0) {
          out.fail(
            `Error: could not check for updates — ${failures.length} skill(s) failed. ` +
              `Is the registry at ${config.registry} reachable?`,
            { code: "registry_unavailable", data: buildResult(baseResult) },
          );
          return;
        }
        out.info("All installed skills are up to date.\n");
        out.emit(buildResult(baseResult));
        return;
      }

      if (!out.isJson) printAvailableUpdates(updates);

      if (opts.check) {
        out.info("Re-run without --check to apply these updates.\n");
        out.emit(buildResult(baseResult));
        return;
      }

      let selected: SkillUpdate[];
      if (opts.yes) {
        selected = updates;
      } else if (out.isJson || process.stdin.isTTY !== true) {
        out.fail(
          'Error: "skillkit update" needs an interactive terminal to choose which skills to update. ' +
            "Re-run with --yes to update every skill, or --check to only list the updates.",
          { code: "interactive_not_supported", data: buildResult(baseResult) },
        );
        return;
      } else {
        selected = await runUpdateSelect(updates);
      }

      if (selected.length === 0) {
        out.info("No skills selected — nothing to update.\n");
        out.emit(buildResult({ ...baseResult, cancelled: true }));
        return;
      }

      const client = new RegistryClient(config.registry, config.token || undefined);
      for (const update of selected) {
        const installDir = resolveSkillInstallDir(
          update.author,
          update.skillName,
          update.skillsBase,
          update.agent,
        );
        try {
          const meta = await client.getVersion(
            update.author,
            update.skillName,
            update.latestVersion,
          );
          await downloadExtract({
            client,
            author: update.author,
            name: update.skillName,
            version: update.latestVersion,
            sha256: meta.sha256,
            installDir,
          });
          await setInstalledEntry(update.skillsBase, update.name, {
            ref: update.ref,
            version: update.latestVersion,
            installedAt: new Date().toISOString(),
          });
          baseResult.outcomes.push({
            name: update.name,
            ref: update.ref,
            from: update.currentVersion,
            to: update.latestVersion,
            path: installDir,
            success: true,
          });
          out.info(`✓ Updated ${update.name} ${update.currentVersion} → ${update.latestVersion}\n`);
        } catch (err) {
          const message = (err as Error).message;
          baseResult.outcomes.push({
            name: update.name,
            ref: update.ref,
            from: update.currentVersion,
            to: update.latestVersion,
            path: installDir,
            success: false,
            error: message,
          });
          out.info(`✗ Failed  ${update.name}: ${message}\n`);
        }
      }

      const applied = baseResult.outcomes.filter((outcome) => outcome.success).length;
      const result = buildResult(baseResult);
      out.info(`\nUpdated ${applied} of ${selected.length} skill(s).\n`);
      if (baseResult.outcomes.some((outcome) => !outcome.success)) {
        out.fail(`Error: ${selected.length - applied} skill update(s) failed`, {
          code: "update_failed",
          data: result,
        });
        return;
      }
      out.emit(result);
    } catch (err) {
      // Ctrl+C from @inquirer/prompts is a clean cancellation, not an error.
      if (err instanceof Error && err.name === "ExitPromptError") return;
      out.fail(`Error: ${(err as Error).message}`);
    }
  });
}
