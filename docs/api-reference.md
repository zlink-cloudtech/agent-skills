# API Reference — Skills Registry

**Status**: Stable | **Last Updated**: 2026-03-22  
**Base URL**: Configurable via `SKILLKIT_REGISTRY` env var or `~/.skillkitrc.json`. Default: `https://registry.skills.zlink.dev`

All responses use `Content-Type: application/json` unless noted. Request bodies use `multipart/form-data` for upload.

---

## Authentication

Bearer token authentication. The token is configured via the `REGISTRY_TOKEN` environment variable on the server.

| Endpoint | Auth Required | Condition |
|----------|--------------|-----------|
| `GET /skills` | No (default) | Required when `REGISTRY_PUBLIC_READ=false` |
| `GET /skills/:author/:name` | No (default) | Required when `REGISTRY_PUBLIC_READ=false` |
| `GET /skills/:author/:name/:version` | No (default) | Required when `REGISTRY_PUBLIC_READ=false` |
| `GET /skills/:author/:name/:version/download` | No (default) | Required when `REGISTRY_PUBLIC_READ=false` |
| `POST /skills` | **Always required** | Validated against `REGISTRY_TOKEN` |

**Request header:**
```
Authorization: Bearer <token>
```

**Unauthorized response:**
```
HTTP/1.1 401 Unauthorized
Content-Type: application/json

{ "error": "Unauthorized" }
```

---

## Endpoints

### GET /skills

List all published skills. Optionally filter by name or tag.

**Query parameters:**

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `search` | string | No | Case-insensitive filter on skill `name` and `tags` |

**Success `200 OK`:**
```json
[
  {
    "name": "anthropics/mcp-builder",
    "latestVersion": "2.1.0",
    "description": "Guides for building high-quality MCP servers",
    "author": "anthropics",
    "tags": ["mcp", "agent", "tools"]
  }
]
```

Type: `SkillSummary[]`. Returns `[]` for an empty registry (never 404).

---

### POST /skills

Upload a new skill version package. **Authentication always required.**

**Request:**
```
POST /skills
Authorization: Bearer <token>
Content-Type: multipart/form-data
```

| Form field | Type | Required | Description |
|------------|------|----------|-------------|
| `tarball` | file | Yes | The skill package. Standard extension: `.skill`; `.tgz` remains accepted for compatibility. Maximum size: **10 MB**. |

The server extracts `SKILL.md` from the uploaded archive to read the manifest. The manifest must
include `metadata.homepage` holding an absolute `http` or `https` URL; uploads without it are
rejected with `400 Bad Request`. Manifests are stored in the canonical nested layout; legacy flat
manifests are still accepted on upload.

**Success `201 Created`:**
```json
{
  "name": "anthropics/mcp-builder",
  "version": "1.0.0",
  "sha256": "e3b0c44298fc1c149afb4c8996fb92427ae41e4649b934ca495991b7852b855"
}
```

**Error responses:**

| Status | Condition | Body |
|--------|-----------|------|
| `400 Bad Request` | Missing package, invalid `SKILL.md`, name format mismatch | `{ "error": "<reason>" }` |
| `401 Unauthorized` | Missing or invalid Bearer token | `{ "error": "Unauthorized" }` |
| `409 Conflict` | Same `name` + `version` already exists (versions are immutable) | `{ "error": "Version already exists" }` |
| `413 Payload Too Large` | Package exceeds 10 MB | `{ "error": "File too large" }` |
| `500 Internal Server Error` | Unhandled server-side error | `{ "error": "Internal server error" }` |

> [!NOTE]
> The CLI (`skillkit publish`) enforces the `draft` flag client-side before sending the request. If `SKILL.md` contains `metadata.draft: true`, the CLI prompts for confirmation and writes `metadata.draft: false` locally before packaging and publishing. The registry itself does not inspect the `draft` field.

---

### GET /skills/:author/:name

List all available versions for a skill, sorted by semantic version descending.

**Path parameters:**

| Parameter | Description |
|-----------|-------------|
| `author` | Skill author namespace (e.g., `anthropics`) |
| `name` | Skill name (e.g., `mcp-builder`) |

**Success `200 OK`:**
```json
{
  "name": "anthropics/mcp-builder",
  "versions": [
    {
      "version": "2.1.0",
      "description": "Guides for building high-quality MCP servers",
      "author": "anthropics",
      "tags": ["mcp", "agent", "tools"],
      "license": "MIT",
      "publishedAt": "2026-03-21T10:00:00Z",
      "sha256": "abc123..."
    },
    {
      "version": "1.0.0",
      "description": "Initial release",
      "author": "anthropics",
      "tags": ["mcp"],
      "license": "MIT",
      "publishedAt": "2026-01-15T08:00:00Z",
      "sha256": "def456..."
    }
  ]
}
```

The first element in `versions` is the **latest** version (highest semver). Type: `{ name: string; versions: SkillVersion[] }`.

**Error `404 Not Found`:**
```json
{ "error": "Skill not found" }
```

---

### GET /skills/:author/:name/:version

Get metadata for a specific version.

**Path parameters:**

| Parameter | Description |
|-----------|-------------|
| `author` | Skill author namespace |
| `name` | Skill name |
| `version` | Exact semver string (e.g., `1.0.0`) |

**Success `200 OK`:**
```json
{
  "name": "anthropics/mcp-builder",
  "version": "1.0.0",
  "description": "Guides for building high-quality MCP servers",
  "author": "anthropics",
  "tags": ["mcp", "agent"],
  "license": "MIT",
  "files": ["SKILL.md", "references/"],
  "publishedAt": "2026-01-15T08:00:00Z",
  "sha256": "e3b0c44298fc1c149afb4c8996fb92427ae41e4649b934ca495991b7852b855"
}
```

Type: `SkillManifest & { sha256: string; publishedAt: string }`.

**Error `404 Not Found`:**
```json
{ "error": "Version not found" }
```

---

### GET /skills/:author/:name/:version/download

Stream the skill package as a binary download.

**Path parameters:** Same as `GET /skills/:author/:name/:version`.

**Success `200 OK`:**
```
Content-Type: application/octet-stream
Content-Disposition: attachment; filename="skill.skill"

[binary skill package data]
```

**Error `404 Not Found`:**
```json
{ "error": "Version not found" }
```

---

## CLI Download Integrity Protocol

The CLI follows this sequence to ensure download integrity (SHA256 verification):

1. `GET /skills/:author/:name/:version` → obtain expected `sha256`
2. `GET /skills/:author/:name/:version/download` → stream package to a temp file
3. Compute SHA256 of the downloaded temp file using `node:crypto`
4. Compare computed hash against expected hash from step 1
5. If mismatch → delete temp file, report error, exit non-zero
6. If match → unpack the package into the destination agent directory

---

## HTTP Status Code Reference

| Code | Meaning |
|------|---------|
| `200` | Success (GET) |
| `201` | Created — skill uploaded successfully |
| `400` | Bad request — invalid manifest or missing required fields |
| `401` | Unauthorized — missing or invalid Bearer token |
| `404` | Not found — skill or version doesn't exist |
| `409` | Conflict — version already exists (semver immutability) |
| `413` | Payload too large — package exceeds 10 MB limit |
| `500` | Internal server error — unhandled server-side failure |

---

## Type Definitions

The **on-disk** manifest keeps only `name`, `description`, and `license` at the top level; every
other field is nested under `metadata`:

```yaml
---
name: mcp-builder
description: ...
license: MIT
metadata:
  organization: anthropics
  author: anthropics
  version: "1.2.0"
  homepage: https://github.com/anthropics/skills
  tags: [mcp, protocol]
---
```

API responses use the **normalized flat shape** below (the server flattens `metadata` when
reading and re-nests it when writing).

```typescript
interface SkillSummary {
  name: string;           // "<author>/<skill-name>"
  latestVersion: string;  // highest semver from all published versions
  description: string;
  author: string;
  tags: string[];
  homepage?: string;      // canonical http(s) URL of the latest version
}

interface SkillVersion {
  version: string;        // semver
  description: string;
  author: string;
  tags: string[];
  license: string;
  homepage?: string;      // canonical http(s) URL
  publishedAt: string;    // ISO 8601 UTC timestamp
  sha256: string;         // hex SHA256 of the uploaded package
}

interface SkillManifest {
  name: string;           // plain skill slug, matches ^[a-z0-9_-]+$
  organization?: string;  // optional owning namespace
  version: string;        // semver
  description: string;
  author: string;
  tags: string[];
  license: string;
  homepage?: string;      // required on upload; absolute http(s) URL
  files?: string[];       // optional explicit inclusion list
}
```

Source of truth for these types: `backend/src/types/skill.ts`.

---

## Sync Command Routes (FR-020 to FR-023)

The `skillkit sync` command uses the existing REST endpoints — there are no additional routes. Sync orchestrates multiple calls to `GET /skills/:author/:name` (version resolution) and `GET /skills/:author/:name/:version/download` (package streaming) in sequence, one per entry in `.skillkit.yaml`.

- **FR-020**: Batch install reads `.skillkit.yaml` and calls download logic for each entry.
- **FR-021**: Version resolution: if no version specified, uses `GET /:author/:name` → takes `versions[0]` (highest semver).
- **FR-022**: Partial failures accumulate; sync continues remaining entries; exits `1` if any failed.
- **FR-023**: `skillkit sync init` creates a `.skillkit.yaml` template — no server call required.

## Upstream Skill References

All four skill GET endpoints use the qualified namespace in the existing `:author` path segment. For example, `GET /skills/company-1%3Ademo-org/my-skill/1.0.0/download` returns the cached skill bytes. A skill from an upstream has `name: "company-1:demo-org/my-skill"` in list responses. Directly published skills retain their original names. Versions and skill summaries include the optional `source` object for imported skills. Upstream skills without a declared version use the literal version `unknown`; a missing licence is recorded as `UNKNOWN`.

```json
{
  "source": {
    "upstream": "company-1",
    "type": "github",
    "url": "https://github.com/demo-org/skills/tree/main/skills/my-skill"
  }
}
```

A local upload whose effective namespace (organization or author) contains `:` or an unsafe path segment is rejected with `400`. Deleting a cached version uses the existing DELETE endpoint; future synchronization may restore the version.

## Upstream Management

Both endpoints require the registry Bearer token when `REGISTRY_TOKEN` is configured. They manage the configured upstreams in the server's YAML configuration.

### GET /upstreams

Returns `200` with the state of each upstream. An empty array represents a registry without configured upstreams.

```json
{
  "upstreams": [
    {
      "id": "company-1",
      "type": "github",
      "running": false,
      "lastRunAt": "2026-04-01T12:00:00.000Z",
      "lastSuccessAt": "2026-04-01T12:00:01.000Z",
      "counts": { "imported": 3, "skipped": 0, "invalid": 0, "failed": 0 },
      "issues": []
    }
  ]
}
```

`lastError`, `lastRunAt` and `lastSuccessAt` are optional. `issues` contains up to 50 `{ ref, reason }` records for the latest pull. Credentials are excluded. `counts` describes the latest pull: `skipped` includes versions already cached when the source reports no change since the previous run (for example an unchanged GitHub commit).

### POST /upstreams/:id/sync

Requests a pull for the given upstream. Returns `202` with `{ "id": "company-1", "running": true }`. Requests for an already-running upstream share the current pull. An unknown id returns `404`. Poll `GET /upstreams` for completion.
