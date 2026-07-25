# Skillkit Publish/Unpublish Command Rename Design

## Summary

Rename the external CLI commands from `upload`/`delete` to `publish`/`unpublish` for terminology alignment, while preserving existing packaging, auth, registry API, and runtime behavior.

This is an intentional breaking change at the CLI surface:

- remove `skillkit upload <path>` and replace with `skillkit publish <path>`
- remove `skillkit delete <ref> --force` and replace with `skillkit unpublish <ref> --force`
- do not keep compatibility aliases for old command names

## Problem

Current command names are functionally correct but semantically uneven:

- publishing a skill uses `upload`
- removing a published skill uses `delete`

The product language and user expectation are better matched by the pair `publish` / `unpublish`.

## Goals

- Expose `publish` and `unpublish` as the only command names for these actions.
- Keep success/error behavior equivalent to current `upload`/`delete` flows.
- Update completion scripts, tests, docs, and helper scripts in the same change.
- Minimize implementation risk by reusing existing command internals and registry client methods.

## Non-Goals

- No registry API changes (`POST /skills`, `DELETE /skills/:author/:name/:version` remain unchanged).
- No packaging format changes (`.skill` and `.tgz` handling remains unchanged).
- No auth model changes.
- No migration/compatibility shim for old command names.

## Approaches Considered

### Approach A: Keep old names and only adjust docs

Rejected. This does not satisfy the requirement to align command semantics.

### Approach B: Add new names while keeping old aliases

Rejected for this task. Although safer for migration, it leaves dual command surface and conflicts with the requested hard replacement.

### Approach C: Hard replace with publish/unpublish only

Recommended and selected.

- clear external contract
- no long-term alias maintenance
- straightforward test and completion updates

## Recommended Design

## Command Surface

- Add `skillkit publish <path>`.
- Add `skillkit unpublish <ref> --force`.
- Remove registration for `upload` and `delete`.
- Remove command descriptions and completions for `upload`/`delete`.

## Component Boundaries

### CLI root registration

- update command wiring in `cli/src/index.ts`:
  - `registerUpload` -> `registerPublish`
  - `registerDelete` -> `registerUnpublish`

### Publish command implementation

- base implementation on current upload behavior:
  - directory input: validate manifest, optional draft confirmation, package, upload
  - file input: accept `.skill` and `.tgz`, upload directly
  - preserve `--no-auth` option
- update user-facing messages to publish terminology.

### Unpublish command implementation

- base implementation on current delete behavior:
  - reject `local:` refs
  - require explicit `@version`
  - require `--force`
  - require token
  - call existing registry delete path
- update user-facing messages to unpublish terminology.

### Completion scripts

Update all shell completion blocks in `cli/src/commands/completion.ts`:

- bash
- zsh
- fish
- powershell

Required updates:

- top-level command lists
- per-command option wiring
- command descriptions
- command-specific completion branches

## Data Flow

## Publish path

1. Parse CLI args for `publish`.
2. Resolve config and auth requirements.
3. Branch by input path type:
   - directory -> package then upload
   - `.skill`/`.tgz` file -> upload
4. Call existing registry client upload method.
5. Emit publish-oriented success/error messages.

## Unpublish path

1. Parse CLI args for `unpublish`.
2. Parse and validate ref.
3. Enforce `@version` and `--force`.
4. Resolve config/token.
5. Call existing registry client delete method.
6. Emit unpublish-oriented success/error messages.

## Error Handling

Error semantics remain equivalent to existing commands.

### Publish

- missing token (unless `--no-auth`) -> exit 1 with token guidance
- missing path / invalid input type -> exit 1
- invalid manifest name -> exit 1
- duplicate version (`409`) -> exit 1 with HTTP detail
- invalid token (`401`) -> exit 1 with HTTP detail

### Unpublish

- `local:` ref provided -> exit 1
- missing `@version` -> exit 1
- missing `--force` -> exit 1
- missing token -> exit 1
- not found version (`404`) -> exit 1
- invalid token (`401`) -> exit 1

## Testing Strategy

Update existing integration tests rather than introducing parallel suites.

### Primary updates

- `tests/integration/upload.test.ts` -> validate `publish` command invocations and messaging.
- `tests/integration/delete.test.ts` -> validate `unpublish` command invocations and messaging.
- `tests/integration/completion.test.ts` -> assert command lists now contain `publish`/`unpublish` and no longer contain `upload`/`delete` in generated scripts.

### Additional guard

- add a top-level help assertion ensuring old command names are absent from CLI help output.

## Documentation Scope

Update all touched docs and script examples that currently mention old command names, including:

- `README.md`
- `AGENTS.md`
- `docs/quickstart.md`
- `docs/api-reference.md`
- script guides under `docs/scripts/`
- references in helper script docs such as `scripts/PUSH_SKILLS.md` and `scripts/README.md`

The wording should consistently use publish/unpublish.

## Risks and Mitigations

### Risk: Existing user scripts break

- This is accepted by design (hard replacement).
- Mitigation: release notes and docs must explicitly call out renamed commands.

### Risk: Completion drift across shells

- Mitigation: keep completion integration tests as required gate.

### Risk: Incomplete documentation rename

- Mitigation: repo-wide search for `skillkit upload` and `skillkit delete` in docs/scripts during implementation.

## Rollout

Single PR rollout is sufficient because no backend protocol change is involved:

1. rename command implementations and registration
2. update completion and tests
3. update docs and script references
4. run focused integration tests for affected command surfaces

## Acceptance Criteria

- CLI accepts `publish` and `unpublish` with current behavior parity.
- CLI no longer exposes `upload` or `delete` commands.
- All four shell completion outputs include `publish`/`unpublish` and exclude `upload`/`delete`.
- Integration tests for publish, unpublish, and completion pass.
- Core docs and script references in this repo are updated to new command names.
