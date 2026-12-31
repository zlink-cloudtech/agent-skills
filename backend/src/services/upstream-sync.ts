import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import * as tar from "tar";
import semver from "semver";
import { readSkillManifest, UNKNOWN_VERSION } from "../lib/skill-frontmatter.js";
import { validateManifest } from "../lib/skill-validation.js";
import type { ConfiguredUpstream } from "../upstreams/config.js";
import type { UpstreamContext } from "../upstreams/adapter.js";
import { renderManifestFrontmatter, StorageService } from "./storage.js";

const MAX_BYTES = 10 * 1024 * 1024;

export interface UpstreamStatus {
  id: string;
  type: string;
  running: boolean;
  lastRunAt?: string;
  lastSuccessAt?: string;
  lastError?: string;
  counts: { imported: number; skipped: number; invalid: number; failed: number };
  issues: Array<{ ref: string; reason: string }>;
}

interface SavedState {
  status: UpstreamStatus;
  cursor: Record<string, string>;
  configHash: string;
  versions: Array<{ namespace: string; name: string; version: string; cacheKey?: string }>;
}

function emptyStatus(upstream: ConfiguredUpstream): UpstreamStatus {
  return {
    id: upstream.config.id,
    type: upstream.config.type,
    running: false,
    counts: { imported: 0, skipped: 0, invalid: 0, failed: 0 },
    issues: [],
  };
}

export class UpstreamSyncService {
  private readonly states = new Map<string, SavedState>();
  private readonly active = new Map<string, Promise<void>>();
  private readonly controllers = new Map<string, AbortController>();
  private readonly ready: Promise<void>;
  private persistQueue = Promise.resolve();
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly storage: StorageService,
    private readonly upstreams: ConfiguredUpstream[],
    private readonly intervalMs: number,
    private readonly timeoutMs: number,
  ) {
    for (const upstream of upstreams) {
      this.states.set(upstream.config.id, {
        status: emptyStatus(upstream),
        cursor: {},
        versions: [],
        configHash: crypto
          .createHash("sha256")
          .update(JSON.stringify(upstream.config))
          .digest("hex"),
      });
    }
    this.ready = upstreams.length ? this.restore() : Promise.resolve();
  }

  private get statePath(): string {
    return path.join(this.storage.upstreamsRoot, "state.json");
  }

  private async restore(): Promise<void> {
    try {
      const saved = JSON.parse(await fs.readFile(this.statePath, "utf8")) as SavedState[];
      for (const entry of saved) {
        const current = this.states.get(entry.status.id);
        if (current?.configHash !== entry.configHash) continue;
        this.states.set(entry.status.id, { ...entry, status: { ...entry.status, running: false } });
      }
    } catch {
      // An absent or invalid state file simply causes a fresh pull.
    }
  }

  private persist(): Promise<void> {
    this.persistQueue = this.persistQueue
      .catch(() => {})
      .then(async () => {
        await fs.mkdir(this.storage.upstreamsRoot, { recursive: true });
        const tmp = `${this.statePath}.${crypto.randomUUID()}.tmp`;
        try {
          await fs.writeFile(tmp, JSON.stringify([...this.states.values()], null, 2));
          await fs.rename(tmp, this.statePath);
        } finally {
          await fs.rm(tmp, { force: true });
        }
      });
    return this.persistQueue;
  }

  has(id: string): boolean {
    return this.states.has(id);
  }

  /** Configured upstreams, for startup logging. Never includes credentials. */
  configured(): Array<{ id: string; type: string }> {
    return this.upstreams.map((u) => ({ id: u.config.id, type: u.config.type }));
  }

  async status(): Promise<UpstreamStatus[]> {
    await this.ready;
    return [...this.states.values()].map(({ status }) => ({
      ...status,
      running: this.active.has(status.id),
    }));
  }

  start(): void {
    if (this.timer || !this.intervalMs || !this.upstreams.length) return;
    const run = () => {
      void this.runOnce();
    };
    run();
    this.timer = setInterval(run, this.intervalMs).unref();
  }

  async stop(): Promise<void> {
    clearInterval(this.timer);
    this.timer = undefined;
    for (const controller of this.controllers.values()) controller.abort();
    await Promise.allSettled(this.active.values());
  }

  runOnce(id?: string): Promise<void> {
    if (id === undefined)
      return Promise.all(this.upstreams.map((u) => this.runOnce(u.config.id))).then(() => {});
    const existing = this.active.get(id);
    if (existing) return existing;
    const upstream = this.upstreams.find((u) => u.config.id === id);
    if (!upstream) return Promise.reject(new Error(`Unknown upstream: ${id}`));
    const run = this.ready
      .then(() => this.pull(upstream))
      .finally(() => {
        this.active.delete(id);
      });
    this.active.set(id, run);
    return run;
  }

  private async pull(upstream: ConfiguredUpstream): Promise<void> {
    const { config, adapter } = upstream;
    const state = this.states.get(config.id)!;
    const status = {
      ...emptyStatus(upstream),
      lastRunAt: new Date().toISOString(),
      lastSuccessAt: state.status.lastSuccessAt,
      running: true,
    };
    state.status = status;
    const token = config.token ?? (config.tokenEnv ? process.env[config.tokenEnv] : undefined);
    const redact = (value: unknown): string => {
      let text = value instanceof Error ? value.message : String(value);
      if (token) text = text.split(token).join("[redacted]");
      return text.slice(0, 1000);
    };
    const issue = (kind: "invalid" | "failed", ref: string, reason: unknown) => {
      status.counts[kind]++;
      status.issues.push({ ref: redact(ref), reason: redact(reason) });
      if (status.issues.length > 50) status.issues.shift();
    };
    const controller = new AbortController();
    this.controllers.set(config.id, controller);
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs).unref();
    let workDir: string | undefined;
    try {
      // A cursor can only skip a pull when the versions it represents still exist.
      const present = await Promise.all(
        state.versions.map((v) => this.storage.exists(v.namespace, v.name, v.version)),
      );
      const cursor = present.every(Boolean) ? { ...state.cursor } : {};
      const cached = new Map(
        state.versions.filter((v, i) => present[i] && v.cacheKey).map((v) => [v.cacheKey, v]),
      );
      workDir = await fs.mkdtemp(path.join(os.tmpdir(), "skillkit-upstream-"));
      const ctx: UpstreamContext = {
        signal: controller.signal,
        workDir,
        token,
        maxBytes: MAX_BYTES,
        state: cursor,
      };
      const versions: SavedState["versions"] = [];
      const skills = await adapter.listSkills(ctx);
      // An adapter may short-circuit when its source has not changed (for example the
      // GitHub adapter when the commit sha is unchanged) and return no skills. Those
      // previously cached versions were already imported, so report them as skipped.
      if (
        skills.length === 0 &&
        JSON.stringify(cursor) === JSON.stringify(state.cursor) &&
        state.versions.length > 0
      ) {
        status.counts.skipped = state.versions.length;
      }
      for (const skill of skills) {
        if (skill.error) {
          issue(skill.retryable ? "failed" : "invalid", skill.locator, skill.error);
          continue;
        }
        for (const version of skill.versions) {
          const ref = `${skill.locator}@${version}`;
          // "unknown" is the registry label for upstream skills without a version.
          if (
            (version !== UNKNOWN_VERSION && !semver.valid(version)) ||
            version.includes("/") ||
            version.includes("\\")
          ) {
            issue("invalid", ref, "invalid version");
            continue;
          }
          try {
            controller.signal.throwIfAborted();
            const cacheKey =
              skill.cacheKey === undefined ? undefined : JSON.stringify([skill.cacheKey, version]);
            const existing = cached.get(cacheKey);
            if (existing) {
              versions.push(existing);
              status.counts.skipped++;
              continue;
            }
            const fetched = await adapter.fetchVersion(ctx, skill, version);
            const realDir = await fs.realpath(fetched.dir);
            const rel = path.relative(await fs.realpath(workDir), realDir);
            if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel))
              throw new Error("adapter returned a directory outside its workDir");
            let manifest;
            try {
              manifest = await readSkillManifest(realDir, {
                defaults: fetched.defaults,
                overrides: fetched.overrides,
              });
              const invalid = validateManifest(manifest);
              if (invalid) throw new Error(invalid);
              if (manifest.version !== version)
                throw new Error("manifest version does not match listed version");
            } catch (err) {
              issue("invalid", ref, err);
              continue;
            }
            const namespace = `${config.id}:${manifest.organization ?? manifest.author}`;
            if (await this.storage.exists(namespace, manifest.name, version)) {
              status.counts.skipped++;
            } else {
              const md = path.join(realDir, "SKILL.md");
              const raw = await fs.readFile(md, "utf8");
              const original = await readSkillManifest(realDir).catch(() => undefined);
              if (JSON.stringify(original) !== JSON.stringify(manifest)) {
                const body = raw.replace(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, "");
                await fs.writeFile(md, renderManifestFrontmatter(manifest) + body);
              }
              const packagePath = path.join(workDir, `${crypto.randomUUID()}.tgz`);
              try {
                await tar.c(
                  { gzip: true, cwd: realDir, file: packagePath },
                  await fs.readdir(realDir),
                );
                if ((await fs.stat(packagePath)).size > MAX_BYTES)
                  throw new Error("skill package exceeds 10 MB");
                await this.storage.saveSkill(manifest, packagePath, {
                  namespace,
                  source: { upstream: config.id, type: adapter.type, url: fetched.url },
                });
                status.counts.imported++;
              } finally {
                await fs.rm(packagePath, { force: true });
              }
            }
            const entry = { namespace, name: manifest.name, version, cacheKey };
            versions.push(entry);
            if (cacheKey) cached.set(cacheKey, entry);
          } catch (err) {
            issue("failed", ref, err);
          }
        }
      }
      if (!status.counts.failed && !status.counts.invalid) {
        state.cursor = cursor;
        if (skills.length) state.versions = versions;
        status.lastSuccessAt = new Date().toISOString();
      } else {
        // Retain immutable package identities from successful imports even in a partial run.
        // This lets later runs make progress when a source contains many versions.
        state.versions = [...state.versions.filter((v) => !v.cacheKey), ...cached.values()];
        status.lastError = `${status.counts.failed} failed, ${status.counts.invalid} invalid`;
      }
    } catch (err) {
      issue("failed", config.id, err);
      status.lastError = redact(err);
    } finally {
      clearTimeout(timeout);
      this.controllers.delete(config.id);
      status.running = false;
      if (workDir) await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
      await this.persist().catch((err) => {
        status.lastError = redact(err);
      });
    }
  }
}
