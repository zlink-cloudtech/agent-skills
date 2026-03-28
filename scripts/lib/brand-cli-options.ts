/**
 * Shared CLI option parsing for brand scripts.
 * Provides --profile, --activate, --dry-run flag parsing.
 */

export interface BrandCliOptions {
  profile?: string;
  activate: boolean;
  dryRun: boolean;
}

/**
 * Parse brand-related CLI options from process.argv.
 */
export function parseBrandCliOptions(argv: string[] = process.argv.slice(2)): BrandCliOptions {
  const profileArg = argv
    .find((a) => a.startsWith("--profile="))
    ?.split("=")
    .slice(1)
    .join("=");
  const activate = argv.includes("--activate");
  const dryRun = argv.includes("--dry-run");
  return { profile: profileArg, activate, dryRun };
}
