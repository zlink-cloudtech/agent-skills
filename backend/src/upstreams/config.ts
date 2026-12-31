import fs from "node:fs";
import yaml from "js-yaml";
import {
  getUpstreamAdapterFactory,
  listUpstreamAdapterTypes,
  type UpstreamAdapter,
  type UpstreamConfig,
} from "./index.js";

/** Upstream id format. `local` is reserved for the CLI's local:<name> refs. */
export const UPSTREAM_ID_REGEX = /^[a-z0-9][a-z0-9-]{0,62}$/;

/** A validated upstream: the original config plus its instantiated adapter. */
export interface ConfiguredUpstream {
  config: UpstreamConfig;
  adapter: UpstreamAdapter;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Load (and validate) upstreams from the given YAML file. No path means none. */
export function loadUpstreams(file: string | undefined): ConfiguredUpstream[] {
  if (!file) return [];
  let raw: unknown;
  try {
    raw = yaml.load(fs.readFileSync(file, "utf8"), { schema: yaml.JSON_SCHEMA });
  } catch {
    throw new Error(`Cannot load upstream config at ${file}: ensure it exists and is valid YAML`);
  }
  if (!isRecord(raw) || !Array.isArray(raw.upstreams)) {
    throw new Error(`Upstream config at ${file} must contain an "upstreams" array`);
  }

  const result: ConfiguredUpstream[] = [];
  const ids = new Set<string>();
  for (const [i, entry] of raw.upstreams.entries()) {
    const at = `upstreams[${i}]`;
    if (!isRecord(entry)) throw new Error(`${at} must be a mapping`);
    const { id, type, tokenEnv, token } = entry;
    if (typeof id !== "string" || !UPSTREAM_ID_REGEX.test(id) || id === "local") {
      throw new Error(
        `${at}: field "id" must match ${UPSTREAM_ID_REGEX.source} and must not be "local"`,
      );
    }
    if (ids.has(id))
      throw new Error(`${at}: duplicate id "${id}"; use a unique id for every upstream`);
    if (typeof type !== "string" || !getUpstreamAdapterFactory(type)) {
      throw new Error(
        `${at} (${id}): unknown adapter type; choose one of: ${listUpstreamAdapterTypes().join(", ")}`,
      );
    }
    if (token !== undefined) {
      if (typeof token !== "string" || token.trim() === "") {
        throw new Error(`${at} (${id}): field "token" must be a non-empty string`);
      }
      if (tokenEnv !== undefined) {
        throw new Error(`${at} (${id}): set either "token" or "tokenEnv", not both`);
      }
    }
    if (
      tokenEnv !== undefined &&
      (typeof tokenEnv !== "string" || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(tokenEnv))
    ) {
      throw new Error(`${at} (${id}): field "tokenEnv" must be an environment variable name`);
    }
    if (typeof tokenEnv === "string" && !process.env[tokenEnv]) {
      throw new Error(`${at} (${id}): set the configured token environment variable ${tokenEnv}`);
    }

    // `id`, `type`, `token` and `tokenEnv` have all been checked above.
    const config = { ...entry, id, type: type.toLowerCase(), tokenEnv } as UpstreamConfig;
    let adapter: UpstreamAdapter;
    try {
      adapter = getUpstreamAdapterFactory(config.type)!(config);
    } catch (err) {
      throw new Error(`${at} (${id}): ${(err as Error).message}`);
    }
    ids.add(id);
    result.push({ config, adapter });
  }
  return result;
}
