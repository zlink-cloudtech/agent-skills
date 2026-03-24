# ADR-008: `node:crypto` and `node:fs` for Core I/O

**Status**: Accepted  
**Date**: 2026-03-22  
**Deciders**: zlink-cloudtech team

---

## Context

The platform needs to compute SHA256 hashes of skill tarballs and perform filesystem read/write operations for both storage and CLI operations. Several third-party libraries exist for both tasks.

## Decision

Use Node.js built-in modules exclusively for these operations:

- **`node:crypto`** — SHA256 hash computation (streaming via `createHash('sha256')`)
- **`node:fs/promises`** — All filesystem operations (reads, writes, directory creation, file stats)

No additional npm packages are introduced for hashing or file I/O.

## Rationale

- Both `crypto` and `fs` are stable, well-documented built-ins available in all Node.js ≥ 20 environments.
- No extra dependencies means no supply-chain attack surface for these core operations.
- `node:crypto` SHA256 streaming is efficient for large files (processes chunks without loading the full file into memory).
- `node:fs/promises` provides modern async/await-friendly APIs for all required operations.
- The `node:` prefix is used throughout to make built-in module usage explicit and distinguish from npm packages.

## Alternatives Considered

- **`hasha` or `crypto-js`**: Third-party modules that wrap `node:crypto`. No benefit over using `crypto` directly.
- **`fs-extra`**: Adds convenience methods but introduces a dependency for operations well-covered by `node:fs/promises`.
- **`graceful-fs`**: Retry logic for filesystem operations. Not needed for the access patterns in this codebase (no EMFILE risk in single-process server).

## Consequences

- **Positive**: Zero additional dependencies for core I/O and hashing operations.
- **Positive**: No supply-chain risk for the most security-sensitive operations.
- **Positive**: Stable, long-term supported APIs.
- **Negative**: `node:crypto.timingSafeEqual` requires `Buffer` inputs with equal lengths — callers must handle length checks before comparison (handled in `auth.ts`).
