/**
 * Upstream adapter: npm
 *
 * Mirrors every published version of an explicit list of npm packages from any
 * npm-compatible registry (npmjs, Verdaccio, Nexus, ...). Each package must have SKILL.md
 * at its package root. The npm version always wins over the version in SKILL.md.
 *
 * Config:
 *   packages   list of package names (required), e.g. ["@scope/skill-a", "skill-b"]
 *   registry   registry base URL (default: https://registry.npmjs.org)
 *   tokenEnv   environment variable holding a bearer token for private registries
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  registerUpstreamAdapter,
  type UpstreamAdapter,
  type UpstreamConfig,
  type UpstreamContext,
  type UpstreamSkill,
  type FetchedSkill,
} from "./adapter.js";
import type { SkillManifest } from "../types/skill.js";
import { extractArchive } from "./archive.js";
import { REGISTRY_METADATA_DEFAULTS, UNKNOWN_AUTHOR } from "./compat.js";
import { downloadToFile, fetchJson, headers } from "./http.js";
import { optionalHttpUrl, requireStringArray } from "./config-fields.js";

const PACKAGE_REGEX = /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/;

interface NpmVersionMeta {
  version?: string;
  description?: string;
  license?: string;
  homepage?: string;
  keywords?: unknown;
  author?: string | { name?: string };
  dist?: { tarball?: string; integrity?: string; shasum?: string };
}

interface NpmPackument {
  versions?: Record<string, NpmVersionMeta>;
}

/** Verify a downloaded file against npm `dist.integrity` (SRI) or legacy `dist.shasum`. */
async function verifyIntegrity(file: string, dist: NpmVersionMeta["dist"]): Promise<void> {
  const data = await fs.promises.readFile(file);
  if (dist?.integrity) {
    const candidates = dist.integrity.split(/\s+/).filter(Boolean);
    // Verify the strongest supported digest, accepting any matching digest of that algorithm.
    for (const algo of ["sha512", "sha384", "sha256", "sha1"]) {
      const hashes = candidates.filter((candidate) => candidate.startsWith(`${algo}-`));
      if (!hashes.length) continue;
      const actual = `${algo}-${crypto.createHash(algo).update(data).digest("base64")}`;
      if (hashes.includes(actual)) return;
      throw new Error("npm tarball integrity mismatch");
    }
    throw new Error("npm tarball integrity uses no supported digest");
  }
  if (dist?.shasum) {
    const actual = crypto.createHash("sha1").update(data).digest("hex");
    if (actual === dist.shasum) return;
    throw new Error(`shasum mismatch: expected ${dist.shasum}, got ${actual}`);
  }
  throw new Error("package metadata has no dist.integrity or dist.shasum to verify against");
}

function authorName(author: NpmVersionMeta["author"]): string | undefined {
  if (typeof author === "string") return author.replace(/\s*[<(].*$/, "").trim() || undefined;
  if (author && typeof author.name === "string" && author.name.trim()) return author.name.trim();
  return undefined;
}

function createNpmAdapter(cfg: UpstreamConfig): UpstreamAdapter {
  const packages = requireStringArray(
    cfg,
    "packages",
    'a list of npm package names, e.g. packages: ["@scope/my-skill"]',
  );
  for (const pkg of packages) {
    if (!PACKAGE_REGEX.test(pkg)) {
      throw new Error(`field "packages" contains an invalid npm package name: "${pkg}"`);
    }
  }
  const registry = (optionalHttpUrl(cfg, "registry") ?? "https://registry.npmjs.org").replace(
    /\/+$/,
    "",
  );
  /** Packuments fetched by the current run, keyed by package name. */
  const packuments = new Map<string, NpmPackument>();

  function packumentUrl(pkg: string): string {
    // Scoped names keep "@" and encode "/" (npm registry convention).
    return `${registry}/${pkg.startsWith("@") ? `@${encodeURIComponent(pkg.slice(1))}` : encodeURIComponent(pkg)}`;
  }

  return {
    type: "npm",

    async listSkills(ctx: UpstreamContext): Promise<UpstreamSkill[]> {
      packuments.clear();
      const init = { headers: headers(ctx.token, "application/json"), signal: ctx.signal };
      const skills: UpstreamSkill[] = [];
      for (const pkg of packages) {
        const name = pkg.includes("/") ? pkg.slice(pkg.indexOf("/") + 1) : pkg;
        try {
          const packument = await fetchJson<NpmPackument>(packumentUrl(pkg), init);
          packuments.set(pkg, packument);
          skills.push({
            name,
            versions: Object.keys(packument.versions ?? {}),
            locator: pkg,
            cacheKey: pkg,
          });
        } catch (err) {
          skills.push({
            name,
            versions: [],
            locator: pkg,
            error: (err as Error).message,
            retryable: true,
          });
        }
      }
      return skills;
    },

    async fetchVersion(
      ctx: UpstreamContext,
      skill: UpstreamSkill,
      version: string,
    ): Promise<FetchedSkill> {
      const pkg = skill.locator;
      const meta = packuments.get(pkg)?.versions?.[version];
      if (!meta) throw new Error(`${pkg}@${version}: not listed in package metadata`);
      const tarball = meta.dist?.tarball;
      if (!tarball) throw new Error(`${pkg}@${version}: package metadata has no dist.tarball`);

      const safe = crypto.randomUUID();
      const archive = path.join(ctx.workDir, `${safe}.tgz`);
      const tarballUrl = new URL(tarball);
      if (
        !(tarballUrl.protocol === "http:" || tarballUrl.protocol === "https:") ||
        tarballUrl.username ||
        tarballUrl.password
      ) {
        throw new Error("Invalid npm tarball URL");
      }
      const token = tarballUrl.origin === new URL(registry).origin ? ctx.token : undefined;
      const init = { headers: headers(token, "application/octet-stream"), signal: ctx.signal };
      await downloadToFile(tarball, init, archive, ctx.maxBytes);
      try {
        await verifyIntegrity(archive, meta.dist);
      } catch (err) {
        throw new Error(`${pkg}@${version}: ${(err as Error).message}`);
      }

      const dir = path.join(ctx.workDir, safe);
      await extractArchive(archive, dir, 1);
      await fs.promises.rm(archive, { force: true });
      try {
        await fs.promises.access(path.join(dir, "SKILL.md"));
      } catch {
        throw new Error(`${pkg}@${version}: package has no SKILL.md at its root`);
      }

      let packageMeta = meta;
      try {
        const raw = JSON.parse(
          await fs.promises.readFile(path.join(dir, "package.json"), "utf8"),
        ) as NpmVersionMeta;
        packageMeta = { ...meta, ...raw };
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "ENOENT")
          throw new Error(`${pkg}@${version}: invalid package.json`);
      }
      const defaults: Partial<SkillManifest> = { ...REGISTRY_METADATA_DEFAULTS };
      if (pkg.startsWith("@")) defaults.organization = pkg.slice(1, pkg.indexOf("/"));
      defaults.author = authorName(packageMeta.author) ?? defaults.organization ?? UNKNOWN_AUTHOR;
      defaults.description =
        typeof packageMeta.description === "string" ? packageMeta.description : pkg;
      if (typeof packageMeta.license === "string" && packageMeta.license.trim() !== "")
        defaults.license = packageMeta.license;
      if (typeof packageMeta.homepage === "string" && packageMeta.homepage.trim() !== "")
        defaults.homepage = packageMeta.homepage;
      if (Array.isArray(packageMeta.keywords)) {
        defaults.tags = packageMeta.keywords.filter(
          (k): k is string => typeof k === "string" && k.trim() !== "",
        );
      }

      const url = `${registry}/${pkg}/v/${version}`.replace(
        /^https:\/\/registry\.npmjs\.org\//,
        "https://www.npmjs.com/package/",
      );
      defaults.homepage ??= url;
      return { dir, defaults, overrides: { version }, url };
    },
  };
}

registerUpstreamAdapter("npm", createNpmAdapter);
