/**
 * Parses a skill reference string into its components.
 * Format: "<author>/<name>[@version]"
 */
export interface SkillRef {
  author: string;
  name: string;
  version?: string;
}

export function parseRef(raw: string): SkillRef {
  const atIndex = raw.indexOf('@');
  const refPart = atIndex === -1 ? raw : raw.slice(0, atIndex);
  const version = atIndex === -1 ? undefined : raw.slice(atIndex + 1);

  const parts = refPart.split('/');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error(
      `Invalid skill ref: "${raw}". Expected format: <author>/<name>[@version]`,
    );
  }

  return { author: parts[0], name: parts[1], version };
}

/** CLI configuration persisted to ~/.skillkitrc.json */
export interface CliConfig {
  token?: string;
  registry?: string;
}
