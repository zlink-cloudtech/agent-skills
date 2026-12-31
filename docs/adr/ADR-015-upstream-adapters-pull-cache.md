# ADR-015: Read-Only Upstream Adapters and Pull Cache

**Status**: Accepted

## Context

The registry needs to consume skills stored in multiple upstream repositories and package registries. Clients need one skill API and stable identifiers for skills from each source.

## Decision

- Register upstream adapters by type with a shared read-only interface to list skills and materialize a version.
- Configure each upstream with a unique `id` used as the registry namespace prefix.
- Periodically pull versions into filesystem storage and support authenticated manual pulls and status queries.
- Validate and package every imported skill through the registry model. Persist the source and maintain immutable versions.
- Serve requests from the local store, using the same protocol for direct publications and imported skills.

## Consequences

Clients can access cached versions during upstream outages. The same skill name and version can exist in several upstreams. Upstream package formats, authentication and discovery rules are localized to their adapters. Adapters fill registry-owned metadata that the external skill format omits: a missing version becomes `unknown`, a missing licence becomes `UNKNOWN`, author and homepage default to the upstream source, and tags default to an empty list. Storage usage grows as historical versions accumulate. GitHub history is accumulated by subsequent pulls from the configured ref. Each registry instance with synchronization enabled schedules its own pulls.