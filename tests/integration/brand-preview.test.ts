/**
 * Integration tests: preview mode produces diffs without writes.
 * RED phase — these tests must FAIL before implementation exists.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { useTempDir } from "../helpers/fixtures.js";
import { buildBrandConfigYaml, buildInventoryYaml } from "../helpers/brand-fixtures.js";
import { previewBrand, PreviewOptions, PreviewResult } from "../../scripts/brand-preview.js";

const { getPath } = useTempDir();

function setupWorkspace(
  dir: string,
  active: string,
  profiles: Record<string, object>,
  inventoryFields: Array<{ field: string; files: string[] }>,
  fileContents: Record<string, string>,
): { configPath: string; inventoryPath: string } {
  const configPath = path.join(dir, "brand.config.yaml");
  const inventoryPath = path.join(dir, "brand-inventory.yaml");
  fs.writeFileSync(configPath, buildBrandConfigYaml(active, profiles), "utf-8");
  fs.writeFileSync(inventoryPath, buildInventoryYaml(inventoryFields), "utf-8");
  for (const [rel, content] of Object.entries(fileContents)) {
    const abs = path.join(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, "utf-8");
  }
  return { configPath, inventoryPath };
}

describe("previewBrand", () => {
  it("returns planned changes without modifying any files", async () => {
    const dir = getPath();
    const originalContent = "old-org org name here";
    const { configPath, inventoryPath } = setupWorkspace(
      dir,
      "source",
      {
        source: {
          orgName: "old-org",
          projectName: "Old Platform",
          npmCliPackage: "@old-org/skillkit",
          npmRegistryPackage: "@old-org/registry",
          npmTestsPackage: "@old-org/tests",
          repoUrl: "https://github.com/old-org/repo",
          dockerImage: "ghcr.io/old-org/registry",
        },
        acme: {
          orgName: "acme",
          projectName: "Acme Platform",
          npmCliPackage: "@acme/skillkit",
          npmRegistryPackage: "@acme/registry",
          npmTestsPackage: "@acme/tests",
          repoUrl: "https://github.com/acme/repo",
          dockerImage: "ghcr.io/acme/registry",
        },
      },
      [{ field: "org_name", files: ["README.md"] }],
      { "README.md": originalContent },
    );

    const opts: PreviewOptions = { configPath, inventoryPath, repoRoot: dir, profile: "acme" };
    const result: PreviewResult = await previewBrand(opts);

    // Should report planned changes
    expect(result.plannedChanges).toBeGreaterThan(0);
    expect(result.changedFiles).toBeGreaterThan(0);

    // File on disk must NOT be changed
    const contentAfter = fs.readFileSync(path.join(dir, "README.md"), "utf-8");
    expect(contentAfter).toBe(originalContent);
  });

  it("includes diff content for each planned change", async () => {
    const dir = getPath();
    const { configPath, inventoryPath } = setupWorkspace(
      dir,
      "source",
      {
        source: {
          orgName: "old-org",
          projectName: "Old Platform",
          npmCliPackage: "@old-org/skillkit",
          npmRegistryPackage: "@old-org/registry",
          npmTestsPackage: "@old-org/tests",
          repoUrl: "https://github.com/old-org/repo",
          dockerImage: "ghcr.io/old-org/registry",
        },
        acme: {
          orgName: "acme",
          projectName: "Acme Platform",
          npmCliPackage: "@acme/skillkit",
          npmRegistryPackage: "@acme/registry",
          npmTestsPackage: "@acme/tests",
          repoUrl: "https://github.com/acme/repo",
          dockerImage: "ghcr.io/acme/registry",
        },
      },
      [{ field: "org_name", files: ["README.md"] }],
      { "README.md": "old-org value" },
    );
    const result = await previewBrand({
      configPath,
      inventoryPath,
      repoRoot: dir,
      profile: "acme",
    });
    expect(result.files.length).toBeGreaterThan(0);
    const fileResult = result.files[0];
    expect(fileResult.diff).toBeDefined();
    expect(fileResult.diff).toContain("old-org");
    expect(fileResult.diff).toContain("acme");
  });

  it("returns zero changes when no profile values differ from file content", async () => {
    const dir = getPath();
    const { configPath, inventoryPath } = setupWorkspace(
      dir,
      "acme",
      {
        acme: {
          orgName: "acme",
          projectName: "Acme Platform",
          npmCliPackage: "@acme/skillkit",
          npmRegistryPackage: "@acme/registry",
          npmTestsPackage: "@acme/tests",
          repoUrl: "https://github.com/acme/repo",
          dockerImage: "ghcr.io/acme/registry",
        },
        beta: {
          orgName: "beta-org",
          projectName: "Beta Platform",
          npmCliPackage: "@beta-org/skillkit",
          npmRegistryPackage: "@beta-org/registry",
          npmTestsPackage: "@beta-org/tests",
          repoUrl: "https://github.com/beta-org/repo",
          dockerImage: "ghcr.io/beta-org/registry",
        },
      },
      [{ field: "org_name", files: ["README.md"] }],
      { "README.md": "no brand values at all in this file" },
    );
    const result = await previewBrand({
      configPath,
      inventoryPath,
      repoRoot: dir,
      profile: "beta",
    });
    expect(result.plannedChanges).toBe(0);
    expect(result.changedFiles).toBe(0);
  });

  it("supports --profile override in preview", async () => {
    const dir = getPath();
    const { configPath, inventoryPath } = setupWorkspace(
      dir,
      "acme",
      {
        acme: {
          orgName: "acme",
          projectName: "Acme Platform",
          npmCliPackage: "@acme/skillkit",
          npmRegistryPackage: "@acme/registry",
          npmTestsPackage: "@acme/tests",
          repoUrl: "https://github.com/acme/repo",
          dockerImage: "ghcr.io/acme/registry",
        },
        beta: {
          orgName: "beta-org",
          projectName: "Beta Platform",
          npmCliPackage: "@beta-org/skillkit",
          npmRegistryPackage: "@beta-org/registry",
          npmTestsPackage: "@beta-org/tests",
          repoUrl: "https://github.com/beta-org/repo",
          dockerImage: "ghcr.io/beta-org/registry",
        },
      },
      [{ field: "org_name", files: ["README.md"] }],
      { "README.md": "acme text" },
    );
    const result = await previewBrand({
      configPath,
      inventoryPath,
      repoRoot: dir,
      profile: "beta",
    });
    expect(result.plannedChanges).toBeGreaterThan(0);
  });
});
