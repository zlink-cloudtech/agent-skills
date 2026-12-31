/**
 * Upstream adapter: github
 *
 * Mirrors skills from one branch (or tag/commit) of a GitHub repository. Every directory
 * under `path` that contains a SKILL.md is one skill; its version is the one in SKILL.md.
 * Older versions accumulate across syncs; git history is not replayed.
 *
 * Config:
 *   repo        owner/repo (required)
 *   ref         branch, tag or commit (default: main)
 *   path        directory inside the repo to scan (default: repository root)
 *   apiBaseUrl  REST API base (default: https://api.github.com; GHE: https://<host>/api/v3)
 *   webBaseUrl  web UI base used for homepage links (default: https://github.com)
 *   tokenEnv    environment variable holding a token for private repositories
 */
import fs from "node:fs";
import path from "node:path";
import { readSkillManifest } from "../lib/skill-frontmatter.js";
import { REGISTRY_METADATA_DEFAULTS } from "./compat.js";
import {
  registerUpstreamAdapter,
  type UpstreamAdapter,
  type UpstreamConfig,
  type UpstreamContext,
  type UpstreamSkill,
  type FetchedSkill,
} from "./adapter.js";
import { extractArchive } from "./archive.js";
import { downloadToFile, fetchJson, headers } from "./http.js";
import { optionalHttpUrl, optionalString, requireString } from "./config-fields.js";

const REPO_REGEX = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const ACCEPT = "application/vnd.github+json";
/** Directories never scanned for skills. */
const SKIP_DIRS = new Set(["node_modules", ".git", ".github"]);

interface GithubOptions {
  owner: string;
  repo: string;
  ref: string;
  path: string;
  apiBaseUrl: string;
  webBaseUrl: string;
}

function parseOptions(cfg: UpstreamConfig): GithubOptions {
  const repo = requireString(cfg, "repo", "owner/repo, e.g. repo: anthropics/skills");
  if (!REPO_REGEX.test(repo)) {
    throw new Error(`field "repo" must look like owner/repo, got "${repo}"`);
  }
  const [owner, name] = repo.split("/");
  const subPath = (optionalString(cfg, "path") ?? "").replace(/^\/+|\/+$/g, "");
  if (subPath.includes("\\") || subPath.split("/").some((seg) => seg === "..")) {
    throw new Error(`field "path" must stay inside the repository, got "${subPath}"`);
  }
  return {
    owner,
    repo: name,
    ref: optionalString(cfg, "ref") ?? "main",
    path: subPath,
    apiBaseUrl: (optionalHttpUrl(cfg, "apiBaseUrl") ?? "https://api.github.com").replace(
      /\/+$/,
      "",
    ),
    webBaseUrl: (optionalHttpUrl(cfg, "webBaseUrl") ?? "https://github.com").replace(/\/+$/, ""),
  };
}

/** Recursively collect directories containing SKILL.md (a skill dir is not descended into). */
async function findSkillDirs(root: string): Promise<string[]> {
  const found: string[] = [];
  async function walk(dir: string): Promise<void> {
    const entries = await fs.promises.readdir(dir, { withFileTypes: true });
    if (entries.some((e) => e.isFile() && e.name === "SKILL.md")) {
      found.push(dir);
      return;
    }
    for (const e of entries) {
      if (e.isDirectory() && !SKIP_DIRS.has(e.name)) await walk(path.join(dir, e.name));
    }
  }
  await walk(root);
  return found.sort();
}

function createGithubAdapter(cfg: UpstreamConfig): UpstreamAdapter {
  const opts = parseOptions(cfg);
  const repoApi = `${opts.apiBaseUrl}/repos/${opts.owner}/${opts.repo}`;
  /** Directory the current run extracted the repository into. */
  let checkout: { workDir: string; root: string; sha: string } | undefined;

  /** Registry metadata omitted by the external skill format gets deterministic defaults. */
  function metadataDefaults(locator: string) {
    return {
      ...REGISTRY_METADATA_DEFAULTS,
      author: opts.owner,
      homepage: treeUrl(locator),
    };
  }

  function treeUrl(relDir: string): string {
    const suffix = relDir ? `/${relDir.split(path.sep).join("/")}` : "";
    return `${opts.webBaseUrl}/${opts.owner}/${opts.repo}/tree/${encodeURIComponent(opts.ref)}${suffix}`;
  }

  return {
    type: "github",

    async listSkills(ctx: UpstreamContext): Promise<UpstreamSkill[]> {
      const init = { headers: headers(ctx.token, ACCEPT), signal: ctx.signal };
      const commit = await fetchJson<{ sha?: string }>(
        `${repoApi}/commits/${encodeURIComponent(opts.ref)}`,
        init,
      );
      if (!commit.sha) throw new Error(`GET ${repoApi}/commits/${opts.ref}: response has no sha`);
      if (ctx.state.sha === commit.sha) return [];

      const archive = path.join(ctx.workDir, "repo.tar.gz");
      await downloadToFile(`${repoApi}/tarball/${commit.sha}`, init, archive, ctx.maxBytes);
      const extracted = path.join(ctx.workDir, "repo");
      await extractArchive(archive, extracted, 1);
      checkout = { workDir: ctx.workDir, root: extracted, sha: commit.sha };

      const scanRoot = path.join(extracted, opts.path);
      const skills: UpstreamSkill[] = [];
      for (const dir of await findSkillDirs(scanRoot)) {
        const locator = path.relative(extracted, dir);
        try {
          const manifest = await readSkillManifest(dir, { defaults: metadataDefaults(locator) });
          skills.push({ name: manifest.name, versions: [manifest.version], locator });
        } catch (err) {
          skills.push({
            name: path.basename(dir),
            versions: [],
            locator,
            error: `${locator}/SKILL.md: ${(err as Error).message}`,
          });
        }
      }
      ctx.state.sha = commit.sha;
      return skills;
    },

    async fetchVersion(ctx: UpstreamContext, skill: UpstreamSkill): Promise<FetchedSkill> {
      if (!checkout || checkout.workDir !== ctx.workDir) {
        throw new Error("github adapter: fetchVersion called without a listSkills run");
      }
      const url = treeUrl(skill.locator);
      return {
        dir: path.join(checkout.root, skill.locator),
        defaults: metadataDefaults(skill.locator),
        url,
      };
    },
  };
}

registerUpstreamAdapter("github", createGithubAdapter);
