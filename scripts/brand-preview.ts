/**
 * Brand preview (dry-run diff) command.
 * Shows what would change without writing to disk.
 */
import path from "node:path";
import { loadBrandConfig, resolveActiveProfile, BrandProfile } from "./lib/brand-config.js";
import { loadInventory, resolveFieldFiles } from "./lib/brand-inventory.js";
import { rewriteFile, assertSafeTarget } from "./lib/brand-rewriter.js";
import { validateProfile } from "./lib/brand-validators.js";
import fs from "node:fs";

export interface PreviewOptions {
  /** Absolute path to brand.config.yaml */
  configPath: string;
  /** Absolute path to brand-inventory.yaml */
  inventoryPath: string;
  /** Repository root (for resolving relative file paths + path-safety) */
  repoRoot: string;
  /** Override the active profile name */
  profile?: string;
}

export interface PreviewResult {
  /** Number of files with planned changes */
  changedFiles: number;
  /** Total planned replacement occurrences */
  plannedChanges: number;
  /** Per-file results */
  files: Array<{ file: string; replacements: number; diff?: string }>;
  /** Symlinks that would be created or updated */
  symlinks?: Array<{ link: string; target: string }>;
}

/** Compute planned brand changes without writing to disk. */
export async function previewBrand(opts: PreviewOptions): Promise<PreviewResult> {
  const { configPath, inventoryPath, repoRoot, profile: profileOverride } = opts;

  const config = await loadBrandConfig(configPath);
  const profile = resolveActiveProfile(config, profileOverride);
  validateProfile(profile);

  const inventory = await loadInventory(inventoryPath);

  const result: PreviewResult = { changedFiles: 0, plannedChanges: 0, files: [] };

  for (const [fieldName, fieldValue] of Object.entries(profile) as [
    keyof BrandProfile,
    string | undefined,
  ][]) {
    if (!fieldValue || typeof fieldValue !== "string") continue;

    const entries = resolveFieldFiles(inventory, fieldName as string);
    for (const entry of entries) {
      for (const globPattern of entry.files) {
        const filePath = path.isAbsolute(globPattern)
          ? globPattern
          : path.join(repoRoot, globPattern);

        try {
          await fs.promises.access(filePath);
        } catch {
          continue;
        }

        assertSafeTarget(filePath, repoRoot);

        const otherValues = Object.entries(config.profiles)
          .filter(([name]) => name !== (profileOverride ?? config.active))
          .map(([, p]) => (p as BrandProfile)[fieldName as keyof BrandProfile] as string)
          .filter((v): v is string => !!v && v !== fieldValue);

        const uniqueOldValues = [...new Set(otherValues)];

        for (const oldValue of uniqueOldValues) {
          // dryRun: true — no disk writes
          const rewriteResult = await rewriteFile(filePath, oldValue, fieldValue, { dryRun: true });
          if (rewriteResult.changed) {
            result.plannedChanges += rewriteResult.replacements;
            const existing = result.files.find((f) => f.file === filePath);
            if (existing) {
              existing.replacements += rewriteResult.replacements;
              if (rewriteResult.diff)
                existing.diff = (existing.diff ?? "") + "\n" + rewriteResult.diff;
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

  // Preview symlink changes
  const symlinkResults: Array<{ link: string; target: string }> = [];
  if (inventory.symlinks) {
    const activeProfileName = profileOverride ?? config.active;
    for (const entry of inventory.symlinks) {
      const targetName = entry.target.replace(/\{profile\}/g, activeProfileName);
      const targetPath = path.isAbsolute(targetName)
        ? targetName
        : path.join(repoRoot, targetName);

      try {
        await fs.promises.access(targetPath);
      } catch {
        continue;
      }

      symlinkResults.push({ link: entry.file, target: targetName });
    }
  }

  if (symlinkResults.length > 0) {
    result.symlinks = symlinkResults;
  }

  return result;
}

// CLI entry point
if (process.argv[1] && process.argv[1].endsWith("brand-preview.ts")) {
  const repoRoot = process.cwd();
  const configPath = path.join(repoRoot, "brand.config.yaml");
  const inventoryPath = path.join(repoRoot, "brand-inventory.yaml");
  const profileArg = process.argv.find((a) => a.startsWith("--profile="))?.split("=")[1];

  previewBrand({ configPath, inventoryPath, repoRoot, profile: profileArg })
    .then((result) => {
      if (result.plannedChanges === 0 && (!result.symlinks || result.symlinks.length === 0)) {
        process.stdout.write("No changes planned.\n");
        return;
      }
      process.stdout.write(
        `📋 Preview: ${result.changedFiles} file(s) would change, ${result.plannedChanges} replacement(s)\n\n`,
      );
      for (const f of result.files) {
        process.stdout.write(`  ${f.file} (${f.replacements} replacement(s))\n`);
        if (f.diff) {
          process.stdout.write(
            f.diff
              .split("\n")
              .map((l) => `    ${l}`)
              .join("\n") + "\n",
          );
        }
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
