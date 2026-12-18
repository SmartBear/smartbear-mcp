import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { McpServer } from "@modelcontextprotocol/server";
import type { SkillCatalog } from "@modelcontextprotocol/server/ext/skills";
import { loadSkills } from "@modelcontextprotocol/server/ext/skills/node";

/**
 * Serves agent skills (MCP skills extension, SEP-2640) from the `skills/`
 * folder. This module is deliberately product-agnostic: it serves whatever
 * folders it finds, so any team can add and maintain skills there (see
 * skills/README.md) without touching server code.
 */

/** `skills/` ships next to `dist/`; this file lives at dist/common/ or src/common/. */
const DEFAULT_SKILLS_DIR = fileURLToPath(
  new URL("../../skills", import.meta.url),
);

export function isSkillsDisabled(): boolean {
  return process.env.MCP_SKILLS_DISABLED?.toLowerCase().trim() === "true";
}

export function getSkillsDir(): string {
  return process.env.MCP_SKILLS_DIR?.trim() || DEFAULT_SKILLS_DIR;
}

let catalogPromise: Promise<SkillCatalog | undefined> | undefined;

/**
 * Loads the catalog once per process (the catalog is shared by every server
 * instance, including the per-request ones in HTTP mode). Never throws: skills
 * are an optional extra, so a bad folder must not stop the server.
 */
export function getSkillsCatalog(): Promise<SkillCatalog | undefined> {
  catalogPromise ??= (async () => {
    const dir = getSkillsDir();
    if (isSkillsDisabled() || !existsSync(dir)) {
      return undefined;
    }
    try {
      return await loadSkills(dir, {
        onWarning: ({ path, message }) =>
          console.error(`[skills] ${path}: ${message}`),
      });
    } catch (error) {
      console.error("[skills] failed to load skills:", error);
      return undefined;
    }
  })();
  return catalogPromise;
}

/** Attach the skills catalog to a server. Must run before the server connects. */
export async function attachSkills(server: McpServer): Promise<void> {
  const catalog = await getSkillsCatalog();
  if (catalog && catalog.entries.length > 0) {
    catalog.attach(server);
  }
}

/** For tests: forget the memoized catalog so env changes take effect. */
export function resetSkillsCatalogForTests(): void {
  catalogPromise = undefined;
}
