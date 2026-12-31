/**
 * Safe extraction of upstream archives.
 */
import fs from "node:fs";
import * as tar from "tar";

/** Entry types allowed in upstream archives; links could point outside the skill. */
const ALLOWED_TYPES = new Set(["File", "OldFile", "ContigFile", "Directory"]);

/**
 * Extract a gzipped tarball into `destDir`, dropping the first `strip` path components.
 * Throws when the archive contains symbolic links, hard links or device entries.
 * tar already refuses absolute paths and `..` components.
 */
export async function extractArchive(file: string, destDir: string, strip: number): Promise<void> {
  await fs.promises.mkdir(destDir, { recursive: true });
  let rejected: string | undefined;
  let expandedSize = 0;
  let entries = 0;
  await tar.x({
    file,
    cwd: destDir,
    strip,
    strict: true,
    filter: (entryPath, entry) => {
      const archiveEntry = entry as { type?: string; size?: number };
      const type = archiveEntry.type ?? "File";
      expandedSize += archiveEntry.size ?? 0;
      if (++entries > 20_000 || expandedSize > 100 * 1024 * 1024) {
        rejected ??= "archive expanded size or entry count exceeds limit";
        return false;
      }
      if (!ALLOWED_TYPES.has(type)) {
        rejected ??= `${entryPath} (${type})`;
        return false;
      }
      return true;
    },
  });
  if (rejected) {
    throw new Error(`archive contains a disallowed entry: ${rejected}`);
  }
}
