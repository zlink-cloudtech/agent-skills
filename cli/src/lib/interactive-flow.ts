import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import chalk from "chalk";
import { downloadExtract } from "./installer.js";
import { setInstalledEntry } from "./meta-store.js";
import { installFromLocalSkillsDir } from "./local-install.js";
import { select, checkbox, confirm } from "@inquirer/prompts";
import type { AgentName } from "./agent-paths.js";
import {
  AGENT_PATHS,
  describeSkillsBase,
  resolveSkillInstallDir,
  resolveMetaKey,
} from "./agent-paths.js";
import type { SkillCatalogEntry } from "./catalog.js";
import type { SkillUpdate } from "./skill-update-checker.js";
import type { InteractiveDownloadSession } from "./interactive-session.js";
import { RegistryClient } from "./registry-client.js";

/** Brand-managed: updated by `pnpm brand:apply` via brand-inventory.yaml (project_name field). */
const BRAND_PROJECT_NAME = "Agent Skills Platform";

/**
 * Returns the product name baked in at build time via `pnpm brand:apply`.
 * The value is updated automatically when running `pnpm brand:apply`.
 */
export async function readBrandName(): Promise<string> {
  return BRAND_PROJECT_NAME;
}

/**
 * Read the CLI package version from cli/package.json.
 * Uses import.meta.url to locate the package.json two directories up from this file.
 * Falls back to "0.0.0" on error.
 */
export async function readCliVersion(): Promise<string> {
  try {
    const pkgUrl = new URL("../../package.json", import.meta.url);
    const pkgPath = fileURLToPath(pkgUrl);
    const raw = await fs.promises.readFile(pkgPath, "utf-8");
    return (JSON.parse(raw) as { version: string }).version;
  } catch {
    return "0.0.0";
  }
}

/**
 * Prompt the user to select a target agent type.
 * Skips the prompt when opts.agent is already set (--agent flag was passed).
 */
export async function runInteractiveAgentSelect(opts: { agent?: AgentName }): Promise<AgentName> {
  if (opts.agent) return opts.agent;
  return select<AgentName>({
    message: "Select target agent type:",
    choices: (Object.keys(AGENT_PATHS) as AgentName[]).map((name) => ({
      name,
      value: name,
    })),
  });
}

/**
 * Prompt the user to select the installation scope: project-local or global.
 * Skips the prompt when opts.global is already set (--global flag was passed).
 * Returns true for global (home directory), false for project-local.
 */
export async function runInstallTypeSelect(opts: { global?: boolean }): Promise<boolean> {
  if (opts.global !== undefined) return opts.global;
  return select<boolean>({
    message: "Select installation scope:",
    choices: [
      { name: "Project-local  (installed under the current working directory)", value: false },
      { name: "Global         (installed in your home directory)", value: true },
    ],
  });
}

/**
 * Display each selected skill's name, version, author, and description before
 * the confirmation step (FR-006). Writes review lines to stdout.
 *
 * Corresponds to session state transition: skill-select → review (handled by
 * the caller in download.ts).
 */
export async function runReviewStep(selectedEntries: SkillCatalogEntry[]): Promise<void> {
  process.stdout.write("\nSkills selected for installation:\n");
  for (const entry of selectedEntries) {
    process.stdout.write(`\n  ${entry.ref}  v${entry.latestVersion}  @${entry.author}\n`);
    process.stdout.write(`  ${entry.description}\n`);
  }
  process.stdout.write("\n");
}

/**
 * Present a scrollable multi-select checkbox list of available skills.
 * Validates that at least one skill is selected before proceeding.
 * Returns the selected skill refs (e.g. ["anthropics/mcp-builder"]).
 */
export async function runSkillSelect(catalogEntries: SkillCatalogEntry[]): Promise<string[]> {
  const choices = catalogEntries.map((entry) => {
    const localBadge = entry.source === "local" ? "  " + chalk.cyan("[local]") : "";
    const installedBadge = entry.isInstalled ? "  [installed]" : "";
    const badge = localBadge + installedBadge;
    return {
      name: `${entry.ref}  v${entry.latestVersion}  @${entry.author}  ↓${entry.downloadCountDisplay}${badge}`,
      value: entry.ref,
    };
  });

  return checkbox<string>({
    message: "Select skills to install (space=toggle, enter=confirm):",
    choices,
    validate: (items) => {
      if (items.length === 0) {
        return "No skills selected — please select at least one skill or press Ctrl+C to abort";
      }
      return true;
    },
  });
}

/** One row in the update multi-select. */
export interface UpdateChoice {
  /** Row label shown in the prompt. */
  name: string;
  /** Stable key used to map a selection back to its update. */
  value: string;
  /** All rows start checked, so Enter applies every update. */
  checked: boolean;
}

/** Build the multi-select choices for a set of updates, all checked by default. */
export function buildUpdateChoices(updates: SkillUpdate[]): UpdateChoice[] {
  return updates.map((update) => ({
    name:
      `${update.name}  ${chalk.dim(update.currentVersion)} → ${chalk.cyan(update.latestVersion)}` +
      `  ${chalk.dim(`(${describeSkillsBase(update.skillsBase)})`)}`,
    value: `${update.skillsBase}::${update.name}`,
    checked: true,
  }));
}

/**
 * Present a multi-select list of skills that have updates available.
 *
 * Every row is checked by default, so pressing Enter applies all updates —
 * the documented "default is everything" behaviour. Deselecting rows updates
 * only the remaining ones; confirming with nothing selected updates nothing.
 *
 * Returns the updates the user kept selected.
 */
export async function runUpdateSelect(updates: SkillUpdate[]): Promise<SkillUpdate[]> {
  const selected = await checkbox<string>({
    message: "Select skills to update (space=toggle, enter=apply):",
    choices: buildUpdateChoices(updates),
  });

  const wanted = new Set(selected);
  return updates.filter((update) => wanted.has(`${update.skillsBase}::${update.name}`));
}

/** Per-skill installation result (FR-014) */
export interface InstallationOutcome {
  ref: string;
  version: string;
  success: boolean;
  installDir?: string;
  error?: string;
}

/**
 * Display a pre-installation confirmation summary (FR-010).
 * Shows selected agent, lists all skills (with [installed] warnings), and asks
 * the user to confirm or cancel.
 * Returns true = proceed, false = cancel.
 */
export async function runConfirmStep(
  session: InteractiveDownloadSession,
  entries: SkillCatalogEntry[],
): Promise<boolean> {
  const scopeLabel =
    session.global === true ? " (global)" : session.global === false ? " (project-local)" : "";
  process.stdout.write(
    `\nReady to install ${entries.length} skill(s) \u2192 agent: ${session.agent}${scopeLabel}\n`,
  );
  for (const entry of entries) {
    const warning = entry.isInstalled ? "  ⚠ already installed" : "";
    process.stdout.write(`  • ${entry.ref}  v${entry.latestVersion}${warning}\n`);
  }
  process.stdout.write("\n");
  return confirm({ message: "Proceed with installation?" });
}

/**
 * Install each skill in the confirmed selection.
 *
 * Routes local-source entries to `installFromLocalSkillsDir` (FR-008 / T021-T022).
 * Routes registry-source entries to `downloadExtract` (registry path).
 *
 * Phase 1 — parallel: download + extract all skills concurrently.
 * Phase 2 — sequential: write each successful install to the meta store.
 *
 * Splitting the phases prevents the read-modify-write race condition that
 * occurs when multiple concurrent calls to setInstalledEntry each read the
 * same initial meta state and overwrite one another's entries (T041).
 */
export async function installSelectedSkills(
  session: InteractiveDownloadSession,
  entries: SkillCatalogEntry[],
  opts: {
    client: RegistryClient;
    skillsBase: string;
    force?: boolean;
    cwd?: string;
    agent?: string;
  },
): Promise<InstallationOutcome[]> {
  const cwd = opts.cwd ?? process.cwd();

  // Phase 1: parallel downloads (no meta writes)
  type DownloadResult = {
    ref: string;
    name: string;
    version: string;
    installDir: string;
    source: "registry" | "local";
    localPath?: string;
    metaKey: string;
  };
  const downloadResults = await Promise.allSettled(
    entries.map(async (entry): Promise<DownloadResult> => {
      const installDir =
        entry.source === "local"
          ? path.join(opts.skillsBase, entry.name)
          : resolveSkillInstallDir(entry.author, entry.name, opts.skillsBase, opts.agent);
      const metaKey =
        entry.source === "local"
          ? entry.name
          : resolveMetaKey(entry.author, entry.name, opts.agent);

      // Route local entries to local copy path (T021-T022)
      if (entry.source === "local" && entry.localPath) {
        const skillDir = path.join(cwd, entry.localPath);
        await installFromLocalSkillsDir({
          skillDir,
          destDir: installDir,
          skillsBase: opts.skillsBase,
          dirName: entry.name,
          localPath: entry.localPath,
          manifest: { name: entry.name, version: entry.latestVersion },
          force: opts.force,
        });
        return {
          ref: entry.name,
          name: entry.name,
          version: entry.latestVersion,
          installDir,
          source: "local",
          localPath: entry.localPath,
          metaKey: entry.name,
        };
      }

      // Registry path
      const [author, name] = entry.ref.split("/");
      const version = entry.latestVersion;

      const meta = await opts.client.getVersion(author, name, version);
      await downloadExtract({
        client: opts.client,
        author,
        name,
        version,
        sha256: (meta as { sha256: string }).sha256,
        installDir,
      });
      return { ref: entry.ref, name, version, installDir, source: "registry", metaKey };
    }),
  );

  // Phase 2: sequential meta writes to avoid race condition
  const outcomes: InstallationOutcome[] = [];
  for (let i = 0; i < downloadResults.length; i++) {
    const result = downloadResults[i];
    if (result.status === "fulfilled") {
      const { ref, version, installDir, source, metaKey } = result.value;
      // Local entries already wrote meta inside installFromLocalSkillsDir; registry entries need it here
      if (source !== "local") {
        await setInstalledEntry(opts.skillsBase, metaKey, {
          ref,
          version,
          installedAt: new Date().toISOString(),
        });
      }
      outcomes.push({ ref, version, success: true, installDir });
    } else {
      outcomes.push({
        ref: entries[i].ref,
        version: entries[i].latestVersion,
        success: false,
        error: (result.reason as Error).message,
      });
    }
  }
  return outcomes;
}

/**
 * Write per-skill outcome lines to stdout and set exit code on any failure (FR-014).
 */
export function reportOutcomes(outcomes: InstallationOutcome[]): void {
  for (const outcome of outcomes) {
    if (outcome.success) {
      process.stdout.write(
        `✓ Installed ${outcome.ref}@${outcome.version} → ${outcome.installDir}\n`,
      );
    } else {
      process.stdout.write(`✗ Failed    ${outcome.ref}: ${outcome.error ?? "unknown error"}\n`);
    }
  }
  if (outcomes.some((o) => !o.success)) {
    process.exitCode = 1;
  }
}
