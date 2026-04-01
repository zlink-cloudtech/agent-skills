/**
 * Brand active command.
 * Sets the active profile in brand.config.yaml and applies it.
 *
 * Usage:
 *   pnpm brand:active <profile>   — activate and apply a named profile
 *   pnpm brand:active             — list available profiles
 */
import fs from "node:fs";
import path from "node:path";
import { loadBrandConfig } from "./lib/brand-config.js";
import { applyBrand } from "./brand-apply.js";

const repoRoot = process.cwd();
const configPath = path.join(repoRoot, "brand.config.yaml");
const inventoryPath = path.join(repoRoot, "brand-inventory.yaml");

async function run(): Promise<void> {
  const config = await loadBrandConfig(configPath);
  const profileArg = process.argv[2];

  if (!profileArg) {
    const profiles = Object.keys(config.profiles);
    process.stdout.write("Available profiles:\n");
    for (const p of profiles) {
      const marker = p === config.active ? " (active)" : "";
      process.stdout.write(`  ${p}${marker}\n`);
    }
    process.stdout.write("\nUsage: pnpm brand:active <profile>\n");
    return;
  }

  if (!(profileArg in config.profiles)) {
    const available = Object.keys(config.profiles).join(", ");
    throw new Error(`Profile "${profileArg}" not found. Available: ${available}`);
  }

  if (profileArg !== config.active) {
    const raw = await fs.promises.readFile(configPath, "utf-8");
    const updated = raw.replace(/^active:\s*.+$/m, `active: ${profileArg}`);
    await fs.promises.writeFile(configPath, updated, "utf-8");
    process.stdout.write(`Activated profile: ${profileArg}\n`);
  }

  const result = await applyBrand({ configPath, inventoryPath, repoRoot, profile: profileArg });

  if (result.changedFiles === 0 && (!result.symlinks || result.symlinks.length === 0)) {
    process.stdout.write("✓ Brand applied: no changes (already up to date)\n");
    return;
  }

  process.stdout.write(
    `✓ Brand applied: ${result.changedFiles} file(s) changed, ${result.totalReplacements} replacement(s)\n`,
  );
  for (const f of result.files) {
    process.stdout.write(`  ${f.file} (${f.replacements} replacement(s))\n`);
  }
  if (result.symlinks) {
    for (const s of result.symlinks) {
      process.stdout.write(`  🔗 ${s.link} → ${s.target}\n`);
    }
  }
}

run().catch((err: unknown) => {
  process.stderr.write(`Error: ${(err as Error).message}\n`);
  process.exitCode = 1;
});
