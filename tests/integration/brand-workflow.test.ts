/**
 * Integration tests: cross-story brand workflow regression.
 * Verifies the full apply → preview → check pipeline works end-to-end.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { useTempDir } from "../helpers/fixtures.js";
import { buildBrandConfigYaml, buildInventoryYaml } from "../helpers/brand-fixtures.js";
import { applyBrand } from "../../scripts/brand-apply.js";
import { previewBrand } from "../../scripts/brand-preview.js";
import { checkBrand } from "../../scripts/brand-check.js";

const { getPath } = useTempDir();

const SOURCE_PROFILE = {
  orgName: "old-org",
  projectName: "Old Platform",
  npmCliPackage: "@old-org/skillkit",
  npmRegistryPackage: "@old-org/registry",
  npmTestsPackage: "@old-org/tests",
  repoUrl: "https://github.com/old-org/repo",
  dockerImage: "ghcr.io/old-org/registry",
};

const ACME_PROFILE = {
  orgName: "acme",
  projectName: "Acme Platform",
  npmCliPackage: "@acme/skillkit",
  npmRegistryPackage: "@acme/registry",
  npmTestsPackage: "@acme/tests",
  repoUrl: "https://github.com/acme/repo",
  dockerImage: "ghcr.io/acme/registry",
};

type ProfileMap = Record<string, typeof SOURCE_PROFILE>;

function setupWorkspace(
  dir: string,
  active: string,
  profiles: ProfileMap,
  fileContents: Record<string, string>,
): { configPath: string; inventoryPath: string } {
  const configPath = path.join(dir, "brand.config.yaml");
  const inventoryPath = path.join(dir, "brand-inventory.yaml");
  fs.writeFileSync(configPath, buildBrandConfigYaml(active, profiles), "utf-8");
  fs.writeFileSync(
    inventoryPath,
    buildInventoryYaml([
      { field: "org_name", files: ["README.md", "AGENTS.md"] },
      { field: "project_name", files: ["README.md"] },
    ]),
    "utf-8",
  );
  for (const [rel, content] of Object.entries(fileContents)) {
    const abs = path.join(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, "utf-8");
  }
  return { configPath, inventoryPath };
}

describe("Brand full workflow (apply → preview → check)", () => {
  it("preview shows planned changes without modifying files", async () => {
    const dir = getPath();
    const { configPath, inventoryPath } = setupWorkspace(
      dir,
      "source",
      { source: SOURCE_PROFILE, acme: ACME_PROFILE },
      { "README.md": "old-org uses Old Platform", "AGENTS.md": "old-org reference" },
    );

    const preview = await previewBrand({
      configPath,
      inventoryPath,
      repoRoot: dir,
      profile: "acme",
    });
    // Preview shows what WOULD change
    expect(preview.plannedChanges).toBeGreaterThan(0);
    // But files are NOT modified
    expect(fs.readFileSync(path.join(dir, "README.md"), "utf-8")).toContain("old-org");
    expect(fs.readFileSync(path.join(dir, "AGENTS.md"), "utf-8")).toContain("old-org");
  });

  it("apply after preview actually modifies files", async () => {
    const dir = getPath();
    const { configPath, inventoryPath } = setupWorkspace(
      dir,
      "source",
      { source: SOURCE_PROFILE, acme: ACME_PROFILE },
      { "README.md": "old-org uses Old Platform", "AGENTS.md": "old-org reference" },
    );

    // Preview first — no changes
    await previewBrand({ configPath, inventoryPath, repoRoot: dir, profile: "acme" });
    expect(fs.readFileSync(path.join(dir, "README.md"), "utf-8")).toContain("old-org");

    // Apply — files should be updated
    const result = await applyBrand({ configPath, inventoryPath, repoRoot: dir, profile: "acme" });
    expect(result.totalReplacements).toBeGreaterThan(0);
    const readme = fs.readFileSync(path.join(dir, "README.md"), "utf-8");
    expect(readme).toContain("acme");
    expect(readme).not.toContain("old-org");
    const agents = fs.readFileSync(path.join(dir, "AGENTS.md"), "utf-8");
    expect(agents).toContain("acme");
    expect(agents).not.toContain("old-org");
  });

  it("governance check passes on files registered in inventory", async () => {
    const dir = getPath();
    const { inventoryPath } = setupWorkspace(
      dir,
      "source",
      { source: SOURCE_PROFILE, acme: ACME_PROFILE },
      { "README.md": "acme org", "AGENTS.md": "acme stuff" },
    );

    const result = await checkBrand({
      inventoryPath,
      repoRoot: dir,
      filesToScan: ["README.md", "AGENTS.md"],
      knownOrgValues: ["acme"],
    });
    expect(result.passed).toBe(true);
    expect(result.violations).toHaveLength(0);
  });

  it("governance check fails if an unregistered file has a known org value", async () => {
    const dir = getPath();
    const { inventoryPath } = setupWorkspace(
      dir,
      "source",
      { source: SOURCE_PROFILE, acme: ACME_PROFILE },
      {
        "README.md": "acme content",
        "AGENTS.md": "acme content",
        "unregistered.md": "acme brand slip",
      },
    );

    const result = await checkBrand({
      inventoryPath,
      repoRoot: dir,
      filesToScan: ["README.md", "AGENTS.md", "unregistered.md"],
      knownOrgValues: ["acme"],
    });
    expect(result.passed).toBe(false);
    expect(result.violations.some((v) => v.file.includes("unregistered.md"))).toBe(true);
  });

  it("apply then check: applying a profile does not create governance violations", async () => {
    const dir = getPath();
    const { configPath, inventoryPath } = setupWorkspace(
      dir,
      "source",
      { source: SOURCE_PROFILE, acme: ACME_PROFILE },
      { "README.md": "old-org text", "AGENTS.md": "old-org reference" },
    );

    // Apply the new brand
    await applyBrand({ configPath, inventoryPath, repoRoot: dir, profile: "acme" });

    // After apply, all files that contain 'acme' are registered in the inventory → no violations
    const check = await checkBrand({
      inventoryPath,
      repoRoot: dir,
      filesToScan: ["README.md", "AGENTS.md"],
      knownOrgValues: ["acme"],
    });
    expect(check.passed).toBe(true);
  });
});
