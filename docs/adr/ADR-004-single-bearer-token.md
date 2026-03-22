# ADR-004: Single Bearer Token for Authentication

**Status**: Accepted  
**Date**: 2026-03-22  
**Deciders**: zlink-cloudtech team

---

## Context

The registry needs to protect write operations (`POST /skills`) from unauthorized uploads. Read operations may optionally be restricted. The registry is a single-team, private/semi-private distribution channel rather than a multi-tenant public service.

## Decision

A single `REGISTRY_TOKEN` environment variable authenticates all write (and optionally read) requests. The token is validated server-side via `crypto.timingSafeEqual` to prevent timing side-channel attacks. There is no per-user, per-skill, or role-based scoping.

On the CLI side, the token is:
1. Read from `SKILLKIT_TOKEN` environment variable (highest priority), or
2. Read from `token` field in `~/.skillkitrc.json` (persisted via `skillkit config set-token`).

If no token is configured at upload time, the CLI exits with a descriptive error and a hint.

## Rationale

Capability-based single-token auth is sufficient for a private single-team registry:
- Minimal operational burden — one secret to rotate.
- No user provisioning, token issuance infrastructure, or complex policy rules needed.
- Multi-tenant auth (JWT, OAuth2, per-user keys) can be layered on in a future version without API-breaking changes.

`crypto.timingSafeEqual` prevents an attacker from inferring the token length or content via response timing differences.

## Alternatives Considered

- **Separate read/write tokens**: Doubles operational burden without meaningful security benefit for a single-author registry.
- **JWT / OAuth2**: Significant implementation and infrastructure overhead. Not warranted for the current user profile and registry scale.
- **Per-user API keys**: Requires a user database and token issuance flow. Future scope.

## Consequences

- **Positive**: Minimal operational complexity; one secret to configure and rotate.
- **Positive**: Timing-safe comparison protects against token enumeration attacks.
- **Negative**: Token rotation revokes access for all clients simultaneously.
- **Negative**: No audit trail for which user performed which action (mitigated in future versions with per-user tokens).
- **Negative**: Sharing the token with team members grants write access to the entire registry.
