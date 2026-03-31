/**
 * Shared fixture helpers for brand integration tests.
 * Provides reusable brand profile and inventory YAML factories.
 */
import fs from "node:fs";
import path from "node:path";

export interface ProfileOptions {
  orgName?: string;
  projectName?: string;
  npmScope?: string;
  npmCliPackage?: string;
  npmRegistryPackage?: string;
  npmTestsPackage?: string;
  repoUrl?: string;
  dockerImage?: string;
  helmOciRegistry?: string;
  wikiUrl?: string;
  logoUrl?: string;
  logoPath?: string;
  maintainerName?: string;
  maintainerUrl?: string;
}

/** Build a brand.config.yaml string with one or more profiles. */
export function buildBrandConfigYaml(
  active: string,
  profiles: Record<string, ProfileOptions>,
): string {
  const profileLines = Object.entries(profiles)
    .map(([name, o]) => {
      const fields = [
        `    org_name: ${o.orgName ?? "test-org"}`,
        `    project_name: ${o.projectName ?? "Test Platform"}`,
        `    npm_scope: "${o.npmScope ?? "@test-org"}"`,
        `    npm_cli_package: "${o.npmCliPackage ?? "@test-org/skillkit"}"`,
        `    npm_registry_package: "${o.npmRegistryPackage ?? "@test-org/registry"}"`,
        `    npm_tests_package: "${o.npmTestsPackage ?? "@test-org/tests"}"`,
        `    repo_url: ${o.repoUrl ?? "https://github.com/test-org/repo"}`,
        `    docker_image: ${o.dockerImage ?? "ghcr.io/test-org/registry"}`,
      ];
      if (o.helmOciRegistry) fields.push(`    helm_oci_registry: ${o.helmOciRegistry}`);
      if (o.wikiUrl) fields.push(`    wiki_url: ${o.wikiUrl}`);
      if (o.logoUrl) fields.push(`    logo_url: ${o.logoUrl}`);
      if (o.logoPath) fields.push(`    logo_path: ${o.logoPath}`);
      if (o.maintainerName) fields.push(`    maintainer_name: ${o.maintainerName}`);
      if (o.maintainerUrl) fields.push(`    maintainer_url: ${o.maintainerUrl}`);
      return `  ${name}:\n${fields.join("\n")}`;
    })
    .join("\n");
  return `active: ${active}\nprofiles:\n${profileLines}\n`;
}

/** Build a brand-inventory.yaml string. */
export function buildInventoryYaml(
  fields: Array<{ field: string; files: string[]; pattern?: string }>,
  symlinks?: Array<{ file: string; target: string }>,
): string {
  const fieldLines = fields
    .map((f) => {
      const fileList = f.files.map((file) => `      - "${file}"`).join("\n");
      const patternLine = f.pattern ? `\n    pattern: '${f.pattern}'` : "";
      return `  - field: ${f.field}\n    files:\n${fileList}${patternLine}`;
    })
    .join("\n");
  let yaml = `version: 1\nfields:\n${fieldLines}\n`;
  if (symlinks && symlinks.length > 0) {
    const symlinkLines = symlinks
      .map((s) => `  - file: "${s.file}"\n    target: "${s.target}"`)
      .join("\n");
    yaml += `symlinks:\n${symlinkLines}\n`;
  }
  return yaml;
}

/** Write brand.config.yaml and brand-inventory.yaml into dir, and return their paths. */
export function writeBrandFixtures(
  dir: string,
  active: string,
  profiles: Record<string, ProfileOptions>,
  inventoryFields: Array<{ field: string; files: string[] }>,
): { configPath: string; inventoryPath: string } {
  const configPath = path.join(dir, "brand.config.yaml");
  const inventoryPath = path.join(dir, "brand-inventory.yaml");
  fs.writeFileSync(configPath, buildBrandConfigYaml(active, profiles), "utf-8");
  fs.writeFileSync(inventoryPath, buildInventoryYaml(inventoryFields), "utf-8");
  return { configPath, inventoryPath };
}
