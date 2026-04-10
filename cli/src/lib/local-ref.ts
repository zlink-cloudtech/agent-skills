/**
 * Utilities for handling "local:<name>" skill references.
 *
 * Commands that accept skills refs (download, show, add, sync) all need to:
 *   1. Detect the "local:" prefix
 *   2. Strip it to get the bare directory name used for lookup in skills.local/
 *
 * Centralising this here avoids the same startsWith + slice being duplicated
 * across every command file.
 */

const LOCAL_PREFIX = "local:" as const;

/**
 * Returns the bare skill name when `ref` starts with "local:", otherwise null.
 *
 * @example
 * parseLocalRef("local:my-tool")   // → "my-tool"
 * parseLocalRef("author/skill")    // → null
 */
export function parseLocalRef(ref: string): string | null {
  return ref.startsWith(LOCAL_PREFIX) ? ref.slice(LOCAL_PREFIX.length) : null;
}
