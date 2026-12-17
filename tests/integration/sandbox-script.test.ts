import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "vitest";

/**
 * sandbox/sandbox.sh runs on the host shell — the macOS system bash 3.2 and the
 * BSD userland for most contributors. These checks keep GNU-only tools (grep -P)
 * and bash 4-only builtins (mapfile, local -n) out of it: they made `pnpm sandbox`
 * fail before the container was ever entered.
 */
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");
const SANDBOX_SCRIPT = path.join(REPO_ROOT, "sandbox", "sandbox.sh");

describe("sandbox/sandbox.sh portability", () => {
  const script = fs.readFileSync(SANDBOX_SCRIPT, "utf8");

  it("parses as a bash script", () => {
    const result = spawnSync("bash", ["-n", SANDBOX_SCRIPT], { encoding: "utf8" });
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
  });

  it("does not rely on GNU grep -P / \\K", () => {
    expect(script).not.toMatch(/grep[^\n]*\s-[a-zA-Z]*P[a-zA-Z]*\b/);
    expect(script).not.toContain("\\K");
  });

  it("does not rely on bash 4-only builtins", () => {
    expect(script).not.toMatch(/^\s*mapfile\b/m);
    expect(script).not.toMatch(/local\s+-n\b/);
  });

  it("expands possibly-empty arrays with the bash 3.2-safe idiom", () => {
    // Under `set -u`, bash 3.2 aborts on "${arr[@]}" when arr is empty.
    expect(script).toContain('"${KIND_BUILD_ARGS[@]+"${KIND_BUILD_ARGS[@]}"}"');
    expect(script).toContain('"${KUBECONFIG_ENV[@]+"${KUBECONFIG_ENV[@]}"}"');
  });

  it("hashes through portable helpers so macOS can fall back to shasum/openssl", () => {
    expect(script).toMatch(/^hash_text\(\)/m);
    expect(script).toMatch(/^hash_file\(\)/m);
    expect(script).toMatch(/^has_sha256_tool\(\)/m);
    expect(script).toMatch(/TGZ_HASH=\$\(hash_file/);
    expect(script).toMatch(/SANDBOX_CONTEXT_HASH=\$\(cat/);
    // No inline pipe hashing and no direct file hashing outside the helper.
    expect(script).not.toMatch(/\|\s*sha256sum\b/);
    expect(script).not.toMatch(/sha256sum\s+"\$/);
  });

  it("uses mktemp templates BSD can substitute (no suffix after the Xs)", () => {
    const templates = script.match(/mktemp[^\n]*/g) ?? [];
    expect(templates.length).toBeGreaterThan(0);
    for (const template of templates) {
      expect(template).not.toMatch(/XXXXXX[^\s")]/);
    }
  });
});
