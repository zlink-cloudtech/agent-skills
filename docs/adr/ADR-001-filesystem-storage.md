# ADR-001: Filesystem Storage for Skill Artifacts

**Status**: Accepted  
**Date**: 2026-03-22  
**Deciders**: zlink-cloudtech team

---

## Context

The Skills Registry must persist versioned skill tarballs and their manifests between requests. We need a storage backend that is reliable, simple to operate, and easy to debug for an initial single-team registry.

## Decision

Store skill tarballs (`skill.tgz`) and manifests (`skill.json`) on the local filesystem under:

```
backend/storage/skills/<author>/<name>/<version>/
├── skill.json    # manifest + sha256 + publishedAt
└── skill.tgz     # tarball of skill files
```

All filesystem access is encapsulated behind `StorageService` (`backend/src/services/storage.ts`).

## Rationale

A filesystem layout with predictable, human-readable paths:
- Eliminates a database server dependency for a first-version platform
- Makes debugging trivial — files are directly inspectable via the shell
- Maps naturally to the `author/name/version` identity structure
- Keeps the registry server stateless with respect to external infrastructure

`StorageService` provides a clean abstraction boundary. The storage backend can be replaced (e.g., S3-compatible object storage) in a future version by re-implementing this class without changing routes or middleware.

## Alternatives Considered

- **SQLite + blob storage**: Adds a database dependency for a schema that is essentially a nested directory tree. Rejected as over-engineering for this scope.
- **S3-compatible object storage**: Appropriate for production scale but adds infrastructure complexity. Can be added in a future iteration.

## Consequences

- **Positive**: Zero external infrastructure dependencies; files are directly inspectable.
- **Positive**: Easy to back up — a single directory copy.
- **Negative**: Not horizontally scalable — multiple server instances would need shared network storage.
- **Negative**: No built-in full-text search or metadata queries (mitigated by `StorageService` filtering in memory).
