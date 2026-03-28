/**
 * Shared output formatting for brand scripts.
 * Provides consistent console output for apply/preview/check operations.
 */

export type LogLevel = "info" | "success" | "warning" | "error";

/** Write a formatted message to stdout. */
export function log(level: LogLevel, message: string): void {
  const prefix: Record<LogLevel, string> = {
    info: "  ",
    success: "✓ ",
    warning: "⚠ ",
    error: "✗ ",
  };
  const out = level === "error" || level === "warning" ? process.stderr : process.stdout;
  out.write(`${prefix[level]}${message}\n`);
}

/** Print an apply/preview result summary. */
export function printChangeSummary(
  mode: "apply" | "preview",
  changedFiles: number,
  totalReplacements: number,
  files: Array<{ file: string; replacements: number }>,
): void {
  if (totalReplacements === 0) {
    log("info", "No changes detected.");
    return;
  }
  const verb = mode === "apply" ? "changed" : "would change";
  log(
    "success",
    `Brand ${mode}: ${changedFiles} file(s) ${verb}, ${totalReplacements} replacement(s)`,
  );
  for (const f of files) {
    log("info", `${f.file} (${f.replacements} replacement(s))`);
  }
}

/** Print a governance check result. */
export function printCheckResult(
  violations: Array<{ file: string; line: number; value: string; message: string }>,
): void {
  if (violations.length === 0) {
    log("success", "Brand governance check passed.");
    return;
  }
  log("error", `Brand governance check FAILED: ${violations.length} violation(s)`);
  for (const v of violations) {
    log("error", v.message);
  }
  log("info", "Add the unregistered file(s) to brand-inventory.yaml to resolve.");
}
