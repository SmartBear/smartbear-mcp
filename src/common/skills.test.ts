import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { McpServer } from "@modelcontextprotocol/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  attachSkills,
  getSkillsCatalog,
  resetSkillsCatalogForTests,
} from "./skills";

function writeSkill(root: string, path: string, name: string) {
  const dir = join(root, path);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "SKILL.md"),
    `---\nname: ${name}\ndescription: Test skill ${name}.\n---\n# ${name}\n`,
  );
}

describe("skills", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "mcp-skills-"));
    vi.stubEnv("MCP_SKILLS_DIR", dir);
    resetSkillsCatalogForTests();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    resetSkillsCatalogForTests();
    rmSync(dir, { recursive: true, force: true });
  });

  it("serves skills from any team folder, regardless of owner", async () => {
    writeSkill(dir, "team-a/alpha", "alpha");
    writeSkill(dir, "team-b/beta", "beta");
    const catalog = await getSkillsCatalog();
    expect(catalog?.entries.map((e) => e.uri)).toEqual([
      "skill://team-a/alpha/SKILL.md",
      "skill://team-b/beta/SKILL.md",
    ]);
  });

  it("skips an invalid skill but keeps serving the rest", async () => {
    writeSkill(dir, "team-a/alpha", "alpha");
    writeSkill(dir, "team-a/wrong", "not-the-folder-name");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const catalog = await getSkillsCatalog();
    expect(catalog?.entries.map((e) => e.uri)).toEqual([
      "skill://team-a/alpha/SKILL.md",
    ]);
  });

  it("is disabled by MCP_SKILLS_DISABLED", async () => {
    writeSkill(dir, "team-a/alpha", "alpha");
    vi.stubEnv("MCP_SKILLS_DISABLED", "true");
    expect(await getSkillsCatalog()).toBeUndefined();
  });

  it("does nothing when the folder is missing", async () => {
    vi.stubEnv("MCP_SKILLS_DIR", join(dir, "nope"));
    const server = new McpServer({ name: "t", version: "1" });
    await expect(attachSkills(server)).resolves.toBeUndefined();
  });

  it("attaches to a server without throwing", async () => {
    writeSkill(dir, "team-a/alpha", "alpha");
    const server = new McpServer({ name: "t", version: "1" });
    await expect(attachSkills(server)).resolves.toBeUndefined();
  });
});
