import { describe, it, expect } from "vitest";
import { buildCatalogEntry } from "../../cli/src/lib/catalog.js";
import type { SkillCatalogEntry } from "../../cli/src/lib/catalog.js";

/**
 * Phase 2 — Foundation tests for SkillCatalogEntry builder function
 * T004: isInstalled computation, downloadCountDisplay from actual count, fallback description cases.
 */
describe("buildCatalogEntry()", () => {
  const baseInput = {
    author: "anthropics",
    name: "mcp-builder",
    latestVersion: "1.2.0",
    description: "A skill for building MCP servers",
  };

  describe("isInstalled computation", () => {
    it("returns isInstalled=true when skill is in meta store", () => {
      const entry = buildCatalogEntry(baseInput, { installedVersion: "1.2.0" });
      expect(entry.isInstalled).toBe(true);
    });

    it("returns isInstalled=true even when a different version is installed", () => {
      const entry = buildCatalogEntry(baseInput, { installedVersion: "1.0.0" });
      expect(entry.isInstalled).toBe(true);
    });

    it("returns isInstalled=false when no version is installed", () => {
      const entry = buildCatalogEntry(baseInput, { installedVersion: undefined });
      expect(entry.isInstalled).toBe(false);
    });

    it("returns isInstalled=false when installedVersion is empty string", () => {
      const entry = buildCatalogEntry(baseInput, { installedVersion: "" });
      expect(entry.isInstalled).toBe(false);
    });
  });

  describe("downloadCountDisplay", () => {
    it("returns — for downloadCountDisplay when downloads is undefined", () => {
      const entry = buildCatalogEntry(baseInput, { installedVersion: undefined });
      expect(entry.downloadCountDisplay).toBe("—");
    });

    it("returns — when all fields are present but downloads is not provided", () => {
      const entry = buildCatalogEntry(baseInput, { installedVersion: "1.2.0" });
      expect(entry.downloadCountDisplay).toBe("—");
    });

    it("returns the download count as a string when downloads is 0", () => {
      const entry = buildCatalogEntry(
        { ...baseInput, downloads: 0 },
        { installedVersion: undefined },
      );
      expect(entry.downloadCountDisplay).toBe("0");
    });

    it("returns the download count as a string when downloads is a positive number", () => {
      const entry = buildCatalogEntry(
        { ...baseInput, downloads: 42 },
        { installedVersion: undefined },
      );
      expect(entry.downloadCountDisplay).toBe("42");
    });
  });

  describe("fallback description", () => {
    it("uses provided description when available", () => {
      const entry = buildCatalogEntry(baseInput, { installedVersion: undefined });
      expect(entry.description).toBe("A skill for building MCP servers");
    });

    it("returns fallback string when description is undefined", () => {
      const input = { ...baseInput, description: undefined };
      const entry = buildCatalogEntry(input, { installedVersion: undefined });
      expect(entry.description).toBeTruthy();
      expect(typeof entry.description).toBe("string");
      expect(entry.description.length).toBeGreaterThan(0);
    });

    it("returns fallback string when description is empty string", () => {
      const input = { ...baseInput, description: "" };
      const entry = buildCatalogEntry(input, { installedVersion: undefined });
      expect(entry.description).toBeTruthy();
      expect(entry.description).not.toBe("");
    });
  });

  describe("ref and fields construction", () => {
    it("constructs ref as author/name", () => {
      const entry = buildCatalogEntry(baseInput, { installedVersion: undefined });
      expect(entry.ref).toBe("anthropics/mcp-builder");
    });

    it("sets name and author correctly", () => {
      const entry = buildCatalogEntry(baseInput, { installedVersion: undefined });
      expect(entry.name).toBe("mcp-builder");
      expect(entry.author).toBe("anthropics");
    });

    it("sets latestVersion correctly", () => {
      const entry = buildCatalogEntry(baseInput, { installedVersion: undefined });
      expect(entry.latestVersion).toBe("1.2.0");
    });
  });

  describe("return type compliance", () => {
    it("returns all required SkillCatalogEntry fields", () => {
      const entry: SkillCatalogEntry = buildCatalogEntry(baseInput, {
        installedVersion: undefined,
      });
      const requiredFields: (keyof SkillCatalogEntry)[] = [
        "ref",
        "name",
        "author",
        "latestVersion",
        "description",
        "downloadCountDisplay",
        "isInstalled",
      ];
      for (const field of requiredFields) {
        expect(entry).toHaveProperty(field);
      }
    });
  });
});
