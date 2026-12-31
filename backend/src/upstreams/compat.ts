/**
 * Defaults for metadata that the registry defines on top of the open Agent Skills format.
 *
 * The open format only requires `name` and `description`. Most upstream skills therefore
 * omit version, license, tags and homepage. Adapters fill these with deterministic values
 * so every upstream skill passes the registry manifest contract.
 */
import type { SkillManifest } from "../types/skill.js";
import { UNKNOWN_VERSION } from "../lib/skill-frontmatter.js";

/** Values for registry-owned metadata fields when SKILL.md does not set them. */
export const REGISTRY_METADATA_DEFAULTS: Readonly<Partial<SkillManifest>> = {
  version: UNKNOWN_VERSION,
  license: "UNKNOWN",
  tags: [],
};

/** Author fallback when neither the skill nor the upstream names one. */
export const UNKNOWN_AUTHOR = "unknown";
