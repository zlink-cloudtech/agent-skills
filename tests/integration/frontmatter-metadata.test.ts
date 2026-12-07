import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  detectLegacyFrontmatter,
  normalizeMetadata,
  parseSkillMd,
  readSkillManifest,
  setDraftFlag,
} from "../../cli/src/lib/skill-frontmatter.js";
import {
  parseFrontmatter as parseBackendFrontmatter,
  readSkillManifest as readBackendSkillManifest,
} from "../../backend/src/lib/skill-frontmatter.js";
import type { SkillManifest } from "../../cli/src/types/skill.js";

const tempDirs: string[] = [];

function makeSkillDir(content: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "skill-frontmatter-"));
  tempDirs.push(dir);
  fs.writeFileSync(path.join(dir, "SKILL.md"), content, "utf8");
  return dir;
}

function manifest(body: string): string {
  return `---\n${body.trimEnd()}\n---\n\n# Body\n`;
}

const NESTED = manifest(`
name: canonical-skill
description: Canonical nested manifest
license: MIT
metadata:
  organization: acme
  author: acme-author
  version: "1.2.3"
  homepage: https://example.com/canonical-skill
  tags:
    - alpha
    - beta
  files:
    - references/guide.md
  draft: false
`);

const LEGACY = manifest(`
name: canonical-skill
organization: acme
description: Canonical nested manifest
version: "1.2.3"
author: acme-author
license: MIT
homepage: https://example.com/canonical-skill
tags: [alpha, beta]
files: [references/guide.md]
draft: false
`);

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("frontmatter metadata block", () => {
  it("parses the canonical nested layout", async () => {
    const expected: Partial<SkillManifest> = {
      name: "canonical-skill",
      description: "Canonical nested manifest",
      license: "MIT",
      organization: "acme",
      author: "acme-author",
      version: "1.2.3",
      homepage: "https://example.com/canonical-skill",
      tags: ["alpha", "beta"],
      files: ["references/guide.md"],
      draft: false,
    };

    await expect(readSkillManifest(makeSkillDir(NESTED))).resolves.toMatchObject(expected);
    await expect(readBackendSkillManifest(makeSkillDir(NESTED))).resolves.toMatchObject(expected);
  });

  it("still parses legacy flat manifests identically", async () => {
    const nested = await readSkillManifest(makeSkillDir(NESTED));
    const legacy = await readSkillManifest(makeSkillDir(LEGACY));
    const backendLegacy = await readBackendSkillManifest(makeSkillDir(LEGACY));

    expect(legacy).toEqual(nested);
    expect(backendLegacy).toEqual(nested);
  });

  it("prefers nested values when a field exists in both locations", async () => {
    const dir = makeSkillDir(
      manifest(`
name: canonical-skill
description: Canonical nested manifest
license: MIT
version: "0.0.1"
metadata:
  author: nested-author
  version: "2.0.0"
  homepage: https://example.com/canonical-skill
  tags: []
`),
    );

    const parsed = await readSkillManifest(dir);
    expect(parsed.version).toBe("2.0.0");
    expect(parsed.author).toBe("nested-author");
  });

  it("tolerates a sequence of single-key mappings and merges it", async () => {
    const dir = makeSkillDir(
      manifest(`
name: canonical-skill
description: Sequence metadata
license: MIT
metadata:
  - organization: acme
  - author: acme-author
  - version: "3.1.4"
  - homepage: https://example.com/canonical-skill
  - tags: []
`),
    );

    await expect(readSkillManifest(dir)).resolves.toMatchObject({
      organization: "acme",
      author: "acme-author",
      version: "3.1.4",
      tags: [],
    });
    await expect(readBackendSkillManifest(dir)).resolves.toMatchObject({ version: "3.1.4" });
  });

  it("rejects a non-mapping metadata value", async () => {
    const dir = makeSkillDir(
      manifest(`
name: canonical-skill
description: Broken metadata
license: MIT
metadata: not-a-mapping
`),
    );

    await expect(readSkillManifest(dir)).rejects.toThrow("SKILL.md metadata must be a mapping");
    await expect(readBackendSkillManifest(dir)).rejects.toThrow(
      "SKILL.md metadata must be a mapping",
    );
  });

  it("rejects sequence entries that are not single-key mappings", async () => {
    const dir = makeSkillDir(
      manifest(`
name: canonical-skill
description: Broken metadata
license: MIT
metadata:
  - organization: acme
    author: acme-author
`),
    );

    await expect(readSkillManifest(dir)).rejects.toThrow(
      "SKILL.md metadata entries must be single-key mappings",
    );
  });

  it("rejects name, description, and license under metadata", async () => {
    const dir = makeSkillDir(
      manifest(`
name: canonical-skill
description: Reserved fields
license: MIT
metadata:
  license: Apache-2.0
  version: "1.0.0"
`),
    );

    await expect(readSkillManifest(dir)).rejects.toThrow(
      'SKILL.md field "license" must be top-level, not under metadata',
    );
    await expect(readBackendSkillManifest(dir)).rejects.toThrow(
      'SKILL.md field "license" must be top-level, not under metadata',
    );
  });

  it("reports missing required metadata fields with the existing messages", async () => {
    const dir = makeSkillDir(
      manifest(`
name: canonical-skill
description: Missing version
license: MIT
metadata:
  author: acme-author
`),
    );

    await expect(readSkillManifest(dir)).rejects.toThrow(
      "SKILL.md frontmatter is missing required field: version",
    );
  });

  it("prefers metadata.tags, then hermes tags, then legacy top-level tags", async () => {
    const nestedTags = makeSkillDir(
      manifest(`
name: canonical-skill
description: Tags precedence
license: MIT
metadata:
  version: "1.0.0"
  author: acme-author
  tags: [nested]
  hermes:
    tags: [hermes]
`),
    );
    const hermesTags = makeSkillDir(
      manifest(`
name: canonical-skill
description: Tags precedence
license: MIT
metadata:
  version: "1.0.0"
  author: acme-author
  hermes:
    tags: [hermes]
`),
    );
    const legacyTags = makeSkillDir(
      manifest(`
name: canonical-skill
description: Tags precedence
license: MIT
version: "1.0.0"
author: acme-author
tags: [legacy]
`),
    );

    await expect(readSkillManifest(nestedTags)).resolves.toMatchObject({ tags: ["nested"] });
    await expect(readSkillManifest(hermesTags)).resolves.toMatchObject({ tags: ["hermes"] });
    await expect(readSkillManifest(legacyTags)).resolves.toMatchObject({ tags: ["legacy"] });
  });

  it("ignores unknown metadata keys without failing", async () => {
    const dir = makeSkillDir(
      manifest(`
name: canonical-skill
description: Custom metadata
license: MIT
metadata:
  version: "1.0.0"
  author: acme-author
  customField: arbitrary
`),
    );

    await expect(readSkillManifest(dir)).resolves.toMatchObject({
      name: "canonical-skill",
      version: "1.0.0",
    });
  });

  it("detects legacy layouts", () => {
    const nested = parseSkillMd(NESTED).frontmatter;
    const legacy = parseSkillMd(LEGACY).frontmatter;

    expect(detectLegacyFrontmatter(nested)).toBe(false);
    expect(detectLegacyFrontmatter(legacy)).toBe(true);
  });

  it("writes the draft flag in the layout the document uses", () => {
    const nested = parseSkillMd(NESTED).frontmatter;
    setDraftFlag(nested, true);
    expect((nested.metadata as Record<string, unknown>).draft).toBe(true);
    expect(nested.draft).toBeUndefined();

    const legacy = parseSkillMd(LEGACY).frontmatter;
    setDraftFlag(legacy, true);
    expect(legacy.draft).toBe(true);
  });

  it("normalizes absent metadata to an empty mapping", () => {
    expect(normalizeMetadata(undefined)).toEqual({});
    expect(normalizeMetadata(null)).toEqual({});
  });

  it("exposes a raw frontmatter parser from the backend package", () => {
    const parsed = parseBackendFrontmatter(NESTED);
    expect(parsed).not.toBeNull();
    expect((parsed!.metadata as Record<string, unknown>).version).toBe("1.2.3");
    expect(parseBackendFrontmatter("no frontmatter here")).toBeNull();
  });
});
