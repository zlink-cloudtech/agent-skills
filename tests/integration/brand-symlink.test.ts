/**
 * Integration tests: README.md symlink switching per brand profile.
 *
 * Validates that `brand:apply` creates / updates a symlink from README.md
 * to the profile-specific variant (e.g. README.md.profileA) and that
 * switching profiles updates the symlink target.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { useTempDir } from "../helpers/fixtures.js";
import { buildBrandConfigYaml, buildInventoryYaml } from "../helpers/brand-fixtures.js";
import { applyBrand } from "../../scripts/brand-apply.js";
import { previewBrand } from "../../scripts/brand-preview.js";

const { getPath } = useTempDir();

const TWO_PROFILES = {
  profileA: { orgName: "profile-a", projectName: "Platform A" },
  profileB: { orgName: "profile-b", projectName: "Platform B" },
};

function setupSymlinkWorkspace(
  dir: string,
  active: string,
  profiles: Record<string, object>,
  readmeContents: Record<string, string>,
): { configPath: string; inventoryPath: string } {
  const configPath = path.join(dir, "brand.config.yaml");
  const inventoryPath = path.join(dir, "brand-inventory.yaml");
  fs.writeFileSync(configPath, buildBrandConfigYaml(active, profiles), "utf-8");
  fs.writeFileSync(
    inventoryPath,
    buildInventoryYaml(
      [{ field: "org_name", files: ["other.md"] }],
      [{ file: "README.md", target: "README.md.{profile}" }],
    ),
    "utf-8",
  );
  // Write profile-specific README variants
  for (const [name, content] of Object.entries(readmeContents)) {
    fs.writeFileSync(path.join(dir, name), content, "utf-8");
  }
  // Write a dummy mapped file so inventory fields section is valid
  fs.writeFileSync(path.join(dir, "other.md"), "profile-a content", "utf-8");
  return { configPath, inventoryPath };
}

describe("brand symlink — README.md profile switching", () => {
  it("creates a symlink from README.md to the active profile README", async () => {
    const dir = getPath();
    const { configPath, inventoryPath } = setupSymlinkWorkspace(dir, "profileA", TWO_PROFILES, {
      "README.md.profileA": "# Platform A README",
      "README.md.profileB": "# Platform B README",
    });

    await applyBrand({ configPath, inventoryPath, repoRoot: dir, profile: "profileA" });

    const linkPath = path.join(dir, "README.md");
    const stat = await fs.promises.lstat(linkPath);
    expect(stat.isSymbolicLink()).toBe(true);

    const target = await fs.promises.readlink(linkPath);
    expect(target).toBe("README.md.profileA");

    const content = fs.readFileSync(linkPath, "utf-8");
    expect(content).toBe("# Platform A README");
  });

  it("switches symlink target when applying a different profile", async () => {
    const dir = getPath();
    const { configPath, inventoryPath } = setupSymlinkWorkspace(dir, "profileA", TWO_PROFILES, {
      "README.md.profileA": "# Platform A README",
      "README.md.profileB": "# Platform B README",
    });

    // Apply profile A
    await applyBrand({ configPath, inventoryPath, repoRoot: dir, profile: "profileA" });
    let content = fs.readFileSync(path.join(dir, "README.md"), "utf-8");
    expect(content).toBe("# Platform A README");

    // Switch to profile B
    await applyBrand({
      configPath,
      inventoryPath,
      repoRoot: dir,
      profile: "profileB",
      activate: true,
    });
    content = fs.readFileSync(path.join(dir, "README.md"), "utf-8");
    expect(content).toBe("# Platform B README");

    const target = await fs.promises.readlink(path.join(dir, "README.md"));
    expect(target).toBe("README.md.profileB");
  });

  it("replaces an existing regular file with a symlink", async () => {
    const dir = getPath();
    const { configPath, inventoryPath } = setupSymlinkWorkspace(dir, "profileA", TWO_PROFILES, {
      "README.md.profileA": "# Platform A README",
      "README.md.profileB": "# Platform B README",
    });

    // Write a regular file at README.md (simulating migration from non-symlink)
    fs.writeFileSync(path.join(dir, "README.md"), "old regular file", "utf-8");

    await applyBrand({ configPath, inventoryPath, repoRoot: dir, profile: "profileA" });

    const stat = await fs.promises.lstat(path.join(dir, "README.md"));
    expect(stat.isSymbolicLink()).toBe(true);
    const content = fs.readFileSync(path.join(dir, "README.md"), "utf-8");
    expect(content).toBe("# Platform A README");
  });

  it("skips symlink when target file does not exist", async () => {
    const dir = getPath();
    const { configPath, inventoryPath } = setupSymlinkWorkspace(dir, "profileA", TWO_PROFILES, {
      "README.md.profileA": "# Platform A README",
      // NOTE: no README.md.profileB — missing on purpose
    });

    const result = await applyBrand({
      configPath,
      inventoryPath,
      repoRoot: dir,
      profile: "profileB",
    });

    // Symlink should not have been created for the missing target
    expect(result.symlinks ?? []).toHaveLength(0);
    expect(fs.existsSync(path.join(dir, "README.md"))).toBe(false);
  });

  it("reports symlinks in ApplyResult", async () => {
    const dir = getPath();
    const { configPath, inventoryPath } = setupSymlinkWorkspace(dir, "profileA", TWO_PROFILES, {
      "README.md.profileA": "# A",
      "README.md.profileB": "# B",
    });

    const result = await applyBrand({
      configPath,
      inventoryPath,
      repoRoot: dir,
      profile: "profileA",
    });

    expect(result.symlinks).toBeDefined();
    expect(result.symlinks).toHaveLength(1);
    expect(result.symlinks![0].link).toBe("README.md");
    expect(result.symlinks![0].target).toBe("README.md.profileA");
  });

  it("dry-run does NOT create a symlink", async () => {
    const dir = getPath();
    const { configPath, inventoryPath } = setupSymlinkWorkspace(dir, "profileA", TWO_PROFILES, {
      "README.md.profileA": "# A",
    });

    const result = await applyBrand({
      configPath,
      inventoryPath,
      repoRoot: dir,
      profile: "profileA",
      dryRun: true,
    });

    expect(result.symlinks).toHaveLength(1);
    // Symlink should NOT actually exist on disk
    expect(fs.existsSync(path.join(dir, "README.md"))).toBe(false);
  });

  it("preview reports planned symlink changes", async () => {
    const dir = getPath();
    const { configPath, inventoryPath } = setupSymlinkWorkspace(dir, "profileA", TWO_PROFILES, {
      "README.md.profileA": "# A",
    });

    const result = await previewBrand({
      configPath,
      inventoryPath,
      repoRoot: dir,
      profile: "profileA",
    });

    expect(result.symlinks).toBeDefined();
    expect(result.symlinks).toHaveLength(1);
    expect(result.symlinks![0].link).toBe("README.md");
    expect(result.symlinks![0].target).toBe("README.md.profileA");
  });
});
