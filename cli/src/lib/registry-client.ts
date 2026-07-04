import fs from "node:fs";
import path from "node:path";
import type { SkillSummary, SkillVersion, SkillManifest } from "../types/skill.js";

// Re-export backend types for use in CLI (avoids duplication)
export type { SkillSummary, SkillVersion, SkillManifest };

/**
 * Thin HTTP wrapper over the registry REST API.
 * All methods throw on non-2xx responses with a human-readable message.
 */
export class RegistryClient {
  constructor(
    private readonly baseUrl: string,
    private readonly token?: string,
  ) {}

  private get authHeaders(): Record<string, string> {
    return this.token ? { Authorization: `Bearer ${this.token}` } : {};
  }

  /** Wraps fetch to convert ECONNREFUSED/network errors into human-readable messages. */
  private async fetch(url: string, init?: RequestInit): Promise<Response> {
    try {
      return await fetch(url, init);
    } catch (err) {
      if (err instanceof TypeError) {
        throw new Error(`Registry unavailable at ${this.baseUrl}: ${err.message}`);
      }
      throw err;
    }
  }

  private async assertOk(res: Response): Promise<void> {
    if (!res.ok) {
      let errorBody: { error?: string } = {};
      try {
        errorBody = (await res.json()) as { error?: string };
      } catch {
        // non-JSON response
      }
      throw new Error(`HTTP ${res.status}: ${errorBody.error ?? res.statusText}`);
    }
  }

  /** FR-011 */
  async listSkills(search?: string): Promise<SkillSummary[]> {
    const url = new URL("/skills", this.baseUrl);
    if (search) url.searchParams.set("search", search);
    const res = await this.fetch(url.toString(), { headers: this.authHeaders });
    await this.assertOk(res);
    return res.json() as Promise<SkillSummary[]>;
  }

  /** FR-012 */
  async listVersions(author: string, name: string): Promise<SkillVersion[]> {
    const url = `${this.baseUrl}/skills/${encodeURIComponent(author)}/${encodeURIComponent(name)}`;
    const res = await this.fetch(url, { headers: this.authHeaders });
    await this.assertOk(res);
    const data = (await res.json()) as { name: string; versions: SkillVersion[] };
    return data.versions;
  }

  /** FR-013 */
  async getVersion(
    author: string,
    name: string,
    version: string,
  ): Promise<SkillManifest & { sha256: string; publishedAt: string; downloads?: number }> {
    const url = `${this.baseUrl}/skills/${encodeURIComponent(author)}/${encodeURIComponent(name)}/${encodeURIComponent(version)}`;
    const res = await this.fetch(url, { headers: this.authHeaders });
    await this.assertOk(res);
    return res.json() as Promise<
      SkillManifest & { sha256: string; publishedAt: string; downloads?: number }
    >;
  }

  /** FR-014 — returns a ReadableStream for piping to disk */
  async downloadTarball(author: string, name: string, version: string): Promise<ReadableStream> {
    const url = `${this.baseUrl}/skills/${encodeURIComponent(author)}/${encodeURIComponent(name)}/${encodeURIComponent(version)}/download`;
    const res = await this.fetch(url, { headers: this.authHeaders });
    await this.assertOk(res);
    if (!res.body) throw new Error("No response body from registry");
    return res.body;
  }

  /** FR-015 — multipart upload */
  async uploadSkill(
    tarballPath: string,
  ): Promise<{ name: string; version: string; sha256: string }> {
    const url = `${this.baseUrl}/skills`;
    const buffer = await fs.promises.readFile(tarballPath);
    const blob = new Blob([buffer], { type: "application/gzip" });
    const formData = new FormData();
    formData.append("tarball", blob, path.basename(tarballPath));

    const res = await this.fetch(url, {
      method: "POST",
      headers: this.authHeaders,
      body: formData,
    });
    await this.assertOk(res);
    return res.json() as Promise<{ name: string; version: string; sha256: string }>;
  }

  /** Delete a specific skill version from the registry. Requires auth. */
  async deleteSkill(author: string, name: string, version: string): Promise<void> {
    const url = `${this.baseUrl}/skills/${encodeURIComponent(author)}/${encodeURIComponent(name)}/${encodeURIComponent(version)}`;
    const res = await this.fetch(url, {
      method: "DELETE",
      headers: this.authHeaders,
    });
    await this.assertOk(res);
  }
}
