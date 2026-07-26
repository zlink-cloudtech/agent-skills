# Skillkit Publish/Unpublish Command Rename Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace skillkit upload/delete with publish/unpublish as the only supported command names, while preserving behavior parity and updating tests, completion, and docs.

**Architecture:** Keep backend protocol and registry client behavior unchanged. Perform a CLI surface rename by introducing publish/unpublish command modules based on existing upload/delete logic, rewiring root command registration, and removing old command exposure. Validate through focused integration tests and full completion script assertions.

**Tech Stack:** TypeScript, Commander.js, Vitest, pnpm workspaces, shell completion generators (bash/zsh/fish/powershell).

## Global Constraints

- Hard replacement only: old command names upload/delete must not remain as aliases.
- No backend API changes: keep POST /skills and DELETE /skills/:author/:name/:version unchanged.
- No package/auth model changes: keep .skill/.tgz acceptance and current token/--no-auth behavior unchanged.
- Update completion for all four shells in one commit: bash, zsh, fish, powershell.
- Update integration tests and user-facing docs/examples in the same implementation.

---

## File Map

| Action | File | Responsibility |
|--------|------|----------------|
| Modify | cli/src/index.ts | Register publish/unpublish and remove upload/delete wiring |
| Create | cli/src/commands/publish.ts | New publish command implementation (ported from upload) |
| Create | cli/src/commands/unpublish.ts | New unpublish command implementation (ported from delete) |
| Delete | cli/src/commands/upload.ts | Remove old command module |
| Delete | cli/src/commands/delete.ts | Remove old command module |
| Modify | cli/src/commands/completion.ts | Rename command entries and completion branches |
| Modify | tests/integration/upload.test.ts | Convert to publish command coverage |
| Modify | tests/integration/delete.test.ts | Convert to unpublish command coverage |
| Modify | tests/integration/completion.test.ts | Assert publish/unpublish are present and upload/delete are absent |
| Modify | README.md | Rename command examples |
| Modify | AGENTS.md | Rename command table and references |
| Modify | docs/quickstart.md | Rename publish/unpublish examples |
| Modify | docs/api-reference.md | Rename CLI examples |
| Modify | docs/scripts/push-skills.md | Rename script-invoked command examples |
| Modify | scripts/PUSH_SKILLS.md | Rename script-invoked command examples |
| Modify | scripts/README.md | Rename script-invoked command examples |

---

### Task 1: Convert Integration Tests to New CLI Surface (TDD Red Stage)

**Files:**
- Modify: tests/integration/upload.test.ts
- Modify: tests/integration/delete.test.ts
- Modify: tests/integration/completion.test.ts

**Interfaces:**
- Consumes: registerPublish(program: Command): void
- Consumes: registerUnpublish(program: Command): void
- Produces: failing test expectations that require publish/unpublish and reject upload/delete in completion output

- [ ] **Step 1: Update upload integration tests to target publish**

In tests/integration/upload.test.ts, replace upload imports/invocations:

```typescript
import { registerPublish } from "../../cli/src/commands/publish.js";

async function runPublish(args: string[]): Promise<void> {
  const program = new Command().exitOverride();
  registerPublish(program);
  await program.parseAsync(["node", "skillkit", ...args]);
}
```

Replace all command invocations from:

```typescript
await runUpload(["upload", skillDir]);
```

to:

```typescript
await runPublish(["publish", skillDir]);
```

- [ ] **Step 2: Update delete integration tests to target unpublish**

In tests/integration/delete.test.ts, replace imports/invocations:

```typescript
import { registerPublish } from "../../cli/src/commands/publish.js";
import { registerUnpublish } from "../../cli/src/commands/unpublish.js";
```

Rename helper and command strings:

```typescript
await program.parseAsync(["node", "skillkit", "publish", MOCK_SKILL_DIR]);
await program.parseAsync(["node", "skillkit", "unpublish", "anthropics/mock-skill@0.1.0", "--force"]);
```

Update the top-level suite title to:

```typescript
describe("skillkit unpublish", () => {
```

- [ ] **Step 3: Update completion test command lists and negative checks**

In tests/integration/completion.test.ts:

```typescript
const commands = [
  "download",
  "publish",
  "pack",
  "list",
  "show",
  "init",
  "config",
  "sync",
  "installed",
  "unpublish",
  "completion",
];
```

Also add explicit negative assertions in the command-list tests:

```typescript
expect(stdout).not.toContain("upload");
expect(stdout).not.toContain("delete");
```

- [ ] **Step 4: Run targeted tests and verify they fail before implementation**

Run:

```bash
cd /home/wang_hongqi/Documents/work/zlink-cloudtech/scaffold-aicoding/repos/agent-skills
pnpm --filter=@zlink-cloudtech/skillkit-tests exec vitest run tests/integration/upload.test.ts tests/integration/delete.test.ts tests/integration/completion.test.ts
```

Expected: FAIL with module resolution or unknown command failures referencing publish/unpublish command modules not yet implemented.

- [ ] **Step 5: Commit red tests**

```bash
git add tests/integration/upload.test.ts tests/integration/delete.test.ts tests/integration/completion.test.ts
git commit -m "test(cli): rename integration surface to publish/unpublish"
```

---

### Task 2: Implement publish/unpublish Commands and Root Wiring (Green Stage)

**Files:**
- Create: cli/src/commands/publish.ts
- Create: cli/src/commands/unpublish.ts
- Modify: cli/src/index.ts
- Delete: cli/src/commands/upload.ts
- Delete: cli/src/commands/delete.ts

**Interfaces:**
- Consumes: readConfig(), RegistryClient.uploadSkill(), RegistryClient.deleteSkill(), parseRef(), readSkillManifest()
- Produces: registerPublish(program: Command): void
- Produces: registerUnpublish(program: Command): void

- [ ] **Step 1: Implement publish command by porting upload logic**

Create cli/src/commands/publish.ts with this exported surface:

```typescript
/** skillkit publish <path> */
export function registerPublish(program: Command): void {
  program
    .command("publish <path>")
    .description("Package and publish a skill to the registry")
    .option("--no-auth", "Skip auth token requirement (dev only)")
    .action(async (inputPath: string, options: { auth?: boolean }) => {
      // same behavior as former registerUpload
    });
}
```

Inside action, preserve current behavior exactly:

- token/--no-auth handling
- directory validation and draft prompt
- package file acceptance for .skill/.tgz
- upload via RegistryClient.uploadSkill
- cleanup temp package in finally

- [ ] **Step 2: Implement unpublish command by porting delete logic**

Create cli/src/commands/unpublish.ts with this exported surface:

```typescript
/** skillkit unpublish <ref> --force */
export function registerUnpublish(program: Command): void {
  program
    .command("unpublish <ref>")
    .description("Remove a specific published skill version from the registry")
    .option("--force", "Confirm unpublish (required)")
    .action(async (ref: string, options: { force?: boolean }) => {
      // same behavior as former registerDelete
    });
}
```

Behavior to keep unchanged:

- reject local: refs
- require @version
- require --force
- require config token
- call RegistryClient.deleteSkill

- [ ] **Step 3: Rewire CLI root registration and remove old command modules**

In cli/src/index.ts, replace imports and registrations:

```typescript
import { registerPublish } from "./commands/publish.js";
import { registerUnpublish } from "./commands/unpublish.js";

registerPublish(program);
registerUnpublish(program);
```

Remove old imports/registrations for registerUpload/registerDelete and delete files:

- cli/src/commands/upload.ts
- cli/src/commands/delete.ts

- [ ] **Step 4: Re-run focused tests for publish/unpublish**

Run:

```bash
pnpm --filter=@zlink-cloudtech/skillkit-tests exec vitest run tests/integration/upload.test.ts tests/integration/delete.test.ts
```

Expected: PASS for publish/unpublish integration suites.

- [ ] **Step 5: Commit implementation**

```bash
git add cli/src/index.ts cli/src/commands/publish.ts cli/src/commands/unpublish.ts cli/src/commands/upload.ts cli/src/commands/delete.ts tests/integration/upload.test.ts tests/integration/delete.test.ts
git commit -m "feat(cli): replace upload/delete with publish/unpublish commands"
```

---

### Task 3: Update Completion Generators and Completion Tests

**Files:**
- Modify: cli/src/commands/completion.ts
- Modify: tests/integration/completion.test.ts

**Interfaces:**
- Consumes: registerCompletion(program: Command): void
- Produces: completion output containing publish/unpublish in bash/zsh/fish/powershell

- [ ] **Step 1: Rename top-level command entries in all shell templates**

In cli/src/commands/completion.ts, update command declarations in each shell section.

Representative replacements:

```typescript
"upload" -> "publish"
"delete" -> "unpublish"
```

Update associated help text:

```text
publish: Package and publish a skill directory or package
unpublish: Remove a specific published skill version
```

- [ ] **Step 2: Rename command-specific option blocks**

In each shell branch, rename command cases:

- bash case block: publish) and unpublish)
- zsh _arguments block: publish) and unpublish)
- fish complete rules: __fish_seen_subcommand_from publish/unpublish
- powershell switch cases: 'publish' and 'unpublish'

Keep option semantics unchanged:

- publish keeps --no-auth
- unpublish keeps --force

- [ ] **Step 3: Finalize completion test assertions for rename semantics**

In tests/integration/completion.test.ts, ensure each shell command-list test includes:

```typescript
expect(stdout).toContain("publish");
expect(stdout).toContain("unpublish");
expect(stdout).not.toContain("upload");
expect(stdout).not.toContain("delete");
```

- [ ] **Step 4: Run completion-only integration tests**

Run:

```bash
pnpm --filter=@zlink-cloudtech/skillkit-tests exec vitest run tests/integration/completion.test.ts
```

Expected: PASS with all shell completion assertions green.

- [ ] **Step 5: Commit completion changes**

```bash
git add cli/src/commands/completion.ts tests/integration/completion.test.ts
git commit -m "feat(cli): rename completion command surface to publish/unpublish"
```

---

### Task 4: Rename Docs/Script References and Run Final Verification

**Files:**
- Modify: README.md
- Modify: AGENTS.md
- Modify: docs/quickstart.md
- Modify: docs/api-reference.md
- Modify: docs/scripts/push-skills.md
- Modify: scripts/PUSH_SKILLS.md
- Modify: scripts/README.md

**Interfaces:**
- Consumes: final CLI command names publish/unpublish
- Produces: documentation and script guidance consistent with the final command surface

- [ ] **Step 1: Replace command examples in core docs**

Apply these text replacements in all listed docs:

```text
skillkit upload <path> -> skillkit publish <path>
skillkit delete <ref> --force -> skillkit unpublish <ref> --force
```

- [ ] **Step 2: Update script usage docs to match command rename**

In script-focused docs, update narrative and example output snippets so automation references publish (and unpublish where applicable) only.

- [ ] **Step 3: Run focused regression checks**

Run:

```bash
pnpm --filter=@zlink-cloudtech/skillkit build
pnpm --filter=@zlink-cloudtech/skillkit-tests exec vitest run tests/integration/upload.test.ts tests/integration/delete.test.ts tests/integration/completion.test.ts
pnpm --filter=@zlink-cloudtech/skillkit lint
```

Expected:

- Vitest suites PASS
- CLI type-check lint PASS

- [ ] **Step 4: Sanity-check old commands are not exposed**

Run:

```bash
pnpm --filter=@zlink-cloudtech/skillkit exec node bin/skillkit.js --help
```

Expected:

- help output contains publish and unpublish
- help output does not contain upload or delete

- [ ] **Step 5: Commit docs and verification**

```bash
git add README.md AGENTS.md docs/quickstart.md docs/api-reference.md docs/scripts/push-skills.md scripts/PUSH_SKILLS.md scripts/README.md
git commit -m "docs(cli): rename upload/delete references to publish/unpublish"
```

---

## Self-Review Checklist

- Spec coverage: all required areas are mapped to tasks (command modules, root wiring, completion, tests, docs).
- Placeholder scan: no TBD/TODO markers and each code-changing step includes concrete snippets.
- Type consistency: exported names are registerPublish/registerUnpublish across tests, root registration, and command files.
