import fs from "node:fs";
import path from "node:path";
import type { Command } from "commander";
import { parseRef } from "../types/index.js";
import { readConfig } from "../lib/config-file.js";
import { RegistryClient } from "../lib/registry-client.js";
import { resolveSkillsBase } from "../lib/agent-paths.js";
import type { AgentName } from "../lib/agent-paths.js";
import { getInstalledVersion } from "../lib/meta-store.js";
import { downloadExtractRecord } from "../lib/installer.js";
import { resolveLocalPath, readLocalManifest, installFromLocalPath, skillShortName } from "../lib/local-install.js";
import { renderHeader } from "../lib/ascii-header.js";
import { buildCatalogEntries } from "../lib/catalog.js";
import {
  readBrandName,
  readCliVersion,
  runInteractiveAgentSelect,
  runInstallTypeSelect,
  runSkillSelect,
  runReviewStep,
  runConfirmStep,
  installSelectedSkills,
  reportOutcomes,
} from "../lib/interactive-flow.js";
import { createSession, transitionTo } from "../lib/interactive-session.js";

type DownloadOpts = {
  agent: string | undefined;
  output?: string;
  force?: boolean;
  global?: boolean;
};

/** skillkit download [author/name[@version]] [--agent copilot|claude|roo|costrict] [--output <path>] [--global] [--force] */
export function registerDownload(program: Command): void {
  program
    .command("download [ref]")
    .description("Download and install a skill (interactive mode when no ref given)")
    .option("--agent <name>", "target agent (copilot | claude | roo | costrict)")
    .option("--output <path>", "custom install path (overrides --agent)")
    .option("--global", "install to global home-directory path instead of project-local")
    .option("--force", "overwrite existing installation")
    .action(async (ref: string | undefined, opts: DownloadOpts) => {
      if (!ref) {
        await runInteractiveBranch(opts);
        return;
      }
      try {
        // If no --agent specified, prompt interactively before proceeding
        const agentName: AgentName = opts.agent
          ? (opts.agent as AgentName)
          : await runInteractiveAgentSelect({});

        const agentOpts = { agent: agentName, output: opts.output, global: opts.global };
        const skillsBase = path.resolve(resolveSkillsBase(agentOpts));

        // ── Local install branch: ref begins with "file://" ───────────────────
        if (ref.startsWith("file://")) {
          const localPath = resolveLocalPath(ref);
          const manifest = await readLocalManifest(localPath);

          // Validate manifest.name to prevent directory traversal and enforce expected format.
          if (manifest.name === "." || manifest.name === "..") {
            throw new Error(`Invalid manifest name "${manifest.name}" in local manifest.`);
          }
          try {
            // Reuse existing <author>/<name> ref parser for validation.
            const parsed = parseRef(manifest.name);
            if (!parsed.author || !parsed.name) {
              throw new Error();
            }
          } catch {
            throw new Error(
              `Invalid manifest name "${manifest.name}" in local manifest. Expected "<author>/<name>".`,
            );
          }

          const skillName = skillShortName(manifest.name);
          if (skillName === "." || skillName === "..") {
            throw new Error(
              `Invalid derived skill name "${skillName}" from manifest "${manifest.name}".`,
            );
          }
          const installDir = path.join(skillsBase, skillName);

          if (!opts.force) {
            const installedVersion = await getInstalledVersion(skillsBase, skillName);
            if (installedVersion === manifest.version) {
              try {
                await fs.promises.access(installDir);
                // Already at same version — skip (same behaviour as registry path)
                return;
              } catch {
                // Directory gone — fall through and reinstall
              }
            }
          }

          await installFromLocalPath({ localPath, installDir, skillsBase, manifest });
          process.stdout.write(
            `✓ Installed ${manifest.name}@${manifest.version} → ${installDir}\n`,
          );
          return;
        }

        // ── Registry install branch ────────────────────────────────────────────
        const skillRef = parseRef(ref);
        const config = await readConfig();
        const client = new RegistryClient(config.registry, config.token || undefined);

        const installDir = path.join(skillsBase, skillRef.name);

        // Resolve version: use specified or fetch latest
        let resolvedVersion: string;
        if (skillRef.version) {
          resolvedVersion = skillRef.version;
        } else {
          const versions = await client.listVersions(skillRef.author, skillRef.name);
          if (!versions.length) {
            throw new Error(`Skill "${skillRef.author}/${skillRef.name}" not found in registry.`);
          }
          resolvedVersion = versions[0].version;
        }

        // Skip if the same version is already installed AND the directory exists (unless --force)
        if (!opts.force) {
          const installedVersion = await getInstalledVersion(skillsBase, skillRef.name);
          if (installedVersion === resolvedVersion) {
            try {
              await fs.promises.access(installDir);
              return;
            } catch {
              // Directory was manually deleted — fall through to re-download
            }
          }
        }

        // Fetch version metadata (includes sha256 for integrity check)
        let meta: { sha256: string };
        try {
          meta = await client.getVersion(skillRef.author, skillRef.name, resolvedVersion);
        } catch (err) {
          const msg = (err as Error).message;
          if (/HTTP\s*404/.test(msg) && skillRef.version) {
            // User specified a version that doesn't exist — show available ones
            const available = await client
              .listVersions(skillRef.author, skillRef.name)
              .catch(() => []);
            const vList = available.map((v) => v.version).join(", ");
            throw new Error(
              `Version "${resolvedVersion}" not found for ${skillRef.author}/${skillRef.name}.` +
                (vList ? ` Available versions: ${vList}` : ""),
            );
          }
          throw err;
        }

        // Download tarball, extract, and record installation
        await downloadExtractRecord({
          client,
          author: skillRef.author,
          name: skillRef.name,
          version: resolvedVersion,
          sha256: meta.sha256,
          installDir,
          skillsBase,
          ref: `${skillRef.author}/${skillRef.name}`,
        });
        process.stdout.write(
          `✓ Installed ${skillRef.author}/${skillRef.name}@${resolvedVersion} → ${installDir}\n`,
        );
      } catch (err) {
        process.stderr.write(`Error: ${(err as Error).message}\n`);
        process.exitCode = 1;
      }
    });
}

/**
 * Interactive download branch — invoked when no skill ref argument is provided.
 *
 * Full pipeline: renderHeader → buildCatalogEntries → runInteractiveAgentSelect
 * → runInstallTypeSelect → runSkillSelect → runReviewStep → runConfirmStep
 * → installSelectedSkills → reportOutcomes
 *
 * ExitPromptError (SIGINT from @inquirer/prompts) is caught here and exits
 * cleanly with code 0 and no stacktrace (T033b).
 */
async function runInteractiveBranch(opts: DownloadOpts): Promise<void> {
  try {
    const config = await readConfig();
    const client = new RegistryClient(config.registry, config.token || undefined);

    // Verify registry is reachable and fetch skill list (FR edge case + FR-002)
    const skillSummaries = await client.listSkills();

    // Exit early if registry has no skills — before any interactive prompts
    if (skillSummaries.length === 0) {
      process.stdout.write("No skills available in the registry.\n");
      return;
    }

    // Render header only after a successful registry ping (FR-002)
    const brandConfigPath = path.join(process.cwd(), "brand.config.yaml");
    const brandName = await readBrandName(brandConfigPath);
    const cliVersion = await readCliVersion();
    process.stdout.write(renderHeader(brandName, cliVersion));

    // Create session (pre-set agent and/or install type when flags were explicitly used)
    const explicitAgent = opts.agent as AgentName | undefined;
    let session = createSession({ agent: explicitAgent, global: opts.global, output: opts.output });

    // Agent selection step (FR-003): prompt unless agent already resolved
    const selectedAgent = await runInteractiveAgentSelect({ agent: explicitAgent });
    session = { ...session, agent: selectedAgent };
    if (session.step === "agent-select") {
      session = transitionTo(session, "install-type-select");
    }

    // Install-type selection step: prompt unless --global or --output already resolves the scope
    let resolvedGlobal = opts.global;
    if (session.step === "install-type-select") {
      if (!opts.output) {
        resolvedGlobal = await runInstallTypeSelect({ global: opts.global });
        session = { ...session, global: resolvedGlobal };
      }
      session = transitionTo(session, "skill-select");
    }

    // Resolve skillsBase from the selected agent and install type
    const resolvedSkillsBase = path.resolve(
      resolveSkillsBase({ agent: selectedAgent, output: opts.output, global: resolvedGlobal }),
    );

    // Build catalog entries with the correct skillsBase for the selected agent
    const entries = await buildCatalogEntries(client, resolvedSkillsBase);

    // Skill multi-select step (FR-004, FR-005, FR-007, FR-011)
    const selectedRefs = await runSkillSelect(entries);

    // Guard: empty selection — error and stop (FR-011)
    if (selectedRefs.length === 0) {
      process.stderr.write(
        "Error: No skills selected — please select at least one skill or press Ctrl+C to abort\n",
      );
      process.exitCode = 1;
      return;
    }

    session = { ...session, selectedSkillRefs: selectedRefs };
    session = transitionTo(session, "review");

    // Build review entries: filter catalog to only the selected refs, preserving order
    const selectedEntries = selectedRefs
      .map((ref) => entries.find((e) => e.ref === ref))
      .filter((e): e is (typeof entries)[number] => e !== undefined);

    // Review step (FR-006): display description per selected skill
    await runReviewStep(selectedEntries);
    session = transitionTo(session, "confirm");

    // Confirmation step (FR-010, FR-012): show summary; cancel exits cleanly
    const confirmed = await runConfirmStep(session, selectedEntries);
    if (!confirmed) {
      session = transitionTo(session, "cancelled");
      return;
    }
    session = transitionTo(session, "installing");

    // Install confirmed skills (FR-013, FR-014)
    const outcomes = await installSelectedSkills(session, selectedEntries, {
      client,
      skillsBase: resolvedSkillsBase,
      force: opts.force,
    });
    session = transitionTo(session, outcomes.every((o) => o.success) ? "completed" : "failed");

    // Report per-skill outcomes (FR-014); sets process.exitCode = 1 on any failure
    reportOutcomes(outcomes);
  } catch (err) {
    // T033b: ExitPromptError = user pressed Ctrl+C — exit cleanly with code 0
    if (err instanceof Error && err.name === "ExitPromptError") {
      return;
    }
    process.stderr.write(`Error: ${(err as Error).message}\n`);
    process.exitCode = 1;
  }
}
