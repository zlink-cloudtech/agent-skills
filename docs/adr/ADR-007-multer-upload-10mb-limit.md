# ADR-007: Multer for File Upload with 10 MB Limit

**Status**: Accepted  
**Date**: 2026-03-22  
**Deciders**: zlink-cloudtech team

---

## Context

The `POST /skills` endpoint must accept a `multipart/form-data` tarball upload, enforce a maximum file size, and make the uploaded file accessible to the route handler for processing. The backend runs on Express.

## Decision

Use `multer ^1.4.5-lts` as the Express middleware for multipart/form-data upload handling. Configure `diskStorage` to write the tarball to the OS temp directory during upload. Set `limits: { fileSize: 10 * 1024 * 1024 }` (10 MB) to enforce the size constraint before any file bytes are written to permanent storage.

A dedicated error middleware in `app.ts` intercepts multer's `LIMIT_FILE_SIZE` error and returns `413 { "error": "File too large" }`.

## Rationale

- `multer` is the de facto standard for multipart uploads in Express. It is specified in the project constitution.
- The `limits.fileSize` option enforces the 10 MB cap at the streaming layer — multer stops reading the request body and rejects the upload **before any bytes reach permanent storage**, minimising resource use on oversized uploads.
- Using `diskStorage` (temp dir) rather than `memoryStorage` prevents large uploads from exhausting process heap memory.
- The OS temp directory keeps upload staging ephemeral and isolated from permanent skill storage.

## Alternatives Considered

- **`busboy` directly**: Lower-level, more complex to integrate with Express. `multer` provides a more ergonomic abstraction.
- **`memoryStorage`**: Holds the entire file in memory. Rejected because a malicious 10 MB file would exhaust heap; disk is safer.
- **Custom streaming without middleware**: Unnecessary complexity given `multer` handles the use case well.

## Consequences

- **Positive**: Simple Express integration with clear `req.file` access pattern.
- **Positive**: 10 MB limit enforced at streaming layer before permanent writes.
- **Positive**: `diskStorage` prevents memory exhaustion from large uploads.
- **Negative**: Temp files on disk require cleanup on failure paths (handled: route handler deletes temp file on error).
- **Negative**: `multer` is in LTS maintenance mode (v1.4.5-lts); a future version may require migration.
