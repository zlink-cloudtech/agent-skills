import type { Command } from "commander";
import chalk from "chalk";
import { readConfig } from "../lib/config-file.js";
import { RegistryClient } from "../lib/registry-client.js";
import { scanLocalSkills } from "../lib/local-scanner.js";

/** skillkit list [--search <term>] */
export function registerList(program: Command): void {
  program
    .command("list")
    .description("List available skills in the registry")
    .option("--search <term>", "filter by name or tag")
    .action(async (opts: { search?: string }) => {
      const cwd = process.cwd();
      const query = opts.search?.toLowerCase();

      // Scan local skills first (always succeeds — missing dir returns [])
      const localEntries = await scanLocalSkills(cwd);

      // Fetch registry skills; fall back gracefully on network error (FR-004a)
      let registrySkills: Array<{
        name: string;
        latestVersion: string;
        downloads?: number;
        tags?: string[];
      }> = [];

      let registryError = false;
      try {
        const config = await readConfig();
        const client = new RegistryClient(config.registry, config.token || undefined);
        registrySkills = await client.listSkills(opts.search);
      } catch {
        registryError = true;
        if (localEntries.length === 0) {
          // Nothing to show at all
          process.stderr.write("[warn] registry unreachable, showing local skills only\n");
          process.stdout.write("No skills found\n");
          return;
        }
        process.stderr.write("[warn] registry unreachable, showing local skills only\n");
      }

      // Build local rows: filter by query if provided (FR-004)
      type Row = { label: string; version: string; downloads: string; badges: string };
      const localRows: Row[] = [];
      for (const entry of localEntries) {
        if (query) {
          const dirMatch = entry.dirName.toLowerCase().includes(query);
          const nameMatch = entry.manifest.name.toLowerCase().includes(query);
          const tagMatch = (entry.manifest.tags as string[] | undefined)?.some((t) =>
            t.toLowerCase().includes(query),
          );
          if (!dirMatch && !nameMatch && !tagMatch) continue;
        }
        const badges =
          chalk.cyan("[local]") +
          ((entry.manifest.draft as boolean | undefined) ? " " + chalk.yellow("[draft]") : "");
        localRows.push({
          label: entry.dirName,
          version: entry.manifest.version,
          downloads: "—",
          badges,
        });
      }

      // Build registry rows (already filtered by query via client.listSkills)
      const localDirNames = new Set(localEntries.map((e) => e.dirName));
      const registryRows: Row[] = [];
      for (const skill of registrySkills) {
        const [, name] = skill.name.split("/");
        // Deduplicate: skip registry entry if same name exists locally (FR-006)
        if (localDirNames.has(name)) continue;
        registryRows.push({
          label: skill.name,
          version: skill.latestVersion,
          downloads: skill.downloads != null ? String(skill.downloads) : "—",
          badges: "",
        });
      }

      // Sort each group alphabetically (FR-003/FR-004a)
      localRows.sort((a, b) => a.label.localeCompare(b.label));
      registryRows.sort((a, b) => a.label.localeCompare(b.label));

      const allRows = [...localRows, ...registryRows];

      if (allRows.length === 0) {
        if (!registryError) {
          process.stdout.write("No skills found\n");
        }
        return;
      }

      // Calculate column widths (strip ANSI codes from badges for width calc)
      // eslint-disable-next-line no-control-regex
      const stripAnsi = (s: string): string => s.replace(/\x1b\[[0-9;]*m/g, "");
      const fullLabels = allRows.map((r) => (r.badges ? `${r.label}  ${r.badges}` : r.label));
      const nameW = Math.max(4, ...fullLabels.map((l) => stripAnsi(l).length));
      const verW = Math.max(7, ...allRows.map((r) => r.version.length));
      const dlHeader = "DOWNLOADS";

      const header = "NAME".padEnd(nameW) + "  " + "VERSION".padEnd(verW) + "  " + dlHeader;
      const divider = "-".repeat(stripAnsi(header).length);

      process.stdout.write(header + "\n");
      process.stdout.write(divider + "\n");

      for (const row of allRows) {
        const displayName = row.badges ? `${row.label}  ${row.badges}` : row.label;
        // Pad based on visible-character width
        const visibleLen = stripAnsi(displayName).length;
        const pad = " ".repeat(Math.max(0, nameW - visibleLen));
        const line = displayName + pad + "  " + row.version.padEnd(verW) + "  " + row.downloads;
        process.stdout.write(line + "\n");
      }
    });
}
