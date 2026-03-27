/**
 * Brand configuration loader and active-profile resolver.
 * Reads brand.config.yaml and validates the structure.
 */
import fs from 'node:fs';
import yaml from 'js-yaml';

export interface BrandProfile {
  org_name: string;
  project_name: string;
  npm_scope: string;
  npm_cli_package: string;
  npm_registry_package: string;
  npm_tests_package: string;
  repo_url: string;
  docker_image: string;
  helm_oci_registry?: string;
  wiki_url?: string;
  logo_url?: string;
  logo_path?: string;
  maintainer_name?: string;
  maintainer_url?: string;
}

export interface BrandConfig {
  active: string;
  profiles: Record<string, BrandProfile>;
}

/** Load and validate brand.config.yaml from the given path. */
export async function loadBrandConfig(configPath: string): Promise<BrandConfig> {
  let raw: string;
  try {
    raw = await fs.promises.readFile(configPath, 'utf-8');
  } catch {
    throw new Error(`Cannot read brand config file: ${configPath}`);
  }

  const doc = yaml.load(raw) as Record<string, unknown>;

  if (!doc || typeof doc !== 'object') {
    throw new Error('brand.config.yaml must be a YAML mapping');
  }

  if (typeof doc['active'] !== 'string' || !doc['active']) {
    throw new Error('brand.config.yaml: "active" must be a non-empty string');
  }

  const profiles = doc['profiles'];
  if (!profiles || typeof profiles !== 'object' || Array.isArray(profiles)) {
    throw new Error('brand.config.yaml: "profiles" must be a YAML mapping');
  }

  if (Object.keys(profiles as object).length === 0) {
    throw new Error('brand.config.yaml: at least one profile must be defined');
  }

  const active = doc['active'] as string;
  if (!(active in (profiles as Record<string, unknown>))) {
    throw new Error(
      `brand.config.yaml: active profile "${active}" is not defined in profiles`,
    );
  }

  return {
    active,
    profiles: profiles as Record<string, BrandProfile>,
  };
}

/**
 * Return the profile for the given override name, or the active profile if
 * no override is specified.
 */
export function resolveActiveProfile(config: BrandConfig, profileOverride?: string): BrandProfile {
  const name = profileOverride ?? config.active;
  if (!(name in config.profiles)) {
    throw new Error(`Profile "${name}" does not exist in brand.config.yaml`);
  }
  return config.profiles[name];
}
