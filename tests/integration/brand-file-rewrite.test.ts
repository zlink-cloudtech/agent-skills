/**
 * Integration tests: safe file rewrite / rollback behavior
 * RED phase — these tests must FAIL before implementation exists.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { useTempDir } from "../helpers/fixtures.js";
import {
  rewriteFile,
  RewriteResult,
  assertSafeTarget,
  REPO_ROOT,
} from "../../scripts/lib/brand-rewriter.js";

const { getPath } = useTempDir();

describe("rewriteFile", () => {
  it("replaces a literal value in a file", async () => {
    const dir = getPath();
    const file = path.join(dir, "test.txt");
    fs.writeFileSync(file, "old-org is great\nold-org everywhere", "utf-8");
    const result = await rewriteFile(file, "old-org", "new-org", { dryRun: false });
    expect(result.changed).toBe(true);
    expect(result.replacements).toBeGreaterThan(0);
    const content = fs.readFileSync(file, "utf-8");
    expect(content).toBe("new-org is great\nnew-org everywhere");
  });

  it("returns changed=false when value is not present", async () => {
    const dir = getPath();
    const file = path.join(dir, "test.txt");
    fs.writeFileSync(file, "nothing to replace here", "utf-8");
    const result = await rewriteFile(file, "old-org", "new-org", { dryRun: false });
    expect(result.changed).toBe(false);
    expect(result.replacements).toBe(0);
  });

  it("does NOT write to disk in dry-run mode", async () => {
    const dir = getPath();
    const file = path.join(dir, "test.txt");
    const original = "old-org present here";
    fs.writeFileSync(file, original, "utf-8");
    const result = await rewriteFile(file, "old-org", "new-org", { dryRun: true });
    expect(result.changed).toBe(true);
    const contents = fs.readFileSync(file, "utf-8");
    expect(contents).toBe(original); // unchanged on disk
  });

  it("assertSafeTarget throws for paths outside the repo root", () => {
    const outsidePath = "/tmp/some-file.txt";
    expect(() => assertSafeTarget(outsidePath)).toThrow(/path safety/i);
  });

  it("assertSafeTarget does not throw for paths inside the repo root", () => {
    const insidePath = path.join(REPO_ROOT, "README.md");
    expect(() => assertSafeTarget(insidePath)).not.toThrow();
  });

  it("returns a diff summary when replacement occurs", async () => {
    const dir = getPath();
    const file = path.join(dir, "test.txt");
    fs.writeFileSync(file, "line with old-org here", "utf-8");
    const result: RewriteResult = await rewriteFile(file, "old-org", "new-org", {
      dryRun: false,
    });
    expect(result.diff).toBeDefined();
    expect(result.diff).toContain("old-org");
    expect(result.diff).toContain("new-org");
  });
});
