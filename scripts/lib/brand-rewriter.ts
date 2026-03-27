/**
 * Brand file rewrite engine.
 * Performs deterministic, safe literal-string replacement in files.
 * Supports dry-run mode and generates a simple diff summary.
 */
import fs from 'node:fs';
import path from 'node:path';

export interface RewriteOptions {
  /** When true, compute changes but do NOT write to disk. */
  dryRun: boolean;
}

export interface RewriteResult {
  /** Whether the file content would change (or did change). */
  changed: boolean;
  /** Number of replacement occurrences. */
  replacements: number;
  /** Simple before-after diff summary (lines containing the change). */
  diff?: string;
}

/** Repository root — used for path-safety checks. */
export const REPO_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');

/**
 * Assert that `filePath` is inside `repoRoot`.
 * Throws if the resolved path is outside the root — prevents write path traversal.
 */
export function assertSafeTarget(filePath: string, repoRoot: string = REPO_ROOT): void {
  const resolved = path.resolve(filePath);
  if (!resolved.startsWith(repoRoot + path.sep) && resolved !== repoRoot) {
    throw new Error(`Path safety violation: ${filePath} is outside repository root (${repoRoot})`);
  }
}

/**
 * Rewrite all occurrences of `oldValue` with `newValue` in the given file.
 * Writes atomically (temp file + rename) to avoid corruption.
 *
 * @throws if the file is unwriteable.
 */
export async function rewriteFile(
  filePath: string,
  oldValue: string,
  newValue: string,
  opts: RewriteOptions,
): Promise<RewriteResult> {
  const resolved = path.resolve(filePath);

  const original = await fs.promises.readFile(filePath, 'utf-8');

  if (!original.includes(oldValue)) {
    return { changed: false, replacements: 0 };
  }

  // Count replacements and build diff summary
  let count = 0;
  const diffLines: string[] = [];
  const lines = original.split('\n');
  for (const line of lines) {
    if (line.includes(oldValue)) {
      count++;
      diffLines.push(`- ${line}`);
      diffLines.push(`+ ${line.split(oldValue).join(newValue)}`);
    }
  }

  const updated = original.split(oldValue).join(newValue);
  const diff = diffLines.join('\n');

  if (opts.dryRun) {
    return { changed: true, replacements: count, diff };
  }

  // Atomic write: write to a temp file next to the target, then rename.
  const dir = path.dirname(resolved);
  const tmpFile = path.join(dir, `.brand-rewrite-${process.pid}-${Date.now()}.tmp`);
  try {
    await fs.promises.writeFile(tmpFile, updated, 'utf-8');
    await fs.promises.rename(tmpFile, resolved);
  } catch (err) {
    // Clean up temp file on failure
    await fs.promises.unlink(tmpFile).catch(() => {});
    throw err;
  }

  return { changed: true, replacements: count, diff };
}
