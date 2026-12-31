/**
 * Field readers for adapter-specific config. Each throws an Error whose message names the
 * field and the expected value; the config loader prefixes it with the upstream id.
 */
import type { UpstreamConfig } from "./adapter.js";

export function requireString(cfg: UpstreamConfig, field: string, hint: string): string {
  const value = cfg[field];
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`field "${field}" is required: ${hint}`);
  }
  return value.trim();
}

export function optionalString(cfg: UpstreamConfig, field: string): string | undefined {
  const value = cfg[field];
  if (value == null) return undefined;
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`field "${field}" must be a non-empty string`);
  }
  return value.trim();
}

export function optionalHttpUrl(cfg: UpstreamConfig, field: string): string | undefined {
  const value = optionalString(cfg, field);
  if (value === undefined) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`field "${field}" must be an absolute http(s) URL`);
  }
  if (
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error(
      `field "${field}" must be an absolute http(s) base URL without credentials, query or fragment`,
    );
  }
  return value;
}

export function requireStringArray(cfg: UpstreamConfig, field: string, hint: string): string[] {
  const value = cfg[field];
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    value.some((v) => typeof v !== "string" || v.trim() === "")
  ) {
    throw new Error(`field "${field}" is required: ${hint}`);
  }
  return (value as string[]).map((v) => v.trim());
}
