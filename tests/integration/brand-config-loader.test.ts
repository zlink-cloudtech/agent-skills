/**
 * Integration tests: brand config loading and active-profile resolution
 * RED phase — these tests must FAIL before implementation exists.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { useTempDir } from "../helpers/fixtures.js";
import { loadBrandConfig, resolveActiveProfile } from "../../scripts/lib/brand-config.js";

const { getPath } = useTempDir();

function writeConfig(dir: string, content: string): string {
  const p = path.join(dir, "brand.config.yaml");
  fs.writeFileSync(p, content, "utf-8");
  return p;
}

describe("loadBrandConfig", () => {
  it("loads valid YAML and parses profiles", async () => {
    const dir = getPath();
    writeConfig(
      dir,
      `active: acme\nprofiles:\n  acme:\n    org_name: acme\n    project_name: Test\n    npm_scope: "@acme"\n    npm_cli_package: "@acme/skillkit"\n    npm_registry_package: "@acme/registry"\n    npm_tests_package: "@acme/tests"\n    repo_url: https://github.com/acme/repo\n    docker_image: ghcr.io/acme/registry\n`,
    );
    const config = await loadBrandConfig(path.join(dir, "brand.config.yaml"));
    expect(config.active).toBe("acme");
    expect(config.profiles["acme"].org_name).toBe("acme");
  });

  it("throws when config file is missing", async () => {
    await expect(loadBrandConfig("/non-existent/brand.config.yaml")).rejects.toThrow();
  });

  it("throws when active profile is not defined in profiles", async () => {
    const dir = getPath();
    writeConfig(
      dir,
      `active: missing\nprofiles:\n  acme:\n    org_name: acme\n    project_name: Test\n    npm_scope: "@acme"\n    npm_cli_package: "@acme/skillkit"\n    npm_registry_package: "@acme/registry"\n    npm_tests_package: "@acme/tests"\n    repo_url: https://github.com/acme/repo\n    docker_image: ghcr.io/acme/registry\n`,
    );
    await expect(loadBrandConfig(path.join(dir, "brand.config.yaml"))).rejects.toThrow(/active/i);
  });

  it("throws when no profiles are defined", async () => {
    const dir = getPath();
    writeConfig(dir, `active: acme\nprofiles: {}\n`);
    await expect(loadBrandConfig(path.join(dir, "brand.config.yaml"))).rejects.toThrow(/profile/i);
  });
});

describe("resolveActiveProfile", () => {
  it("returns active profile data given profile name override", async () => {
    const dir = getPath();
    writeConfig(
      dir,
      `active: acme\nprofiles:\n  acme:\n    org_name: acme\n    project_name: Test\n    npm_scope: "@acme"\n    npm_cli_package: "@acme/skillkit"\n    npm_registry_package: "@acme/registry"\n    npm_tests_package: "@acme/tests"\n    repo_url: https://github.com/acme/repo\n    docker_image: ghcr.io/acme/registry\n  other:\n    org_name: other-org\n    project_name: Other\n    npm_scope: "@other"\n    npm_cli_package: "@other/skillkit"\n    npm_registry_package: "@other/registry"\n    npm_tests_package: "@other/tests"\n    repo_url: https://github.com/other/repo\n    docker_image: ghcr.io/other/registry\n`,
    );
    const config = await loadBrandConfig(path.join(dir, "brand.config.yaml"));
    const profile = resolveActiveProfile(config, "other");
    expect(profile.org_name).toBe("other-org");
  });

  it("falls back to active profile when no override is given", async () => {
    const dir = getPath();
    writeConfig(
      dir,
      `active: acme\nprofiles:\n  acme:\n    org_name: acme\n    project_name: Test\n    npm_scope: "@acme"\n    npm_cli_package: "@acme/skillkit"\n    npm_registry_package: "@acme/registry"\n    npm_tests_package: "@acme/tests"\n    repo_url: https://github.com/acme/repo\n    docker_image: ghcr.io/acme/registry\n`,
    );
    const config = await loadBrandConfig(path.join(dir, "brand.config.yaml"));
    const profile = resolveActiveProfile(config);
    expect(profile.org_name).toBe("acme");
  });

  it("throws when override profile name does not exist", async () => {
    const dir = getPath();
    writeConfig(
      dir,
      `active: acme\nprofiles:\n  acme:\n    org_name: acme\n    project_name: Test\n    npm_scope: "@acme"\n    npm_cli_package: "@acme/skillkit"\n    npm_registry_package: "@acme/registry"\n    npm_tests_package: "@acme/tests"\n    repo_url: https://github.com/acme/repo\n    docker_image: ghcr.io/acme/registry\n`,
    );
    const config = await loadBrandConfig(path.join(dir, "brand.config.yaml"));
    expect(() => resolveActiveProfile(config, "nonexistent")).toThrow(/profile/i);
  });
});
