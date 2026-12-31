/**
 * Upstream adapter protocol.
 *
 * An upstream is a read-only skill source (a GitHub repository, an npm registry, ...).
 * Each upstream type is implemented by one adapter that translates the source into the
 * registry's own model: a list of skills, each with version strings, and for each version
 * a directory whose root holds SKILL.md.
 *
 * Adapters only read from their source. They never touch registry storage and never see
 * the `<upstreamId>:` prefix; the sync service (services/upstream-sync.ts) validates,
 * normalises, packs and stores what adapters return.
 */
import type { SkillManifest } from "../types/skill.js";

/** Per-run context handed to adapter calls. */
export interface UpstreamContext {
  /** Aborts when the run exceeds SKILLREG_UPSTREAM_TIMEOUT_MS. Pass it to every fetch. */
  signal: AbortSignal;
  /** Scratch directory private to this run; the sync service deletes it afterwards. */
  workDir: string;
  /** Token read from the configured `tokenEnv`. Never log or echo it. */
  token?: string;
  /** Maximum bytes an adapter may download for a single archive. */
  maxBytes: number;
  /**
   * Adapter-private cursor persisted between runs (for example the last synced commit).
   * Mutate it in place; it is saved only when the whole run succeeds.
   */
  state: Record<string, string>;
}

/** A skill as listed by an upstream. */
export interface UpstreamSkill {
  /** Skill name (plain slug), used for diagnostics. */
  name: string;
  /** Version strings the upstream can provide right now (semver or "unknown"). */
  versions: string[];
  /** Adapter-specific locator (directory path, package name, ...). */
  locator: string;
  /** Stable identity for skipping previously imported versions before fetching their files. */
  cacheKey?: string;
  /**
   * Set when the upstream lists this skill but it cannot be imported (for example an
   * unreadable SKILL.md). The sync service records it as invalid and skips fetching.
   */
  error?: string;
  /** A listing failure is retriable; otherwise the error describes invalid skill metadata. */
  retryable?: boolean;
}

/** One fetched version, ready for the sync service to normalise and store. */
export interface FetchedSkill {
  /** Directory whose root contains SKILL.md and the rest of the skill files. */
  dir: string;
  /**
   * Values used for fields SKILL.md does not set. Set `organization` here to choose the
   * namespace a skill lands in when SKILL.md names none.
   */
  defaults: Partial<SkillManifest>;
  /** Values that win over SKILL.md (for example the npm package version). */
  overrides?: Partial<SkillManifest>;
  /** Human-facing link to this skill at the upstream. */
  url?: string;
}

/** An adapter bound to one configured upstream. */
export interface UpstreamAdapter {
  /** Adapter type key, e.g. "github". */
  readonly type: string;
  /**
   * List the skills and versions the upstream provides. May return an empty list when
   * nothing changed since the cursor in `ctx.state`. Throw on failure with a message that
   * names the request and the reason, without the token.
   */
  listSkills(ctx: UpstreamContext): Promise<UpstreamSkill[]>;
  /** Materialise one version on disk under `ctx.workDir`. Throw on failure. */
  fetchVersion(ctx: UpstreamContext, skill: UpstreamSkill, version: string): Promise<FetchedSkill>;
}

/** Common fields of every upstream entry in the upstreams config file. */
export interface UpstreamConfigBase {
  /** Unique id; also the `<id>:` prefix of the skills this upstream provides. */
  id: string;
  /** Adapter type key. */
  type: string;
  /** Name of the environment variable that holds the access token, if any. */
  tokenEnv?: string;
  /** Inline access token. Prefer tokenEnv; if set, the YAML file contains a secret. */
  token?: string;
}

/** A config entry: the base fields plus adapter-specific options. */
export type UpstreamConfig = UpstreamConfigBase & Record<string, unknown>;

/**
 * Adapter factory. Validates the adapter-specific part of `cfg` and throws an Error whose
 * message names the bad field and how to fix it.
 */
export type AdapterFactory = (cfg: UpstreamConfig) => UpstreamAdapter;

/* ── Adapter registry ─────────────────────────────────────────────────── */

const factories = new Map<string, AdapterFactory>();

/** Register an adapter factory under a type key (case-insensitive). */
export function registerUpstreamAdapter(type: string, factory: AdapterFactory): void {
  factories.set(type.toLowerCase(), factory);
}

/** Look up an adapter factory by type key (case-insensitive). */
export function getUpstreamAdapterFactory(type: string): AdapterFactory | undefined {
  return factories.get(type.toLowerCase());
}

/** All registered adapter type keys, sorted. */
export function listUpstreamAdapterTypes(): string[] {
  return [...factories.keys()].sort();
}
