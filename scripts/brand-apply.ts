/**
 * Brand apply workflow.
 * Loads brand.config.yaml + brand-inventory.yaml, validates the active profile,
 * then rewrites all mapped files with the brand field values.
 *
 * Implements:
 * - FR-010 optional field fallback: blank/null optional fields are skipped (no substitution)
 * - H2 from gap analysis: covered by validateProfile
 */
import fs from "node:fs";
import path from "node:path";
import { loadBrandConfig, resolveActiveProfile } from "./lib/brand-config.js";
import { loadInventory, resolveFieldFiles } from "./lib/brand-inventory.js";
import { rewriteFile, assertSafeTarget } from "./lib/brand-rewriter.js";
import { validateProfile } from "./lib/brand-validators.js";
import type { BrandProfile } from "./lib/brand-config.js";

export interface ApplyOptions {
  /** Absolute path to brand.config.yaml */
  configPath: string;
  /** Absolute path to brand-inventory.yaml */
  inventoryPath: string;
  /** Repository root (used for resolving relative file paths + path-safety checks) */
  repoRoot: string;
  /** Override the active profile name */
  profile?: string;
  /** When true, update the `active:` field in brand.config.yaml to the applied profile */
  activate?: boolean;
  /** When true, compute diffs but do NOT write to disk */
  dryRun?: boolean;
}

export interface ApplyResult {
  /** Total files where at least one replacement was made */
  changedFiles: number;
  /** Total replacement occurrences across all files */
  totalReplacements: number;
  /** Per-file results */
  files: Array<{ file: string; replacements: number; diff?: string }>;
  /** Symlinks that were created or updated */
  symlinks?: Array<{ link: string; target: string }>;
}

/** Apply the brand profile to all mapped repository files. */
export async function applyBrand(opts: ApplyOptions): Promise<ApplyResult> {
  const {
    configPath,
    inventoryPath,
    repoRoot,
    profile: profileOverride,
    activate,
    dryRun = false,
  } = opts;

  const config = await loadBrandConfig(configPath);
  const profile = resolveActiveProfile(config, profileOverride);
  validateProfile(profile);

  const inventory = await loadInventory(inventoryPath);

  const result: ApplyResult = { changedFiles: 0, totalReplacements: 0, files: [] };

  // For each field in the profile, apply substitutions for all mapped files
  for (const [fieldName, fieldValue] of Object.entries(profile) as [
    keyof BrandProfile,
    string | undefined,
  ][]) {
    // FR-010: Skip optional fields that are blank or null
    if (!fieldValue || typeof fieldValue !== "string") continue;

    const entries = resolveFieldFiles(inventory, fieldName as string);
    for (const entry of entries) {
      for (const globPattern of entry.files) {
        // Resolve glob pattern — for simplicity use literal file paths only
        // (full glob expansion is handled by brand-rewriter integration)
        const filePath = path.isAbsolute(globPattern)
          ? globPattern
          : path.join(repoRoot, globPattern);

        // Skip files that don't exist in the workspace being tested
        try {
          await fs.promises.access(filePath);
        } catch {
          continue;
        }

        // Path-safety check
        assertSafeTarget(filePath, repoRoot);

        // Find the old value to replace by scanning other profiles or using
        // the current file content pattern. For literal substitution we need
        // to know what the CURRENT value in the file is. Since the inventory
        // uses field names (not literal values), we look for each OTHER profile's
        // value for this field and replace it with the target profile's value.
        // For the initial apply, we substitute any occurrence of NON-target
        // profile values for this field.

        // Collect all possible old values (other profile values for the same field)
        const otherValues = Object.entries(config.profiles)
          .filter(([name]) => name !== (profileOverride ?? config.active))
          .map(([, p]) => (p as BrandProfile)[fieldName as keyof BrandProfile] as string)
          .filter((v): v is string => !!v && v !== fieldValue);

        // Deduplicate
        const uniqueOldValues = [...new Set(otherValues)];

        for (const oldValue of uniqueOldValues) {
          const rewriteResult = await rewriteFile(filePath, oldValue, fieldValue, { dryRun });
          if (rewriteResult.changed) {
            result.totalReplacements += rewriteResult.replacements;
            const existing = result.files.find((f) => f.file === filePath);
            if (existing) {
              existing.replacements += rewriteResult.replacements;
            } else {
              result.changedFiles++;
              result.files.push({
                file: filePath,
                replacements: rewriteResult.replacements,
                diff: rewriteResult.diff,
              });
            }
          }
        }
      }
    }
  }

  // Process symlinks declared in inventory
  const symlinkResults: Array<{ link: string; target: string }> = [];
  if (inventory.symlinks) {
    const activeProfileName = profileOverride ?? config.active;
    for (const entry of inventory.symlinks) {
      const targetName = entry.target.replace(/\{profile\}/g, activeProfileName);
      const linkPath = path.isAbsolute(entry.file)
        ? entry.file
        : path.join(repoRoot, entry.file);
      const targetPath = path.isAbsolute(targetName) ? targetName : path.join(repoRoot, targetName);

      assertSafeTarget(linkPath, repoRoot);
      assertSafeTarget(targetPath, repoRoot);

      // Verify that the target file exists
      try {
        await fs.promises.access(targetPath);
      } catch {
        continue; // skip if the profile-specific target file does not exist
      }

      if (!dryRun) {
        // Remove existing symlink or regular file at the link path
        try {
          const stat = await fs.promises.lstat(linkPath);
          if (stat.isSymbolicLink() || stat.isFile()) {
            await fs.promises.unlink(linkPath);
          }
        } catch {
          // link doesn't exist yet — fine
        }

        // Create a relative symlink so the repo stays portable
        const relTarget = path.relative(path.dirname(linkPath), targetPath);
        await fs.promises.symlink(relTarget, linkPath);
      }

      symlinkResults.push({ link: entry.file, target: targetName });
    }
  }

  if (symlinkResults.length > 0) {
    result.symlinks = symlinkResults;
  }

  // Activate: update the `active:` field in brand.config.yaml
  if (activate && profileOverride && profileOverride !== config.active && !dryRun) {
    const raw = await fs.promises.readFile(configPath, "utf-8");
    const updated = raw.replace(/^active:\s*.+$/m, `active: ${profileOverride}`);
    await fs.promises.writeFile(configPath, updated, "utf-8");
  }

  return result;
}

// CLI entry point
if (process.argv[1] && process.argv[1].endsWith("brand-apply.ts")) {
  const { parseBrandCliOptions } = await import("./lib/brand-cli-options.js");
  const repoRoot = process.cwd();
  const configPath = path.join(repoRoot, "brand.config.yaml");
  const inventoryPath = path.join(repoRoot, "brand-inventory.yaml");

  const {
    profile: profileArg,
    activate: activateFlag,
    dryRun: dryRunFlag,
  } = parseBrandCliOptions();

  applyBrand({
    configPath,
    inventoryPath,
    repoRoot,
    profile: profileArg,
    activate: activateFlag,
    dryRun: dryRunFlag,
  })
    .then((result) => {
      if (dryRunFlag) {
        process.stdout.write(
          `📋 Dry run: ${result.changedFiles} file(s) would change, ${result.totalReplacements} replacement(s)\n`,
        );
      } else {
        process.stdout.write(
          `✓ Brand apply complete: ${result.changedFiles} file(s) changed, ${result.totalReplacements} replacement(s)\n`,
        );
      }
      for (const f of result.files) {
        process.stdout.write(`  ${f.file} (${f.replacements} replacement(s))\n`);
      }
      if (result.symlinks) {
        for (const s of result.symlinks) {
          process.stdout.write(`  🔗 ${s.link} → ${s.target}\n`);
        }
      }
    })
    .catch((err) => {
      process.stderr.write(`Error: ${(err as Error).message}\n`);
      process.exitCode = 1;
    });
}
