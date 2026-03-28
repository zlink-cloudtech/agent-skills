/**
 * Integration tests: brand-check detects unmapped identifiers in changed files.
 * RED phase — these tests must FAIL before implementation exists.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { useTempDir } from "../helpers/fixtures.js";
import { buildInventoryYaml } from "../helpers/brand-fixtures.js";
import { checkBrand, CheckOptions, CheckResult } from "../../scripts/brand-check.js";

const { getPath } = useTempDir();

describe("checkBrand (fail cases)", () => {
  it("detects unregistered brand-like URL pattern in scanned file", async () => {
    const dir = getPath();
    const inventoryPath = path.join(dir, "brand-inventory.yaml");
    fs.writeFileSync(
      inventoryPath,
      buildInventoryYaml([{ field: "org_name", files: ["README.md"] }]),
      "utf-8",
    );
    // This file has a GitHub URL that is NOT registered in the inventory
    const file = path.join(dir, "UNREGISTERED.md");
    fs.writeFileSync(file, "Install: github.com/zlink-cloudtech/agent-skills\n", "utf-8");

    const opts: CheckOptions = {
      inventoryPath,
      repoRoot: dir,
      filesToScan: ["UNREGISTERED.md"],
      knownOrgValues: ["zlink-cloudtech"],
    };
    const result: CheckResult = await checkBrand(opts);
    expect(result.passed).toBe(false);
    expect(result.violations.length).toBeGreaterThan(0);
    expect(result.violations[0].file).toContain("UNREGISTERED.md");
  });

  it("fails when file contains brand identifier not in any inventory entry", async () => {
    const dir = getPath();
    const inventoryPath = path.join(dir, "brand-inventory.yaml");
    // Inventory only maps org_name to README.md
    fs.writeFileSync(
      inventoryPath,
      buildInventoryYaml([{ field: "org_name", files: ["README.md"] }]),
      "utf-8",
    );
    // Scan a file that has the org name but is NOT in the inventory
    const file = path.join(dir, "other.md");
    fs.writeFileSync(file, "zlink-cloudtech is in this file\n", "utf-8");

    const result = await checkBrand({
      inventoryPath,
      repoRoot: dir,
      filesToScan: ["other.md"],
      knownOrgValues: ["zlink-cloudtech"],
    });
    expect(result.passed).toBe(false);
  });
});
