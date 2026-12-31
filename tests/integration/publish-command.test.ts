import path from "node:path";
import fs from "node:fs";
import * as yaml from "js-yaml";
import readline from "node:readline";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { Command } from "commander";
import { registerPublish } from "../../cli/src/commands/publish.js";
import { startMockServer } from "../helpers/mock-server.js";
import { useTempDir, MOCK_SKILL_DIR } from "../helpers/fixtures.js";
import * as configLib from "../../cli/src/lib/config-file.js";
import { packSkill } from "../../cli/src/lib/packager.js";

function parseSkillMd(content: string): { frontmatter: Record<string, unknown>; body: string } {
  const match = content.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!match) {
    throw new Error("SKILL.md has no valid YAML frontmatter block");
  }

  return {
    frontmatter: (yaml.load(match[1]) as Record<string, unknown> | null) ?? {},
    body: match[2],
  };
}

function renderSkillMd(frontmatter: Record<string, unknown>, body: string): string {
  return `---\n${yaml.dump(frontmatter, { lineWidth: -1 }).trimEnd()}\n---\n${body}`;
}

const TOP_LEVEL_KEYS = new Set(["name", "description", "license"]);

/** Return the manifest's `metadata` mapping, creating it when absent. */
function metadataOf(frontmatter: Record<string, unknown>): Record<string, unknown> {
  const current = frontmatter.metadata;
  if (current && typeof current === "object" && !Array.isArray(current)) {
    return current as Record<string, unknown>;
  }
  const created: Record<string, unknown> = {};
  frontmatter.metadata = created;
  return created;
}

async function createUploadFixture(
  baseDir: string,
  overrides: Record<string, unknown>,
  omit: string[] = [],
): Promise<string> {
  const skillDir = path.join(baseDir, `upload-fixture-${Math.random().toString(16).slice(2)}`);
  await fs.promises.cp(MOCK_SKILL_DIR, skillDir, { recursive: true });

  const manifestPath = path.join(skillDir, "SKILL.md");
  const raw = await fs.promises.readFile(manifestPath, "utf8");
  const { frontmatter, body } = parseSkillMd(raw);
  const metadata = metadataOf(frontmatter);

  for (const key of omit) {
    if (TOP_LEVEL_KEYS.has(key)) delete frontmatter[key];
    else delete metadata[key];
  }

  for (const [key, value] of Object.entries(overrides)) {
    if (key === "metadata") continue;
    if (value === undefined) {
      if (TOP_LEVEL_KEYS.has(key)) delete frontmatter[key];
      else delete metadata[key];
      continue;
    }
    if (TOP_LEVEL_KEYS.has(key)) frontmatter[key] = value;
    else metadata[key] = value;
  }

  if (overrides.metadata !== undefined) {
    frontmatter.metadata = overrides.metadata;
  }

  await fs.promises.writeFile(manifestPath, renderSkillMd(frontmatter, body), "utf8");

  return skillDir;
}

async function createDefaultUploadFixture(baseDir: string): Promise<string> {
  return createUploadFixture(baseDir, {
    name: "mock-skill",
    organization: "anthropics",
    author: "anthropics",
  });
}

async function createPackageFixture(
  skillDir: string,
  extension: ".skill" | ".tgz",
): Promise<string> {
  return packSkill(skillDir, { extension });
}

/**
 * User Story 3 — Publish a skill to the registry
 * Acceptance Criteria: spec-init.md User Story 3 (AC 1–5)
 */
describe("skillkit publish", () => {
  const { getPath } = useTempDir();

  let server: { baseUrl: string; close: () => Promise<void> };
  let envBackup: NodeJS.ProcessEnv;
  let storageDir: string;

  beforeEach(async () => {
    envBackup = { ...process.env };

    const tmpDir = getPath();
    storageDir = path.join(tmpDir, "storage");

    process.env.SKILLREG_STORAGE_DIR = storageDir;
    process.env.SKILLREG_TOKEN = "***";
    server = await startMockServer();
    process.env.SKILLKIT_REGISTRY = server.baseUrl;
    process.env.SKILLKIT_TOKEN = "***";
  });

  afterEach(async () => {
    await server?.close();
    for (const key of Object.keys(process.env)) {
      if (!(key in envBackup)) delete process.env[key];
    }
    Object.assign(process.env, envBackup);
    process.exitCode = undefined;
    vi.restoreAllMocks();
  });

  async function runPublish(args: string[]): Promise<void> {
    const program = new Command().exitOverride();
    registerPublish(program);
    await program.parseAsync(["node", "skillkit", ...args]);
  }

  it("AC1: packages and publishes skill when valid token is configured", async () => {
    const skillDir = await createDefaultUploadFixture(getPath());
    await runPublish(["publish", skillDir]);
    expect(process.exitCode).toBeUndefined();
    const skillJsonPath = path.join(storageDir, "anthropics", "mock-skill", "0.1.0", "SKILL.md");
    await expect(fs.promises.access(skillJsonPath)).resolves.toBeUndefined();
  });

  it("AC2: published skill is downloadable by other users", async () => {
    const skillDir = await createDefaultUploadFixture(getPath());
    await runPublish(["publish", skillDir]);

    // Verify the skill appears in the list
    const listRes = await fetch(`${server.baseUrl}/skills`);
    expect(listRes.ok).toBe(true);
    const skills = (await listRes.json()) as Array<{ name: string }>;
    expect(skills.some((s) => s.name === "anthropics/mock-skill")).toBe(true);

    // Verify the tarball can be downloaded
    const downloadRes = await fetch(
      `${server.baseUrl}/skills/anthropics/mock-skill/0.1.0/download`,
    );
    expect(downloadRes.ok).toBe(true);
    const contentType = downloadRes.headers.get("content-type") ?? "";
    expect(contentType).toMatch(/gzip|octet-stream/);
    expect(downloadRes.headers.get("content-disposition") ?? "").toContain("skill.skill");
  });

  it("publishes a prebuilt .skill package", async () => {
    const skillDir = await createDefaultUploadFixture(getPath());
    const packagePath = await createPackageFixture(skillDir, ".skill");

    await runPublish(["publish", packagePath]);

    expect(process.exitCode).toBeUndefined();
    const skillMdPath = path.join(storageDir, "anthropics", "mock-skill", "0.1.0", "SKILL.md");
    await expect(fs.promises.access(skillMdPath)).resolves.toBeUndefined();
  });

  it("publishes a legacy .tgz package", async () => {
    const skillDir = await createDefaultUploadFixture(getPath());
    const packagePath = await createPackageFixture(skillDir, ".tgz");

    await runPublish(["publish", packagePath]);

    expect(process.exitCode).toBeUndefined();
    const skillMdPath = path.join(storageDir, "anthropics", "mock-skill", "0.1.0", "SKILL.md");
    await expect(fs.promises.access(skillMdPath)).resolves.toBeUndefined();
  });

  it("stores plain manifest names under organization-qualified refs", async () => {
    const skillDir = await createUploadFixture(getPath(), {
      name: "mock-skill",
      organization: "anthropics",
      author: "test-author",
    });

    await runPublish(["publish", skillDir]);

    const skillJsonPath = path.join(storageDir, "anthropics", "mock-skill", "0.1.0", "SKILL.md");
    await expect(fs.promises.access(skillJsonPath)).resolves.toBeUndefined();

    const storedSkillMd = await fs.promises.readFile(skillJsonPath, "utf8");
    const stored = parseSkillMd(storedSkillMd).frontmatter;
    const storedMetadata = stored.metadata as Record<string, unknown>;
    expect(stored.name).toBe("mock-skill");
    expect(storedMetadata.organization).toBe("anthropics");
    expect(storedMetadata.author).toBe("test-author");

    const listRes = await fetch(`${server.baseUrl}/skills`);
    const skills = (await listRes.json()) as Array<{ name: string }>;
    expect(skills.some((s) => s.name === "anthropics/mock-skill")).toBe(true);

    const downloadRes = await fetch(
      `${server.baseUrl}/skills/anthropics/mock-skill/0.1.0/download`,
    );
    expect(downloadRes.ok).toBe(true);
  });

  it("falls back to author when organization is absent", async () => {
    const skillDir = await createUploadFixture(getPath(), {
      name: "mock-skill",
      author: "anthropics",
      organization: undefined,
    });

    await runPublish(["publish", skillDir]);

    const skillJsonPath = path.join(storageDir, "anthropics", "mock-skill", "0.1.0", "SKILL.md");
    await expect(fs.promises.access(skillJsonPath)).resolves.toBeUndefined();
  });

  it("rejects a manifest that omits the required homepage field", async () => {
    const skillDir = await createUploadFixture(
      getPath(),
      { name: "mock-skill", organization: "anthropics", author: "anthropics" },
      ["homepage"],
    );

    let stderrOutput = "";
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk: unknown) => {
      stderrOutput += String(chunk);
      return true;
    });
    try {
      await runPublish(["publish", skillDir]);
    } finally {
      stderrSpy.mockRestore();
    }

    expect(process.exitCode).toBe(1);
    expect(stderrOutput).toMatch(/missing required field: homepage/i);

    const listRes = await fetch(`${server.baseUrl}/skills`);
    const skills = (await listRes.json()) as Array<{ name: string }>;
    expect(skills.some((s) => s.name === "anthropics/mock-skill")).toBe(false);
  });

  it("rejects a homepage that is not an http(s) URL", async () => {
    const skillDir = await createUploadFixture(getPath(), {
      name: "mock-skill",
      homepage: "ftp://example.com/mock-skill",
    });

    let stderrOutput = "";
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk: unknown) => {
      stderrOutput += String(chunk);
      return true;
    });
    try {
      await runPublish(["publish", skillDir]);
    } finally {
      stderrSpy.mockRestore();
    }

    expect(process.exitCode).toBe(1);
    expect(stderrOutput).toMatch(/homepage.*valid http\(s\) URL/i);
  });

  it("stores homepage in the registry manifest and serves it from list/show", async () => {
    const skillDir = await createDefaultUploadFixture(getPath());
    await runPublish(["publish", skillDir]);
    expect(process.exitCode).toBeUndefined();

    const storedSkillMd = await fs.promises.readFile(
      path.join(storageDir, "anthropics", "mock-skill", "0.1.0", "SKILL.md"),
      "utf8",
    );
    const storedFrontmatter = parseSkillMd(storedSkillMd).frontmatter;
    const storedMetadata = storedFrontmatter.metadata as Record<string, unknown>;
    expect(storedMetadata.homepage).toBe("https://example.com/mock-skill");

    const versionRes = await fetch(`${server.baseUrl}/skills/anthropics/mock-skill/0.1.0`);
    expect(versionRes.ok).toBe(true);
    const versionMeta = (await versionRes.json()) as { homepage?: string };
    expect(versionMeta.homepage).toBe("https://example.com/mock-skill");

    const listRes = await fetch(`${server.baseUrl}/skills`);
    const list = (await listRes.json()) as Array<{ name: string; homepage?: string }>;
    expect(list.find((s) => s.name === "anthropics/mock-skill")?.homepage).toBe(
      "https://example.com/mock-skill",
    );
  });

  it("registry rejects an uploaded package whose manifest omits homepage", async () => {
    const skillDir = await createUploadFixture(
      getPath(),
      { name: "no-homepage", organization: "anthropics", author: "anthropics" },
      ["homepage"],
    );
    const packagePath = await packSkill(skillDir);

    const form = new FormData();
    form.append("tarball", new Blob([await fs.promises.readFile(packagePath)]), "no-homepage.tgz");
    const res = await fetch(`${server.baseUrl}/skills`, {
      method: "POST",
      headers: { Authorization: "Bearer ***" },
      body: form,
    });

    expect(res.status).toBe(400);
    const body = (await res.json()) as { error?: string };
    expect(body.error).toMatch(/homepage/i);
  });

  it("accepts a legacy flat manifest and stores the canonical nested layout", async () => {
    const tmpDir = getPath();
    const skillDir = path.join(tmpDir, "legacy-skill");
    await fs.promises.mkdir(skillDir, { recursive: true });
    await fs.promises.writeFile(
      path.join(skillDir, "SKILL.md"),
      `---
name: legacy-skill
organization: anthropics
version: "0.2.0"
description: Legacy flat manifest
author: anthropics
tags: [legacy]
license: MIT
homepage: https://example.com/legacy-skill
draft: false
---

# Legacy Skill
`,
      "utf8",
    );

    let stderrOutput = "";
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk: unknown) => {
      stderrOutput += String(chunk);
      return true;
    });
    try {
      await runPublish(["publish", skillDir]);
    } finally {
      stderrSpy.mockRestore();
    }

    expect(process.exitCode).toBeUndefined();
    expect(stderrOutput).toMatch(/legacy flat frontmatter/i);

    const stored = parseSkillMd(
      await fs.promises.readFile(
        path.join(storageDir, "anthropics", "legacy-skill", "0.2.0", "SKILL.md"),
        "utf8",
      ),
    ).frontmatter;

    expect(Object.keys(stored).sort()).toEqual(
      ["description", "license", "metadata", "name"].sort(),
    );
    const metadata = stored.metadata as Record<string, unknown>;
    expect(metadata.version).toBe("0.2.0");
    expect(metadata.organization).toBe("anthropics");
    expect(metadata.homepage).toBe("https://example.com/legacy-skill");
  });

  it("rewrites the draft flag in place for legacy manifests", async () => {
    const tmpDir = getPath();
    const skillDir = path.join(tmpDir, "legacy-draft-skill");
    await fs.promises.mkdir(skillDir, { recursive: true });
    const manifestPath = path.join(skillDir, "SKILL.md");
    await fs.promises.writeFile(
      manifestPath,
      `---
name: legacy-draft-skill
version: "0.3.0"
description: Legacy draft manifest
author: anthropics
license: MIT
homepage: https://example.com/legacy-draft-skill
draft: true
---

# Legacy Draft Skill
`,
      "utf8",
    );

    const mockRl = {
      question: vi.fn((_prompt: string, cb: (answer: string) => void) => cb("y")),
      close: vi.fn(),
    };
    vi.spyOn(readline, "createInterface").mockReturnValue(mockRl as unknown as readline.Interface);

    await runPublish(["publish", skillDir]);
    expect(process.exitCode).toBeUndefined();

    const updated = parseSkillMd(await fs.promises.readFile(manifestPath, "utf8")).frontmatter;
    expect(updated.draft).toBe(false);
    expect(updated.metadata).toBeUndefined();
  });

  it("AC3: returns 409 Conflict on duplicate name+version publish", async () => {
    const skillDir = await createDefaultUploadFixture(getPath());

    // First publish succeeds
    await runPublish(["publish", skillDir]);
    process.exitCode = undefined;

    // Second publish of same version should fail with 409
    let stderrOutput = "";
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk: unknown) => {
      stderrOutput += String(chunk);
      return true;
    });
    try {
      await runPublish(["publish", skillDir]);
    } finally {
      stderrSpy.mockRestore();
    }
    expect(process.exitCode).toBe(1);
    expect(stderrOutput).toMatch(/409|already exists/i);
  });

  it("AC4: errors with helpful message when no token is configured", async () => {
    // Mock readConfig to return no token (isolates test from real ~/.skillkitrc.json)
    vi.spyOn(configLib, "readConfig").mockResolvedValue({
      token: "",
      registry: server.baseUrl,
      checkUpdates: false,
      releaseToken: "",
      updateProtocol: "github-release",
      cooldownEnabled: true,
      cooldownFailureThreshold: 3,
      cooldownDurationMs: 24 * 60 * 60 * 1000,
      env: {},
    });
  });

  it("AC5: errors with 401 message when token is invalid", async () => {
    const skillDir = await createDefaultUploadFixture(getPath());

    // Set a wrong token that doesn't match SKILLREG_TOKEN ("***")
    process.env.SKILLKIT_TOKEN = "wrong_token";

    let stderrOutput = "";
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk: unknown) => {
      stderrOutput += String(chunk);
      return true;
    });
    try {
      await runPublish(["publish", skillDir]);
    } finally {
      stderrSpy.mockRestore();
    }
    expect(process.exitCode).toBe(1);
    expect(stderrOutput).toMatch(/401|unauthorized/i);
  });

  it("AC6: allows publish with --no-auth flag even without token", async () => {
    const skillDir = await createDefaultUploadFixture(getPath());

    // Clear SKILLREG_TOKEN so backend skips auth (dev mode)
    delete process.env.SKILLREG_TOKEN;

    // Mock readConfig to return no token
    vi.spyOn(configLib, "readConfig").mockResolvedValue({
      token: "",
      registry: server.baseUrl,
      checkUpdates: false,
      releaseToken: "",
      updateProtocol: "github-release",
      cooldownEnabled: true,
      cooldownFailureThreshold: 3,
      cooldownDurationMs: 24 * 60 * 60 * 1000,
      env: {},
    });

    await runPublish(["publish", "--no-auth", skillDir]);
    expect(process.exitCode).toBeUndefined();
    const skillJsonPath = path.join(storageDir, "anthropics", "mock-skill", "0.1.0", "SKILL.md");
    await expect(fs.promises.access(skillJsonPath)).resolves.toBeUndefined();
  });

  it("draft: prompts when SKILL.md frontmatter has draft:true and proceeds on confirm", async () => {
    const tmpDir = getPath();
    const skillDir = path.join(tmpDir, "draft-skill-confirm");

    const preparedDir = await createDefaultUploadFixture(getPath());
    await fs.promises.cp(preparedDir, skillDir, { recursive: true });
    const manifestPath = path.join(skillDir, "SKILL.md");
    const raw = await fs.promises.readFile(manifestPath, "utf8");
    const { frontmatter, body } = parseSkillMd(raw);
    metadataOf(frontmatter).draft = true;
    await fs.promises.writeFile(manifestPath, renderSkillMd(frontmatter, body), "utf8");

    // Simulate user answering 'y' (promote to formal)
    const mockRl = {
      question: vi.fn((_prompt: string, cb: (answer: string) => void) => cb("y")),
      close: vi.fn(),
    };
    vi.spyOn(readline, "createInterface").mockReturnValue(mockRl as unknown as readline.Interface);

    await runPublish(["publish", skillDir]);

    expect(process.exitCode).toBeUndefined();

    // SKILL.md on disk should be rewritten with draft: false
    const updatedRaw = await fs.promises.readFile(manifestPath, "utf8");
    const updatedManifest = parseSkillMd(updatedRaw).frontmatter;
    const updatedMetadata = updatedManifest.metadata as Record<string, unknown>;
    expect(updatedMetadata.draft).toBe(false);
    expect(updatedManifest.draft).toBeUndefined();

    // Skill should be published in registry storage
    const skillJsonPath = path.join(storageDir, "anthropics", "mock-skill", "0.1.0", "SKILL.md");
    await expect(fs.promises.access(skillJsonPath)).resolves.toBeUndefined();
  });

  it("draft: aborts with exit code 0 and prints message when user declines", async () => {
    const tmpDir = getPath();
    const skillDir = path.join(tmpDir, "draft-skill-decline");

    const preparedDir = await createDefaultUploadFixture(getPath());
    await fs.promises.cp(preparedDir, skillDir, { recursive: true });
    const manifestPath = path.join(skillDir, "SKILL.md");
    const raw = await fs.promises.readFile(manifestPath, "utf8");
    const { frontmatter, body } = parseSkillMd(raw);
    metadataOf(frontmatter).draft = true;
    await fs.promises.writeFile(manifestPath, renderSkillMd(frontmatter, body), "utf8");

    // Simulate user answering 'n' (abort)
    const mockRl = {
      question: vi.fn((_prompt: string, cb: (answer: string) => void) => cb("n")),
      close: vi.fn(),
    };
    vi.spyOn(readline, "createInterface").mockReturnValue(mockRl as unknown as readline.Interface);

    let stdoutOutput = "";
    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk: unknown) => {
      stdoutOutput += String(chunk);
      return true;
    });
    try {
      await runPublish(["publish", skillDir]);
    } finally {
      stdoutSpy.mockRestore();
    }

    // Exit code 0 — user intent, not an error
    expect(process.exitCode).toBeUndefined();

    // Abort message should be printed
    expect(stdoutOutput).toMatch(/aborted/i);

    // Nothing should be published
    const listRes = await fetch(`${server.baseUrl}/skills`);
    const skills = (await listRes.json()) as Array<{ name: string }>;
    expect(skills.some((s) => s.name === "anthropics/mock-skill")).toBe(false);
  });
});
