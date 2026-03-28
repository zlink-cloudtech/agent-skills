/**
 * Integration tests: profile A→B switching and scoped file mutations.
 * RED phase — these tests must FAIL before implementation exists.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { useTempDir } from "../helpers/fixtures.js";
import { buildBrandConfigYaml, buildInventoryYaml } from "../helpers/brand-fixtures.js";
import { applyBrand } from "../../scripts/brand-apply.js";
import { previewBrand } from "../../scripts/brand-preview.js";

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

const TWO_PROFILES = {
  profileA: {
    orgName: "profile-a",
    projectName: "Platform A",
    npmCliPackage: "@profile-a/skillkit",
    npmRegistryPackage: "@profile-a/registry",
    npmTestsPackage: "@profile-a/tests",
    repoUrl: "https://github.com/profile-a/repo",
    dockerImage: "ghcr.io/profile-a/registry",
  },
  profileB: {
    orgName: "profile-b",
    projectName: "Platform B",
    npmCliPackage: "@profile-b/skillkit",
    npmRegistryPackage: "@profile-b/registry",
    npmTestsPackage: "@profile-b/tests",
    repoUrl: "https://github.com/profile-b/repo",
    dockerImage: "ghcr.io/profile-b/registry",
  },
};

describe("profile A→B switching", () => {
  it("replaces A values with B values after switch", async () => {
    const dir = getPath();
    const { configPath, inventoryPath } = setupWorkspace(
      dir,
      "profileA",
      TWO_PROFILES,
      [{ field: "org_name", files: ["README.md"] }],
      { "README.md": "profile-a is the org" },
    );
    await applyBrand({
      configPath,
      inventoryPath,
      repoRoot: dir,
      profile: "profileB",
      activate: true,
    });
    const content = fs.readFileSync(path.join(dir, "README.md"), "utf-8");
    expect(content).toContain("profile-b");
    expect(content).not.toContain("profile-a");
  });

  it("only changes mapped files (scoped mutations)", async () => {
    const dir = getPath();
    const { configPath, inventoryPath } = setupWorkspace(
      dir,
      "profileA",
      TWO_PROFILES,
      [{ field: "org_name", files: ["mapped.md"] }], // ONLY mapped.md is in inventory
      {
        "mapped.md": "profile-a value here",
        "unmapped.md": "profile-a value here", // NOT in inventory
      },
    );
    await applyBrand({ configPath, inventoryPath, repoRoot: dir, profile: "profileB" });
    const mapped = fs.readFileSync(path.join(dir, "mapped.md"), "utf-8");
    const unmapped = fs.readFileSync(path.join(dir, "unmapped.md"), "utf-8");
    expect(mapped).toContain("profile-b");
    expect(unmapped).toContain("profile-a"); // untouched
  });

  it("preview before apply shows correct changes and no writes", async () => {
    const dir = getPath();
    const originalContent = "profile-a value in README";
    const { configPath, inventoryPath } = setupWorkspace(
      dir,
      "profileA",
      TWO_PROFILES,
      [{ field: "org_name", files: ["README.md"] }],
      { "README.md": originalContent },
    );

    // Preview should show changes
    const preview = await previewBrand({
      configPath,
      inventoryPath,
      repoRoot: dir,
      profile: "profileB",
    });
    expect(preview.plannedChanges).toBeGreaterThan(0);

    // File unchanged after preview
    const afterPreview = fs.readFileSync(path.join(dir, "README.md"), "utf-8");
    expect(afterPreview).toBe(originalContent);

    // Apply and verify change
    await applyBrand({ configPath, inventoryPath, repoRoot: dir, profile: "profileB" });
    const afterApply = fs.readFileSync(path.join(dir, "README.md"), "utf-8");
    expect(afterApply).toContain("profile-b");
  });

  it("switch back from B to A replaces B values with A values", async () => {
    const dir = getPath();
    const { configPath, inventoryPath } = setupWorkspace(
      dir,
      "profileA",
      TWO_PROFILES,
      [{ field: "org_name", files: ["README.md"] }],
      { "README.md": "profile-a is the org" },
    );
    // Apply B
    await applyBrand({
      configPath,
      inventoryPath,
      repoRoot: dir,
      profile: "profileB",
      activate: true,
    });
    let content = fs.readFileSync(path.join(dir, "README.md"), "utf-8");
    expect(content).toContain("profile-b");

    // Switch back to A
    await applyBrand({
      configPath,
      inventoryPath,
      repoRoot: dir,
      profile: "profileA",
      activate: true,
    });
    content = fs.readFileSync(path.join(dir, "README.md"), "utf-8");
    expect(content).toContain("profile-a");
    expect(content).not.toContain("profile-b");
  });
});
