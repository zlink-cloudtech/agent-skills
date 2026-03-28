/**
 * Profile field validators.
 * Validates required fields, URL format, npm scope format, and logo path safety.
 * Addresses H2: rejects profiles where both logo_url and logo_path are provided.
 */
import path from "node:path";
import type { BrandProfile } from "./brand-config.js";

function isValidUrl(value: string): boolean {
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
}

const REQUIRED_STRING_FIELDS: Array<keyof BrandProfile> = [
  "org_name",
  "project_name",
  "npm_scope",
  "npm_cli_package",
  "npm_registry_package",
  "npm_tests_package",
  "repo_url",
  "docker_image",
];

const URL_FIELDS: Array<keyof BrandProfile> = [
  "repo_url",
  "wiki_url",
  "logo_url",
  "maintainer_url",
];

/**
 * Validate a brand profile, throwing a descriptive error on the first violation.
 */
export function validateProfile(profile: BrandProfile): void {
  // Required fields must be non-empty strings
  for (const field of REQUIRED_STRING_FIELDS) {
    const value = profile[field];
    if (!value || typeof value !== "string") {
      throw new Error(
        `Brand profile validation error: "${field}" is required and must be a non-empty string`,
      );
    }
  }

  // npm_scope must start with @
  if (!profile.npm_scope.startsWith("@")) {
    throw new Error(
      `Brand profile validation error: "npm_scope" must start with "@" (got: "${profile.npm_scope}")`,
    );
  }

  // URL fields must be valid URLs when provided
  for (const field of URL_FIELDS) {
    const value = profile[field];
    if (value && typeof value === "string" && !isValidUrl(value)) {
      throw new Error(
        `Brand profile validation error: "${field}" must be a valid URL (got: "${value}")`,
      );
    }
  }

  // logo_path must be a relative path when provided
  if (profile.logo_path && typeof profile.logo_path === "string") {
    if (path.isAbsolute(profile.logo_path)) {
      throw new Error(
        `Brand profile validation error: "logo_path" must be a relative path within the repository (got: "${profile.logo_path}")`,
      );
    }
  }

  // H2: reject profiles where both logo_url and logo_path are provided
  if (profile.logo_url && profile.logo_path) {
    throw new Error(
      'Brand profile validation error: "logo_url" and "logo_path" are mutually exclusive — provide only one',
    );
  }
}
