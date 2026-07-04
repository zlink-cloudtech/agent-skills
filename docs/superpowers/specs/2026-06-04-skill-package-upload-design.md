# Skill Package Upload Design

## Summary

Standardize skill distribution around an explicit package artifact while preserving compatibility with the current tarball-based registry implementation.

The user-visible package format becomes `.skill`, while the underlying container remains a gzip-compressed tar archive. `skillkit upload` must support both skill directories and prebuilt package files, and a new `skillkit pack` command must make package creation an explicit first-class workflow. Download and install continue to unpack the same archive contents, but documentation and CLI messaging must consistently describe the flow as package-based rather than directory-based.

## Problem

The current platform already behaves internally like a package system:

- the CLI packs a skill directory into a tarball before upload
- the registry accepts multipart tarball uploads and stores archive files
- download/install fetches an archive and unpacks it locally

However, the user-facing contract is inconsistent:

- `skillkit upload` is documented and parameterized primarily as a directory upload command
- there is no explicit `skillkit pack` command even though packaging is already a core behavior
- some docs and skill guidance still describe the old packaging model or older manifest terminology
- the platform exposes `.tgz` as the dominant artifact format even though a domain-specific package extension would better express intent

This mismatch makes packaging feel like an implementation detail rather than the main unit of distribution.

## Goals

- Introduce `.skill` as the standard user-visible skill package extension.
- Keep the actual package container as tar.gz for minimal implementation churn.
- Add `skillkit pack <dir>` as an explicit package creation command.
- Update `skillkit upload <path>` to accept both skill directories and package files.
- Preserve compatibility with existing `.tgz` package inputs and stored registry artifacts.
- Align CLI output, docs, and `skills/anthropics/skill-creator` guidance around the package-first workflow.
- Keep registry API shape and storage model stable unless a touched path requires a local adjustment.

## Non-Goals

- Creating a new binary package format distinct from tar.gz.
- Introducing a new registry upload endpoint or changing the multipart API contract.
- Changing install directory layout for downloaded skills.
- Migrating historical registry storage from existing `.tgz` artifacts.
- Redesigning the manifest schema beyond package-related wording corrections that are already in scope for touched docs.

## Approaches Considered

### Approach A: Keep `.tgz` as the standard artifact

Continue exposing tarballs directly and only improve docs around packaging.

This is rejected because it does not solve the user-facing semantics problem. A `.tgz` file communicates compression format, not domain intent.

### Approach B: Introduce `.skill` as a new container format

Create a custom package format and update registry, upload, and download flows around it.

This is rejected because the change adds complexity without meaningful product value. The platform already has a working tar.gz package path.

### Approach C: Use `.skill` as a domain extension over tar.gz

Expose `.skill` as the standard file extension while keeping package contents compatible with the existing tar.gz archive format.

This is the recommended approach because it improves user-facing semantics, preserves compatibility, and keeps implementation scope focused.

## Recommended Design

### Package Identity

The standard skill package artifact uses the `.skill` extension.

Examples:

- `anthropics-skill-creator-2.1.0.skill`
- `zlink-cloudtech-remote-host-1.0.0.skill`

The file contents remain a gzip-compressed tar archive. Package handling logic must not depend on the extension alone when reading a file; it should validate by attempting to inspect or extract the archive.

### CLI Contract

#### `skillkit pack <dir> [--out <path>]`

This new command explicitly packages a skill directory.

Rules:

- input must be a skill directory containing a valid `SKILL.md`
- default output name must be `<namespace>-<name>-<version>.skill`
- `--out` may override the output path and extension
- command performs packaging only; it does not upload

#### `skillkit upload <path>`

This command becomes a unified upload entry point.

Accepted inputs:

- a skill directory
- a `.skill` package
- a `.tgz` package for backward compatibility

Behavior:

- when given a directory, the CLI packages it first, then uploads the resulting package
- when given a `.skill` file, the CLI validates and uploads it directly
- when given a `.tgz` file, the CLI treats it as a compatible legacy package and uploads it directly

### Visible Workflow and Messaging

The CLI must make packaging explicit in user-visible output.

Directory upload flow:

1. `Packing skill...`
2. `Created package <path>`
3. `Uploading package <path>...`
4. success or failure output

Package upload flow:

1. `Using package <path>`
2. `Uploading package <path>...`
3. success or failure output

Download/install messaging should consistently describe package download and unpack steps rather than implying directory transfer from the registry.

### Registry Behavior

The registry keeps the same logical responsibilities:

- accept multipart binary uploads
- extract `SKILL.md` from the uploaded archive for validation
- store the archive plus manifest metadata
- stream the stored archive back on download

The registry must accept uploads regardless of whether the original filename ends in `.skill` or `.tgz`, as long as the content is a valid gzip tar archive.

No new API endpoints are required.

### Download and Install

Download/install remains archive-based:

1. fetch package stream from the registry
2. verify checksum
3. unpack archive into the target skill directory
4. record installation metadata

The main change is terminology and package naming, not the extraction model.

## Validation and Error Semantics

### Input Validation

`skillkit pack` must reject inputs that are not valid skill directories.

`skillkit upload` must branch validation by input type:

- directory: validate as a skill directory before packaging
- `.skill` or `.tgz`: validate as a package archive before upload when feasible, or fail with a package-specific error if the registry rejects it
- any other path type or extension: reject immediately with a clear error

### Error Messages

Errors should reflect the user input shape rather than internal implementation details.

Examples:

- `Error: cannot package skill from <dir>: <reason>`
- `Error: invalid skill package <file>: <reason>`
- `Error: failed to upload <file>: HTTP 409: Version already exists`
- `Error: failed to unpack skill package: <reason>`

The CLI should not describe package handling as raw tar operations in its main UX unless the detail is necessary for debugging.

## Compatibility Strategy

Compatibility is handled at two layers.

### User-Facing Standard

- `.skill` is the standard package extension
- docs, examples, and CLI messaging should present `.skill` as the default artifact
- `.tgz` is documented as a legacy-compatible package input

### Runtime Compatibility

- existing stored tarball artifacts remain valid
- registry storage layout does not require migration
- upload continues accepting `.tgz`
- extraction logic continues to work on tar.gz content independent of extension

## Impacted Areas

### CLI

- add a new `pack` command
- refactor packaging logic into a reusable package-oriented helper surface
- update upload command to accept directory and package inputs
- update download/install messaging to use package terminology where touched

### Registry

- keep current upload and download endpoints
- ensure package handling and response metadata are extension-agnostic where needed
- optionally improve content disposition or filenames returned by download if a touched path already controls that behavior

### Documentation

- update README usage examples
- update quickstart and API reference
- update any packaging or manifest wording still referring to old directory-first or `skill.json`-first behavior in touched docs

### `skills/anthropics/skill-creator`

- align packaging guidance with the real CLI contract
- describe `skillkit pack` as the explicit package creation step
- describe `skillkit upload <dir-or-package>` as the publish entry point
- prefer `.skill` in examples and treat `.tgz` as compatibility-only

## Data Flow

### Pack

1. read and validate `SKILL.md`
2. resolve file inclusion list
3. create tar.gz archive
4. write archive using `.skill` extension
5. return package path

### Upload From Directory

1. validate skill directory
2. pack to a temporary or explicit `.skill` artifact
3. upload package via multipart request
4. clean up temporary package if generated implicitly

### Upload From Package

1. validate package path and allowed extension
2. upload package via multipart request

### Download and Install

1. download registry archive stream
2. persist temporary package file
3. verify checksum
4. unpack into install directory
5. record metadata

## Testing Strategy

Implementation should cover the smallest set of tests that decisively protect the new contract.

### CLI Tests

- `skillkit pack <dir>` creates a `.skill` file
- `skillkit upload <dir>` packages first, then uploads
- `skillkit upload <file.skill>` uploads directly
- `skillkit upload <file.tgz>` still uploads successfully
- unsupported extensions fail early with package-specific errors

### Registry Tests

- upload succeeds when the multipart filename ends in `.skill`
- upload still succeeds when the multipart filename ends in `.tgz`
- stored archive remains downloadable and valid for installation

### Install Tests

- downloaded packages still unpack into the correct target directory
- checksum verification behavior remains unchanged

### Documentation Coverage

- core product docs present `.skill` as the standard package artifact
- `skill-creator` examples reflect the package-first workflow

## Risks

- Package naming changes may leak into tests or docs that currently assert `.tgz` filenames.
- Some code paths may implicitly assume directory-only upload semantics and need a narrow refactor to accept package files cleanly.
- If download response headers currently hardcode a tarball filename, package naming may become inconsistent unless those headers are updated together.
- Docs may still contain stale `skill.json` wording in touched areas if packaging updates are applied too narrowly.

## Acceptance Criteria

- `skillkit pack <dir>` exists and writes a `.skill` artifact.
- `skillkit upload <path>` accepts a skill directory, a `.skill` file, and a legacy `.tgz` file.
- Directory upload visibly reports packaging before upload.
- `.skill` is the standard artifact described in user-facing docs.
- Existing tar.gz registry storage and install behavior remain compatible without data migration.
- `skills/anthropics/skill-creator` packaging guidance matches the implemented CLI workflow.