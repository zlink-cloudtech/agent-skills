import fs from "node:fs";
import path from "node:path";
import type { Command } from "commander";
import { parseRef } from "../types/index.js";
import { readConfig } from "../lib/config-file.js";
import { RegistryClient } from "../lib/registry-client.js";
import { resolveSkillsBase, resolveSkillInstallDir, resolveMetaKey } from "../lib/agent-paths.js";
import type { AgentName } from "../lib/agent-paths.js";
import { getInstalledVersion, readMeta } from "../lib/meta-store.js";
import { downloadExtractRecord } from "../lib/installer.js";
import {
  resolveLocalPath,
  readLocalManifest,
  installFromLocalPath,
  skillShortName,
  installFromLocalSkillsDir,
} from "../lib/local-install.js";
import { scanLocalSkills } from "../lib/local-scanner.js";
import { parseLocalRef } from "../lib/local-ref.js";
import { renderHeader } from "../lib/ascii-header.js";
import { buildCatalogEntries } from "../lib/catalog.js";
import { addOutputFormatOption, Output } from "../lib/output.js";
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

/** Structured result of a non-interactive install. */
interface DownloadResult {
  /** Ref exactly as passed on the command line. */
  requested: string;
  /** Resolved ref: `author/name` for registry skills, the directory name for local skills. */
  ref: string;
  name: string;
  version: string;
  /** Absolute install directory. */
  path: string;
  source: "registry" | "local" | "file";
  agent: AgentName;
  global: boolean;
  /** True when files were written during this run. */
  installed: boolean;
  /** True when the same version was already present and installation was skipped. */
  alreadyInstalled: boolean;
}

function getQualifiedSkillRef(manifest: {
  name: string;
  author: string;
  organization?: string;
}): string {
  return `${manifest.organization ?? manifest.author}/${manifest.name}`;
}

/** skillkit download [author/name[@version]] [--agent copilot|claude|roo|costrict|hermes|dsh] [--output <path>] [--global] [--force] */
export function registerDownload(program: Command): void {
  const command = program
    .command("download [ref]")
    .description("Download and install a skill (interactive mode when no ref given)")
    .option("--agent <name>", "target agent (copilot | claude | roo | costrict | hermes | dsh)")
    .option("--output <path>", "custom install path (overrides --agent)")
    .option("--global", "install to global home-directory path instead of project-local")
    .option("--force", "overwrite existing installation");
  addOutputFormatOption(command);

  command.action(async (ref: string | undefined, opts: DownloadOpts, cmd: Command) => {
    const out = new Output(cmd, "download");
    const globalOptionSource = cmd.getOptionValueSource("global");
    const normalizedOpts: DownloadOpts = {
      ...opts,
      // Commander boolean flags default to false even when omitted; treat omitted as undefined
      // so we can prompt the user to choose installation scope.
      global: globalOptionSource === "cli" ? true : undefined,
    };

    if (!ref) {
      if (out.isJson) {
        out.fail(
          "Error: interactive mode is not available with --output-format json; pass a skill ref",
          { code: "interactive_not_supported" },
        );
        return;
      }
      await runInteractiveBranch(normalizedOpts);
      return;
    }
    try {
      // JSON mode never prompts: fall back to the documented defaults.
      const agentName: AgentName = normalizedOpts.agent
        ? (normalizedOpts.agent as AgentName)
        : out.isJson
          ? "copilot"
          : await runInteractiveAgentSelect({});

      let resolvedGlobal = normalizedOpts.global;
      if (!normalizedOpts.output) {
        // JSON mode without an explicit scope installs project-locally, the same
        // default used by every other command that accepts --agent.
        resolvedGlobal =
          out.isJson && normalizedOpts.global === undefined
            ? undefined
            : await runInstallTypeSelect({ global: normalizedOpts.global });
      }

      const agentOpts = {
        agent: agentName,
        output: normalizedOpts.output,
        global: resolvedGlobal,
      };
      const skillsBase = path.resolve(resolveSkillsBase(agentOpts));
      const cwd = process.cwd();
      const force = normalizedOpts.force;

      // ── skills.local/<name> branch: detect by dirName (FR-005, FR-006) ────
      // Normalise "local:<name>" → bare name for the lookup below
      const localParsed = parseLocalRef(ref);
      const bareRef = localParsed ?? ref;
      if (!ref.startsWith("file://") && (localParsed !== null || !ref.includes("/"))) {
        // Could be a local skill dirName — check skills.local/ first
        const localEntries = await scanLocalSkills(cwd);
        const localEntry = localEntries.find((e) => e.dirName === bareRef);
        if (localEntry) {
          const skillDir = path.join(cwd, localEntry.localPath);
          const installDir = path.join(skillsBase, localEntry.dirName);

          // Check if already installed (FR-005)
          if (!force) {
            const store = await readMeta(skillsBase);
            const existing = store.skills[localEntry.dirName];
            if (existing) {
              try {
                await fs.promises.access(installDir);
                if (out.isJson) {
                  out.emit({
                    requested: ref,
                    ref: localEntry.dirName,
                    name: localEntry.dirName,
                    version: localEntry.manifest.version,
                    path: installDir,
                    source: "local",
                    agent: agentName,
                    global: resolvedGlobal === true,
                    installed: false,
                    alreadyInstalled: true,
                  } satisfies DownloadResult);
                } else {
                  process.stdout.write(
                    `ℹ ${localEntry.dirName} is already installed — use --force to overwrite\n`,
                  );
                }
                return;
              } catch {
                // Install dir missing — fall through to reinstall
              }
            }
          }

          // Print "Using local version" message (FR-006)
          out.info(`Using local version of "${localEntry.dirName}" from ${localEntry.localPath}\n`);

          await installFromLocalSkillsDir({
            skillDir,
            destDir: installDir,
            skillsBase,
            dirName: localEntry.dirName,
            localPath: localEntry.localPath,
            manifest: localEntry.manifest as { name: string; version: string },
            force,
          });

          if (out.isJson) {
            out.emit({
              requested: ref,
              ref: localEntry.dirName,
              name: localEntry.dirName,
              version: localEntry.manifest.version,
              path: installDir,
              source: "local",
              agent: agentName,
              global: resolvedGlobal === true,
              installed: true,
              alreadyInstalled: false,
            } satisfies DownloadResult);
          } else {
            process.stdout.write(
              `✓ Installed ${localEntry.dirName}@${localEntry.manifest.version} → ${installDir}\n`,
            );
          }
          return;
        }
        // Not found locally — try registry (skills without author prefix)
        // Fall through to registry path; let parseRef handle the error if needed
        // Since a plain name without "/" is not a valid registry ref, show "not found" error
        out.fail(
          `Local skill "${bareRef}" not found. Expected directory: skills.local/${bareRef}/`,
          {
            code: "not_found",
          },
        );
        return;
      }

      // ── Local install branch: ref begins with "file://" ───────────────────
      if (ref.startsWith("file://")) {
        const localPath = resolveLocalPath(ref);
        const manifest = await readLocalManifest(localPath);
        const skillName = skillShortName(manifest.name);
        const installDir = path.join(skillsBase, skillName);
        const qualifiedRef = getQualifiedSkillRef(manifest);

        if (!force) {
          const installedVersion = await getInstalledVersion(skillsBase, skillName);
          if (installedVersion === manifest.version) {
            try {
              await fs.promises.access(installDir);
              // Already at same version — skip (same behaviour as registry path)
              if (out.isJson) {
                out.emit({
                  requested: ref,
                  ref: qualifiedRef,
                  name: skillName,
                  version: manifest.version,
                  path: installDir,
                  source: "file",
                  agent: agentName,
                  global: resolvedGlobal === true,
                  installed: false,
                  alreadyInstalled: true,
                } satisfies DownloadResult);
              }
              return;
            } catch {
              // Directory gone — fall through and reinstall
            }
          }
        }

        await installFromLocalPath({ localPath, installDir, skillsBase, manifest });
        if (out.isJson) {
          out.emit({
            requested: ref,
            ref: qualifiedRef,
            name: skillName,
            version: manifest.version,
            path: installDir,
            source: "file",
            agent: agentName,
            global: resolvedGlobal === true,
            installed: true,
            alreadyInstalled: false,
          } satisfies DownloadResult);
        } else {
          process.stdout.write(`✓ Installed ${qualifiedRef}@${manifest.version} → ${installDir}\n`);
        }
        return;
      }

      // ── Registry install branch ────────────────────────────────────────────
      // Check skills.local/ for conflict even for author/name refs (FR-006)
      let refName = ref;
      if (ref.includes("/")) {
        const [, namePart] = ref.split("/");
        refName = namePart.split("@")[0];
        const localEntries = await scanLocalSkills(cwd);
        const localEntry = localEntries.find((e) => e.dirName === refName);
        if (localEntry) {
          out.info(`Using local version of "${localEntry.dirName}" from ${localEntry.localPath}\n`);
          const skillDir = path.join(cwd, localEntry.localPath);
          const installDir = path.join(skillsBase, localEntry.dirName);

          if (!force) {
            const store = await readMeta(skillsBase);
            const existing = store.skills[localEntry.dirName];
            if (existing) {
              try {
                await fs.promises.access(installDir);
                if (out.isJson) {
                  out.emit({
                    requested: ref,
                    ref: localEntry.dirName,
                    name: localEntry.dirName,
                    version: localEntry.manifest.version,
                    path: installDir,
                    source: "local",
                    agent: agentName,
                    global: resolvedGlobal === true,
                    installed: false,
                    alreadyInstalled: true,
                  } satisfies DownloadResult);
                } else {
                  process.stdout.write(
                    `ℹ ${localEntry.dirName} is already installed — use --force to overwrite\n`,
                  );
                }
                return;
              } catch {
                // fall through
              }
            }
          }

          await installFromLocalSkillsDir({
            skillDir,
            destDir: installDir,
            skillsBase,
            dirName: localEntry.dirName,
            localPath: localEntry.localPath,
            manifest: localEntry.manifest as { name: string; version: string },
            force,
          });
          if (out.isJson) {
            out.emit({
              requested: ref,
              ref: localEntry.dirName,
              name: localEntry.dirName,
              version: localEntry.manifest.version,
              path: installDir,
              source: "local",
              agent: agentName,
              global: resolvedGlobal === true,
              installed: true,
              alreadyInstalled: false,
            } satisfies DownloadResult);
          } else {
            process.stdout.write(
              `✓ Installed ${localEntry.dirName}@${localEntry.manifest.version} → ${installDir}\n`,
            );
          }
          return;
        }
      }

      const skillRef = parseRef(ref);
      const config = await readConfig();
      const client = new RegistryClient(config.registry, config.token || undefined);

      const installDir = resolveSkillInstallDir(
        skillRef.author,
        skillRef.name,
        skillsBase,
        agentName,
      );
      const metaKey = resolveMetaKey(skillRef.author, skillRef.name, agentName);

      // Resolve version: use specified or fetch latest
      let resolvedVersion: string;
      if (skillRef.version) {
        resolvedVersion = skillRef.version;
      } else {
        let versions: { version: string }[];
        try {
          versions = await client.listVersions(skillRef.author, skillRef.name);
        } catch {
          // Network error — check if it's a local skill we missed (only-name ref)
          if (!skillRef.author || skillRef.author === "unknown") {
            out.fail(`Local skill "${ref}" not found. Expected directory: skills.local/${ref}/`, {
              code: "not_found",
            });
          } else {
            out.fail(`Skill "${skillRef.author}/${skillRef.name}" not found in registry.`, {
              code: "not_found",
            });
          }
          return;
        }
        if (!versions.length) {
          out.fail(`Skill "${skillRef.author}/${skillRef.name}" not found in registry.`, {
            code: "not_found",
          });
          return;
        }
        resolvedVersion = versions[0].version;
      }

      // Skip if the same version is already installed AND the directory exists (unless --force)
      if (!force) {
        const installed = (await readMeta(skillsBase)).skills[metaKey];
        if (
          installed?.version === resolvedVersion &&
          installed.ref === `${skillRef.author}/${skillRef.name}`
        ) {
          try {
            await fs.promises.access(installDir);
            if (out.isJson) {
              out.emit({
                requested: ref,
                ref: `${skillRef.author}/${skillRef.name}`,
                name: skillRef.name,
                version: resolvedVersion,
                path: installDir,
                source: "registry",
                agent: agentName,
                global: resolvedGlobal === true,
                installed: false,
                alreadyInstalled: true,
              } satisfies DownloadResult);
            }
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
        agent: normalizedOpts.agent as AgentName | undefined,
        metaKey,
      });
      if (out.isJson) {
        out.emit({
          requested: ref,
          ref: `${skillRef.author}/${skillRef.name}`,
          name: skillRef.name,
          version: resolvedVersion,
          path: installDir,
          source: "registry",
          agent: agentName,
          global: resolvedGlobal === true,
          installed: true,
          alreadyInstalled: false,
        } satisfies DownloadResult);
      } else {
        process.stdout.write(
          `✓ Installed ${skillRef.author}/${skillRef.name}@${resolvedVersion} → ${installDir}\n`,
        );
      }
    } catch (err) {
      out.fail(`Error: ${(err as Error).message}`);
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
    const brandName = await readBrandName();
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
    const entries = await buildCatalogEntries(client, resolvedSkillsBase, process.cwd());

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
      agent: selectedAgent,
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
