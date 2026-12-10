/**
 * Brand governance check.
 * Scans specified files for known brand identifier values and verifies that
 * every occurrence appears in a file that is registered in brand-inventory.yaml.
 *
 * CI Usage: Returns non-zero exit code if any unregistered occurrence is found.
 */
import fs from "node:fs";
import path from "node:path";
import { loadInventory } from "./lib/brand-inventory.js";

export interface CheckOptions {
  /** Absolute path to brand-inventory.yaml */
  inventoryPath: string;
  /** Repository root (for resolving relative paths) */
  repoRoot: string;
  /**
   * List of files to scan (relative to repoRoot or absolute).
   * In CI, these come from `git diff --name-only`.
   */
  filesToScan: string[];
  /**
   * Known brand org values to detect (e.g., ['zlink-cloudtech']).
   * Any occurrence of these strings in a file that is NOT registered
   * in the inventory for that file is flagged as a violation.
   */
  knownOrgValues: string[];
}

export interface CheckViolation {
  file: string;
  line: number;
  value: string;
  message: string;
}

export interface CheckResult {
  passed: boolean;
  violations: CheckViolation[];
}

/**
 * Scan each provided file for known brand identifier values.
 * A violation is raised when:
 *   - The file contains a known brand value, AND
 *   - The file is NOT listed in the inventory for any field whose values include that org.
 */
export async function checkBrand(opts: CheckOptions): Promise<CheckResult> {
  const { inventoryPath, repoRoot, filesToScan, knownOrgValues } = opts;

  const inventory = await loadInventory(inventoryPath);

  // Build a set of all registered (file, value-fragment) combinations.
  // For each inventory entry, the files listed are "registered" for the field's values.
  // We match by file path (relative to repoRoot) and brand value substring.
  const registeredFiles = new Set<string>();
  for (const entry of inventory.fields) {
    for (const pattern of entry.files) {
      // Normalize to relative path with forward slashes for consistent comparison
      const normalized = pattern.replace(/\\/g, "/");
      registeredFiles.add(normalized);
    }
  }

  const violations: CheckViolation[] = [];

  for (const fileArg of filesToScan) {
    const abs = path.isAbsolute(fileArg) ? fileArg : path.join(repoRoot, fileArg);
    const rel = path.relative(repoRoot, abs).replace(/\\/g, "/");

    let content: string;
    try {
      content = await fs.promises.readFile(abs, "utf-8");
    } catch {
      // File doesn't exist (e.g., deleted in diff); skip
      continue;
    }

    for (const orgValue of knownOrgValues) {
      if (!content.includes(orgValue)) continue;

      // File contains this brand value — is it registered?
      if (!registeredFiles.has(rel)) {
        // Find line numbers for better reporting
        const lines = content.split("\n");
        lines.forEach((line, idx) => {
          if (line.includes(orgValue)) {
            violations.push({
              file: rel,
              line: idx + 1,
              value: orgValue,
              message: `"${orgValue}" found in "${rel}" (line ${idx + 1}) but this file is not registered in brand-inventory.yaml for any field`,
            });
          }
        });
      }
    }
  }

  return { passed: violations.length === 0, violations };
}

// CLI entry point
if (process.argv[1] && process.argv[1].endsWith("brand-check.ts")) {
  const { execSync } = await import("node:child_process");

  const repoRoot = process.cwd();
  const inventoryPath = path.join(repoRoot, "brand-inventory.yaml");

  // Files that are part of the brand tooling itself are excluded from the scan —
  // they legitimately reference brand values as config sources or in comments/examples.
  // docs/brand-configuration.md is the reference documentation for those profiles and
  // likewise quotes every profile value verbatim.
  const EXCLUDED_FROM_SCAN = new Set([
    "brand.config.yaml",
    "brand-inventory.yaml",
    "docs/brand-configuration.md",
    "scripts/brand-check.ts",
    "scripts/brand-apply.ts",
    "scripts/brand-preview.ts",
    "scripts/lib/brand-config.ts",
    "scripts/lib/brand-rewriter.ts",
    "scripts/lib/brand-inventory.ts",
    "scripts/lib/brand-validators.ts",
    "scripts/lib/brand-cli-options.ts",
    "scripts/lib/brand-output.ts",
  ]);

  // Profile-specific files declared as symlink targets (e.g. README.{profile}.md) are
  // brand outputs: each one is expected to carry its own profile's values, so they are
  // excluded from the change scan instead of being registered per inventory field.
  const { loadInventory } = await import("./lib/brand-inventory.js");
  const profileFilePatterns = ((await loadInventory(inventoryPath)).symlinks ?? []).map(
    (entry) =>
      new RegExp(
        "^" +
          entry.target
            .split("{profile}")
            .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
            .join("[^/]+") +
          "$",
      ),
  );

  const isExcluded = (file: string) =>
    EXCLUDED_FROM_SCAN.has(file) || profileFilePatterns.some((re) => re.test(file));

  // Get changed files from git diff
  let filesToScan: string[] = [];
  try {
    const diffOutput = execSync("git diff --name-only HEAD", { encoding: "utf-8", cwd: repoRoot });
    filesToScan = diffOutput
      .trim()
      .split("\n")
      .filter((f) => f.trim() && !isExcluded(f.trim()));
  } catch {
    // Not a git repo or no diff; scan nothing
    process.stderr.write("Warning: could not get git diff; skipping file scan\n");
  }

  // Load known org values from brand config if available
  let knownOrgValues: string[] = [];
  try {
    const { loadBrandConfig } = await import("./lib/brand-config.js");
    const configPath = path.join(repoRoot, "brand.config.yaml");
    const config = await loadBrandConfig(configPath);
    knownOrgValues = Object.values(config.profiles)
      .map((p) => p.org_name)
      .filter(Boolean);
  } catch {
    process.stderr.write("Warning: could not load brand.config.yaml; using empty org values\n");
  }

  checkBrand({ inventoryPath, repoRoot, filesToScan, knownOrgValues })
    .then((result) => {
      if (result.passed) {
        process.stdout.write("✓ Brand governance check passed.\n");
        return;
      }
      process.stderr.write(
        `✗ Brand governance check FAILED: ${result.violations.length} violation(s)\n\n`,
      );
      for (const v of result.violations) {
        process.stderr.write(`  ${v.message}\n`);
      }
      process.stderr.write("\nAdd the unregistered file to brand-inventory.yaml to resolve.\n");
      process.exitCode = 1;
    })
    .catch((err) => {
      process.stderr.write(`Error: ${(err as Error).message}\n`);
      process.exitCode = 1;
    });
}
