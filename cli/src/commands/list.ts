import type { Command } from "commander";
import chalk from "chalk";
import { readConfig } from "../lib/config-file.js";
import { RegistryClient } from "../lib/registry-client.js";
import { scanLocalSkills } from "../lib/local-scanner.js";
import { addOutputFormatOption, Output } from "../lib/output.js";

/** A single row in `skillkit list` output (shared by text and JSON renderers). */
interface ListRow {
  name: string;
  version: string;
  source: "local" | "registry";
  draft: boolean;
  downloads: number | null;
  localPath?: string;
}

/** skillkit list [--search <term>] [--output-format text|json] */
export function registerList(program: Command): void {
  const command = program
    .command("list")
    .description("List available skills in the registry")
    .option("--search <term>", "filter by name or tag");
  addOutputFormatOption(command);

  command.action(async (opts: { search?: string }, cmd: Command) => {
    const out = new Output(cmd, "list");
    try {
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
        out.warn("[warn] registry unreachable, showing local skills only\n");
        // Nothing local to show either: text mode reports it here, JSON mode
        // reports it through the empty `skills` array below.
        if (localEntries.length === 0 && !out.isJson) {
          process.stdout.write("No skills found\n");
          return;
        }
      }

      // Build local rows: filter by query if provided (FR-004)
      const localRows: ListRow[] = [];
      for (const entry of localEntries) {
        if (query) {
          const dirMatch = entry.dirName.toLowerCase().includes(query);
          const nameMatch = entry.manifest.name.toLowerCase().includes(query);
          const tagMatch = (entry.manifest.tags as string[] | undefined)?.some((t) =>
            t.toLowerCase().includes(query),
          );
          if (!dirMatch && !nameMatch && !tagMatch) continue;
        }
        localRows.push({
          name: entry.dirName,
          version: entry.manifest.version,
          source: "local",
          draft: entry.manifest.draft === true,
          downloads: null,
          localPath: entry.localPath,
        });
      }

      // Build registry rows (already filtered by query via client.listSkills)
      const localDirNames = new Set(localEntries.map((e) => e.dirName));
      const registryRows: ListRow[] = [];
      for (const skill of registrySkills) {
        const [, name] = skill.name.split("/");
        // Deduplicate: skip registry entry if same name exists locally (FR-006)
        if (localDirNames.has(name)) continue;
        registryRows.push({
          name: skill.name,
          version: skill.latestVersion,
          source: "registry",
          draft: false,
          downloads: skill.downloads ?? null,
        });
      }

      // Sort each group alphabetically (FR-003/FR-004a)
      localRows.sort((a, b) => a.name.localeCompare(b.name));
      registryRows.sort((a, b) => a.name.localeCompare(b.name));

      const allRows = [...localRows, ...registryRows];

      if (out.isJson) {
        out.emit({ skills: allRows, registryError });
        return;
      }

      if (allRows.length === 0) {
        if (!registryError) {
          process.stdout.write("No skills found\n");
        }
        return;
      }

      // Calculate column widths (strip ANSI codes from badges for width calc)
      // eslint-disable-next-line no-control-regex
      const stripAnsi = (s: string): string => s.replace(/\x1b\[[0-9;]*m/g, "");
      const badgesFor = (row: ListRow): string =>
        row.source === "local"
          ? chalk.cyan("[local]") + (row.draft ? " " + chalk.yellow("[draft]") : "")
          : "";
      const fullLabels = allRows.map((r) => {
        const badges = badgesFor(r);
        return badges ? `${r.name}  ${badges}` : r.name;
      });
      const nameW = Math.max(4, ...fullLabels.map((l) => stripAnsi(l).length));
      const verW = Math.max(7, ...allRows.map((r) => r.version.length));
      const dlHeader = "DOWNLOADS";

      const header = "NAME".padEnd(nameW) + "  " + "VERSION".padEnd(verW) + "  " + dlHeader;
      const divider = "-".repeat(stripAnsi(header).length);

      process.stdout.write(header + "\n");
      process.stdout.write(divider + "\n");

      for (const row of allRows) {
        const badges = badgesFor(row);
        const displayName = badges ? `${row.name}  ${badges}` : row.name;
        // Pad based on visible-character width
        const visibleLen = stripAnsi(displayName).length;
        const pad = " ".repeat(Math.max(0, nameW - visibleLen));
        const downloads = row.downloads == null ? "—" : String(row.downloads);
        const line = displayName + pad + "  " + row.version.padEnd(verW) + "  " + downloads;
        process.stdout.write(line + "\n");
      }
    } catch (err) {
      out.fail(`Error: ${(err as Error).message}`);
    }
  });
}
