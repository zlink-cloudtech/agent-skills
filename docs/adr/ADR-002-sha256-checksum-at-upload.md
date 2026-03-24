# ADR-002: SHA256 Checksum Stored at Upload Time

**Status**: Accepted  
**Date**: 2026-03-22  
**Deciders**: zlink-cloudtech team

---

## Context

Downloaded skill tarballs can be corrupted in transit or tampered with after upload. The CLI must be able to verify the integrity of a downloaded tarball without requiring clients to trust each other.

## Decision

Compute the SHA256 checksum of the tarball (`skill.tgz`) **server-side, at upload time** during `POST /skills`. Store the hex digest alongside `skill.json` in the version directory. Expose the checksum in the `GET /skills/:author/:name/:version` metadata response. The CLI fetches the expected checksum from the metadata endpoint before downloading, then computes and compares after download.

**CLI download integrity protocol:**
1. `GET /:author/:name/:version` → obtain expected `sha256`
2. `GET /:author/:name/:version/download` → stream tarball to temp file
3. Compute SHA256 of temp file
4. Compare computed vs expected; on mismatch delete temp file and exit non-zero

## Rationale

- Computing the hash server-side at upload time ensures **one authoritative value** that all clients compare against, regardless of how the tarball reached them.
- Server-side computation prevents a compromised client from uploading a mismatched hash.
- Combining SHA256 integrity checking with TLS provides both in-transit and at-rest tamper detection.

## Alternatives Considered

- **Compute checksum client-side after download**: Clients would need to agree on a canonical serialisation to produce reproducible hashes. No reference value exists to compare against without a server-stored hash.
- **TLS only**: Protects in-transit integrity but not at-rest integrity (e.g., storage-side corruption or compromise).

## Consequences

- **Positive**: Strong tamper-detection for downloaded tarballs.
- **Positive**: Single authoritative hash per version — no coordination between clients.
- **Negative**: SHA256 computation adds a small overhead to `POST /skills` (negligible for ≤10 MB files).
- **Negative**: If the stored hash is corrupted, downloads will always fail until the version is re-uploaded or the hash is corrected manually.
