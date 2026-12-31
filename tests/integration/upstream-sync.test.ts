import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { createServer, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { beforeEach, afterEach, describe, expect, it } from "vitest";
import yaml from "js-yaml";
import { createRegistry } from "../../backend/src/app.js";
import { loadUpstreams } from "../../backend/src/upstreams/config.js";
import { StorageService } from "../../backend/src/services/storage.js";
import { RegistryClient } from "../../cli/src/lib/registry-client.js";
import { downloadExtract } from "../../cli/src/lib/installer.js";
import { parseRef } from "../../cli/src/types/index.js";
import { useTempDir, MOCK_SKILL_DIR } from "../helpers/fixtures.js";

async function listen(handler: RequestListener) {
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

describe("registry upstream synchronization", () => {
  const { getPath } = useTempDir();
  let dir: string;
  let originalEnv: NodeJS.ProcessEnv;
  const cleanups: Array<() => Promise<void>> = [];

  beforeEach(() => {
    dir = getPath();
    originalEnv = { ...process.env };
    process.env.SKILLREG_STORAGE_DIR = path.join(dir, "storage");
    process.env.SKILLREG_UPSTREAMS_CONFIG = path.join(dir, "upstreams.yaml");
    process.env.SKILLREG_UPSTREAM_SYNC_INTERVAL_SECONDS = "0";
    process.env.SKILLREG_TOKEN = "registry-test-token";
  });
  afterEach(async () => {
    for (const close of cleanups.splice(0).reverse()) await close();
    for (const key of Object.keys(process.env)) if (!(key in originalEnv)) delete process.env[key];
    Object.assign(process.env, originalEnv);
  });

  async function configure(upstreams: unknown[]) {
    await fs.writeFile(process.env.SKILLREG_UPSTREAMS_CONFIG!, yaml.dump({ upstreams }));
  }

  async function archive(root: string, contents?: string, symlink = false) {
    const src = path.join(dir, crypto.randomUUID());
    const skill = path.join(src, root);
    await fs.mkdir(skill, { recursive: true });
    await fs.writeFile(
      path.join(skill, "SKILL.md"),
      contents ?? (await fs.readFile(path.join(MOCK_SKILL_DIR, "SKILL.md"))),
    );
    if (symlink) await fs.symlink("/etc/passwd", path.join(skill, "unsafe"));
    const file = `${src}.tgz`;
    execFileSync("tar", ["-czf", file, "-C", src, root.split("/")[0]]);
    return fs.readFile(file);
  }

  it("validates unique source ids and adapter configuration", async () => {
    const github = { id: "company-1", type: "github", repo: "test/skills" };
    for (const [entries, message] of [
      [[github, github], /duplicate id/],
      [[{ ...github, id: "local" }], /field "id"/],
      [[{ ...github, type: "invalid" }], /unknown adapter type/],
      [[{ ...github, repo: undefined }], /field "repo"/],
      [[{ ...github, token: "   " }], /field "token"/],
      [[{ ...github, token: "inline", tokenEnv: "GITHUB_TOKEN" }], /either "token" or "tokenEnv"/],
      [[{ id: "npm-source", type: "npm" }], /field "packages"/],
    ] as const) {
      await configure([...entries]);
      expect(() => loadUpstreams(process.env.SKILLREG_UPSTREAMS_CONFIG)).toThrow(message);
    }
  });

  it("accepts an inline upstream token and sends it as a Bearer token", async () => {
    let authorization = "";
    const upstream = await listen((req, res) => {
      authorization = String(req.headers.authorization);
      res.statusCode = 500;
      res.end();
    });
    cleanups.push(upstream.close);
    await configure([
      {
        id: "company-inline",
        type: "github",
        repo: "test/skills",
        apiBaseUrl: upstream.url,
        token: "inline-secret",
      },
    ]);
    const { upstreamSync } = createRegistry();
    cleanups.push(() => upstreamSync.stop());
    await upstreamSync.runOnce("company-inline");
    const status = await upstreamSync.status();
    expect(authorization).toBe("Bearer inline-secret");
    expect(status[0].counts.failed).toBe(1);
    expect(JSON.stringify(status)).not.toContain("inline-secret");
  });

  it("imports isolated GitHub and npm versions and serves their cached packages", async () => {
    const githubTar = await archive("snapshot/skills/mock-skill");
    const npmTar = await archive(
      "package",
      (await fs.readFile(path.join(MOCK_SKILL_DIR, "SKILL.md"), "utf8")).replace("0.1.0", "0.0.1"),
    );
    let githubDownloads = 0;
    let failGithub = false;
    let origin = "";
    const upstream = await listen((req, res) => {
      if (req.url?.includes("/commits/")) {
        res.statusCode = failGithub ? 500 : 200;
        res.end(JSON.stringify({ sha: "abc" }));
        return;
      }
      if (req.url?.includes("/tarball/")) {
        githubDownloads++;
        res.end(githubTar);
        return;
      }
      if (req.url === "/mock.tgz") {
        res.end(npmTar);
        return;
      }
      if (req.url?.includes("mock-skill")) {
        res.end(
          JSON.stringify({
            versions: {
              "0.1.0": {
                dist: {
                  tarball: `${origin}/mock.tgz`,
                  integrity: `sha512-${crypto.createHash("sha512").update(npmTar).digest("base64")}`,
                },
              },
              "2.0.0": { dist: { tarball: `${origin}/mock.tgz`, integrity: "sha512-invalid" } },
            },
          }),
        );
        return;
      }
      res.statusCode = 404;
      res.end();
    });
    origin = upstream.url;
    cleanups.push(upstream.close);
    await configure([
      { id: "company-1", type: "github", repo: "test/skills", apiBaseUrl: origin, path: "skills" },
      { id: "company-2", type: "npm", registry: origin, packages: ["mock-skill"] },
    ]);
    const { app, upstreamSync } = createRegistry();
    const registry = await listen(app);
    cleanups.push(registry.close, () => upstreamSync.stop());
    expect((await fetch(`${registry.url}/upstreams`)).status).toBe(401);
    const headers = { Authorization: "Bearer registry-test-token" };
    expect(
      (await fetch(`${registry.url}/upstreams/company-1/sync`, { method: "POST", headers })).status,
    ).toBe(202);
    await upstreamSync.runOnce();
    expect((await upstreamSync.status()).find((s) => s.id === "company-2")?.counts).toMatchObject({
      imported: 1,
      failed: 1,
    });
    const client = new RegistryClient(registry.url, "registry-test-token");
    expect((await client.listSkills()).map((s) => s.name).sort()).toEqual([
      "company-1:anthropics/mock-skill",
      "company-2:anthropics/mock-skill",
    ]);
    for (const id of ["company-1", "company-2"]) {
      const { author, name } = parseRef(`${id}:anthropics/mock-skill@0.1.0`);
      const meta = await client.getVersion(author, name, "0.1.0");
      expect(meta).toMatchObject({ source: { upstream: id } });
      const installDir = path.join(dir, id);
      await downloadExtract({
        client,
        author,
        name,
        version: "0.1.0",
        sha256: meta.sha256,
        installDir,
      });
      expect(await fs.readFile(path.join(installDir, "SKILL.md"), "utf8")).toContain(
        'version: "0.1.0"',
      );
    }
    await upstreamSync.runOnce("company-1");
    expect(githubDownloads).toBe(1);
    const storage = new StorageService(process.env.SKILLREG_STORAGE_DIR!);
    await storage.deleteVersion("company-1:anthropics", "mock-skill", "0.1.0");
    await upstreamSync.runOnce("company-1");
    expect(githubDownloads).toBe(2);
    failGithub = true;
    await upstreamSync.runOnce();
    expect((await upstreamSync.status()).find((s) => s.id === "company-1")?.counts.failed).toBe(1);
    expect(await client.listSkills()).toHaveLength(2);
    expect(await client.listSkills("company-2:")).toHaveLength(1);
    expect(
      (await fetch(`${registry.url}/upstreams/unknown/sync`, { method: "POST", headers })).status,
    ).toBe(404);
  });

  it("rejects linked files in upstream archives", async () => {
    const tar = await archive("snapshot/skill", undefined, true);
    const upstream = await listen((req, res) => {
      res.end(req.url?.includes("/commits/") ? JSON.stringify({ sha: "abc" }) : tar);
    });
    cleanups.push(upstream.close);
    await configure([{ id: "bad", type: "github", repo: "test/skills", apiBaseUrl: upstream.url }]);
    const { upstreamSync } = createRegistry();
    await upstreamSync.runOnce("bad");
    expect((await upstreamSync.status())[0].counts.failed).toBe(1);
    expect(await new StorageService(process.env.SKILLREG_STORAGE_DIR!).listSkills()).toEqual([]);
  });

  it("rejects local publications that claim an upstream namespace", async () => {
    await configure([]);
    const { app, upstreamSync } = createRegistry();
    const registry = await listen(app);
    cleanups.push(registry.close, () => upstreamSync.stop());
    const skillDir = path.join(dir, "claimed");
    await fs.cp(MOCK_SKILL_DIR, skillDir, { recursive: true });
    await fs.writeFile(
      path.join(skillDir, "SKILL.md"),
      (await fs.readFile(path.join(MOCK_SKILL_DIR, "SKILL.md"), "utf8"))
        .replace(`  organization: "anthropics"\n`, "")
        .replace(`author: "anthropics"`, `author: "company-1:anthropics"`),
    );
    const { packSkill } = await import("../../cli/src/lib/packager.js");
    const tarball = await packSkill(skillDir);
    const form = new FormData();
    form.append("tarball", new Blob([await fs.readFile(tarball)]), "skill.tgz");
    const res = await fetch(`${registry.url}/skills`, {
      method: "POST",
      headers: { Authorization: "Bearer registry-test-token" },
      body: form,
    });
    expect(res.status).toBe(400);
    expect(await res.text()).toMatch(/namespace.*company-1:anthropics/);
    expect(await new StorageService(process.env.SKILLREG_STORAGE_DIR!).listSkills()).toEqual([]);
  });

  it("refuses unsafe namespaces and stays 404 for unconfigured upstreams", async () => {
    await configure([{ id: "company-1", type: "github", repo: "test/skills" }]);
    const { app, upstreamSync } = createRegistry();
    const registry = await listen(app);
    cleanups.push(registry.close, () => upstreamSync.stop());
    expect((await fetch(`${registry.url}/skills/%2E%2E/mock-skill/1.0.0`)).status).toBe(404);
    delete process.env.SKILLREG_UPSTREAMS_CONFIG;
    const unconfigured = createRegistry();
    const bare = await listen(unconfigured.app);
    cleanups.push(bare.close, () => unconfigured.upstreamSync.stop());
    const headers = { Authorization: "Bearer registry-test-token" };
    const syncRes = await fetch(`${bare.url}/upstreams/company-1/sync`, {
      method: "POST",
      headers,
    });
    expect(syncRes.status).toBe(404);
    expect(await (await fetch(`${bare.url}/upstreams`, { headers })).json()).toEqual({
      upstreams: [],
    });
  });

  it("records invalid npm packages and never prints the access token", async () => {
    // npm package whose archive has no SKILL.md at its root
    const src = path.join(dir, crypto.randomUUID());
    await fs.mkdir(path.join(src, "package"), { recursive: true });
    await fs.writeFile(path.join(src, "package", "README.md"), "# no skill here\n");
    const packed = path.join(src, "packed.tgz");
    execFileSync("tar", ["-czf", packed, "-C", src, "package"]);
    const archiveBytes = await fs.readFile(packed);
    let published = "";
    let origin = "";
    const upstream = await listen((req, res) => {
      if (req.url === "/tarball.tgz") {
        res.end(archiveBytes);
        return;
      }
      if (req.url?.includes("/commits/")) {
        published = String(req.headers.authorization);
      }
      res.end(
        JSON.stringify({
          versions: {
            "1.2.3": {
              dist: {
                tarball: `${origin}/tarball.tgz`,
                integrity: `sha512-${crypto.createHash("sha512").update(archiveBytes).digest("base64")}`,
              },
            },
          },
        }),
      );
    });
    origin = upstream.url;
    cleanups.push(upstream.close);
    process.env.UPSTREAM_TEST_TOKEN = "sk-live-do-not-print";
    await configure([
      { id: "alpha", type: "npm", registry: origin, packages: ["no-skill-md"] },
      {
        id: "beta",
        type: "github",
        repo: "test/skills",
        apiBaseUrl: origin,
        tokenEnv: "UPSTREAM_TEST_TOKEN",
      },
    ]);
    const { upstreamSync } = createRegistry();
    cleanups.push(() => upstreamSync.stop());
    await upstreamSync.runOnce();
    const status = await upstreamSync.status();
    expect(status.find((s) => s.id === "alpha")?.counts.failed).toBe(1);
    expect(status.find((s) => s.id === "beta")?.counts.failed).toBe(1);
    expect(published).toBe("Bearer sk-live-do-not-print");
    expect(JSON.stringify(status)).not.toContain("sk-live-do-not-print");
    expect(JSON.stringify(status)).not.toContain("UPSTREAM_TEST_TOKEN");
    expect(await new StorageService(process.env.SKILLREG_STORAGE_DIR!).listSkills()).toEqual([]);
  });

  it("fills registry metadata that external skills omit", async () => {
    // An open Agent Skills file: only name and description are part of the format.
    const skillMd = [
      "---",
      "name: minimal-skill",
      "description: A skill written to the open Agent Skills format",
      "---",
      "",
      "# Minimal skill",
      "",
      "Body text.",
      "",
    ].join("\n");
    const tar = await archive("snapshot/skills/minimal-skill", skillMd);
    const upstream = await listen((req, res) => {
      res.end(req.url?.includes("/commits/") ? JSON.stringify({ sha: "compat-1" }) : tar);
    });
    cleanups.push(upstream.close);
    await configure([
      {
        id: "company-external",
        type: "github",
        repo: "demo-org/skills",
        apiBaseUrl: upstream.url,
        path: "skills",
      },
    ]);
    const { app, upstreamSync } = createRegistry();
    const registry = await listen(app);
    cleanups.push(registry.close, () => upstreamSync.stop());
    await upstreamSync.runOnce("company-external");
    const status = (await upstreamSync.status())[0];
    expect(status.counts).toMatchObject({ imported: 1, invalid: 0, failed: 0 });
    const client = new RegistryClient(registry.url, "registry-test-token");
    const listed = await client.listSkills();
    expect(listed).toEqual([
      expect.objectContaining({
        name: "company-external:demo-org/minimal-skill",
        latestVersion: "unknown",
        author: "demo-org",
        tags: [],
        homepage: "https://github.com/demo-org/skills/tree/main/skills/minimal-skill",
        source: {
          upstream: "company-external",
          type: "github",
          url: "https://github.com/demo-org/skills/tree/main/skills/minimal-skill",
        },
      }),
    ]);
    const meta = await client.getVersion("company-external:demo-org", "minimal-skill", "unknown");
    expect(meta).toMatchObject({ version: "unknown", license: "UNKNOWN" });
    const installDir = path.join(dir, "minimal-install");
    await downloadExtract({
      client,
      author: "company-external:demo-org",
      name: "minimal-skill",
      version: "unknown",
      sha256: meta.sha256,
      installDir,
    });
    const installed = await fs.readFile(path.join(installDir, "SKILL.md"), "utf8");
    expect(installed).toContain('version: "unknown"');
    expect(installed).toContain('license: "UNKNOWN"');

    // Same commit sha: the adapter does not list skills again, but the previously
    // cached versions still count as skipped.
    await upstreamSync.runOnce("company-external");
    expect((await upstreamSync.status())[0].counts).toMatchObject({
      imported: 0,
      skipped: 1,
      invalid: 0,
      failed: 0,
    });
  });
});
