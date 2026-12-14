#!/usr/bin/env node
// Syncs agent skills from the repos listed in skills/sources.json into skills/<dest>/.
// Generic on purpose: it knows nothing about any particular team or product.
//
//   node scripts/sync-skills.mjs [--only <dest>] [--check] [--local <dest>=<path>]...
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const skillsDir = join(root, "skills");
const manifestPath = join(skillsDir, "sources.json");
const lockPath = join(skillsDir, "sources.lock.json");

function parseArgs(argv) {
  const args = { only: null, check: false, local: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--check") args.check = true;
    else if (a === "--only") args.only = argv[++i];
    else if (a === "--local") {
      const [dest, path] = (argv[++i] ?? "").split("=");
      if (!dest || !path) fail("--local expects <dest>=<path>");
      args.local[dest] = resolve(path);
    } else fail(`unknown argument: ${a}`);
  }
  return args;
}

function fail(message) {
  console.error(`skills:sync: ${message}`);
  process.exit(1);
}

const git = (cwd, ...args) =>
  execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  }).trim();

/** Stable hash of a folder's relative paths and contents, to detect drift. */
function hashDir(dir) {
  const h = createHash("sha256");
  const walk = (d, rel) => {
    for (const name of readdirSync(d).sort()) {
      const full = join(d, name);
      const r = rel ? `${rel}/${name}` : name;
      if (statSync(full).isDirectory()) walk(full, r);
      else h.update(r).update("\0").update(readFileSync(full)).update("\0");
    }
  };
  if (existsSync(dir)) walk(dir, "");
  return h.digest("hex");
}

function validateSource(s) {
  if (s.release !== undefined && s.release !== "latest")
    fail(`${s.dest}: "release" must be "latest"`);
  if (s.release && s.ref)
    fail(`${s.dest}: use either "release" or "ref", not both`);
  for (const key of ["dest", "repo", "path"]) {
    if (typeof s[key] !== "string" || !s[key])
      fail(`source is missing "${key}"`);
  }
  if (!s.release && !s.ref)
    fail(`${s.dest}: set "release": "latest" or a "ref"`);
  // dest and path end up in filesystem paths: keep them inside their roots.
  if (!/^[a-z0-9][a-z0-9-]*$/.test(s.dest)) fail(`invalid dest "${s.dest}"`);
  if (s.path.split("/").includes("..")) fail(`invalid path "${s.path}"`);
}

/**
 * Removes top-level keys from a SKILL.md's YAML frontmatter (the key's line and
 * its indented / list continuation lines). Used when upstream frontmatter breaks
 * the skills spec, e.g. `compatibility` must be a string, not a mapping.
 */
function dropFrontmatterKeys(file, keys) {
  const text = readFileSync(file, "utf8");
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return;
  const out = [];
  let dropping = false;
  for (const line of m[1].split(/\r?\n/)) {
    const top = line.match(/^([A-Za-z0-9_-]+):/);
    if (top) dropping = keys.includes(top[1]);
    else if (
      dropping &&
      line !== "" &&
      !/^\s/.test(line) &&
      !line.startsWith("- ")
    )
      dropping = false;
    if (!dropping) out.push(line);
  }
  writeFileSync(file, text.replace(m[1], out.join("\n")));
}

/** Tag of the newest published (non-draft, non-prerelease) GitHub release. */
async function latestReleaseTag(repoUrl) {
  const m = repoUrl.match(/github\.com[/:]([^/]+\/[^/.]+?)(?:\.git)?\/?$/);
  if (!m) fail(`"release": "latest" needs a github.com repo, got ${repoUrl}`);
  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "skills-sync",
  };
  if (process.env.GITHUB_TOKEN)
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(
    `https://api.github.com/repos/${m[1]}/releases/latest`,
    { headers },
  );
  if (!res.ok)
    fail(`${m[1]}: cannot resolve latest release (HTTP ${res.status})`);
  const { tag_name } = await res.json();
  if (!tag_name) fail(`${m[1]}: no published release found`);
  return tag_name;
}

async function fetchSource(source, localPath, tmp) {
  if (localPath) {
    let sha = "local";
    try {
      sha = `local-${git(localPath, "rev-parse", "HEAD")}`;
    } catch {}
    return { dir: localPath, sha };
  }
  const dir = join(tmp, source.dest);
  mkdirSync(dir, { recursive: true });
  git(dir, "init", "-q");
  git(dir, "remote", "add", "origin", source.repo);
  const ref = source.release ? await latestReleaseTag(source.repo) : source.ref;
  git(dir, "fetch", "-q", "--depth", "1", "origin", ref);
  git(dir, "checkout", "-q", "FETCH_HEAD");
  return { dir, ref, sha: git(dir, "rev-parse", "HEAD") };
}

function syncSource(source, upstream, outDir) {
  const base = join(upstream.dir, source.path);
  if (!existsSync(base))
    fail(`${source.dest}: path "${source.path}" not found in ${source.repo}`);
  const exclude = new Set(source.exclude ?? []);
  const names = readdirSync(base).filter(
    (n) =>
      statSync(join(base, n)).isDirectory() &&
      existsSync(join(base, n, "SKILL.md")) &&
      (!source.include || source.include.includes(n)),
  );
  for (const want of source.include ?? []) {
    if (!names.includes(want))
      fail(`${source.dest}: skill "${want}" not found at ${source.path}`);
  }
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  for (const name of names) {
    cpSync(join(base, name), join(outDir, name), {
      recursive: true,
      // Skills are served verbatim; never copy symlinks or excluded folders.
      filter: (src) => {
        const name = src.split(/[\\/]/).pop();
        return (
          !name.startsWith(".") &&
          !exclude.has(name) &&
          !lstatSync(src).isSymbolicLink()
        );
      },
    });
  }
  for (const name of names) {
    if (source.dropFrontmatter?.length) {
      dropFrontmatterKeys(
        join(outDir, name, "SKILL.md"),
        source.dropFrontmatter,
      );
    }
  }
  return names;
}

const args = parseArgs(process.argv.slice(2));
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const lock = existsSync(lockPath)
  ? JSON.parse(readFileSync(lockPath, "utf8"))
  : { sources: {} };
const sources = manifest.sources.filter(
  (s) => !args.only || s.dest === args.only,
);
if (args.only && sources.length === 0)
  fail(`no source with dest "${args.only}"`);

const tmp = mkdtempSync(join(tmpdir(), "skills-sync-"));
let outOfDate = false;
try {
  for (const source of sources) {
    validateSource(source);
    const upstream = await fetchSource(source, args.local[source.dest], tmp);
    const staged = join(tmp, `out-${source.dest}`);
    const names = syncSource(source, upstream, staged);
    const changed = hashDir(staged) !== hashDir(join(skillsDir, source.dest));
    if (args.check) {
      if (changed) {
        outOfDate = true;
        console.error(
          `skills:sync: ${source.dest} is out of date (upstream ${upstream.sha.slice(0, 7)})`,
        );
      }
      continue;
    }
    if (changed) {
      rmSync(join(skillsDir, source.dest), { recursive: true, force: true });
      cpSync(staged, join(skillsDir, source.dest), { recursive: true });
    }
    if (!args.local[source.dest])
      lock.sources[source.dest] = {
        repo: source.repo,
        ref: upstream.ref,
        commit: upstream.sha,
        skills: names,
      };
    console.log(
      `skills:sync: ${source.dest} @ ${upstream.ref ?? "local"} (${upstream.sha.slice(0, 7)}) -> ${names.join(", ")}${changed ? "" : " (unchanged)"}`,
    );
  }
  if (!args.check) {
    for (const dest of Object.keys(lock.sources)) {
      // drop entries removed from the manifest
      if (!manifest.sources.some((s) => s.dest === dest))
        delete lock.sources[dest];
    }
    writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
if (outOfDate) process.exit(1);
