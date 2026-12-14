# Skills

Agent skills served by the MCP server over the MCP skills extension (SEP-2640).
A client discovers them with `skills/list` and reads files with `resources/read`
at `skill://<dest>/<skill-name>/SKILL.md`.

The server is generic: it serves **every** skill found under this folder. Nothing
in the server code knows about any particular product or team.

## Layout

```text
skills/
├── sources.json          # where each team's skills come from (sync manifest)
├── sources.lock.json     # commit each source was last synced at (generated)
└── <dest>/               # one folder per team/source, owned by that team
    └── <skill-name>/     # folder name must equal `name:` in SKILL.md
        ├── SKILL.md
        └── references/…
```

## Adding your team's skills

1. **Skills live in this repo only:** create `skills/<your-team>/<skill-name>/SKILL.md`
   (frontmatter needs `name` equal to the folder name, and `description`), and add a
   `CODEOWNERS` entry for `/skills/<your-team>/`.
2. **Skills live in another repo:** add an entry to `sources.json` and run
   `npm run skills:sync -- --only <dest>`. Commit the result.

| `sources.json` field | Meaning |
| --- | --- |
| `dest` | Folder under `skills/` the source is synced into. Owned entirely by the sync: local edits are overwritten. |
| `repo` | Git URL (or local path) to clone. |
| `release` | `"latest"`: sync the newest published GitHub release (drafts and prereleases ignored). Preferred. |
| `ref` | Alternative to `release`: a fixed branch, tag or commit. |
| `path` | Folder inside the repo that contains skill folders. |
| `include` | Optional allow-list of skill folder names. Omit to take all. |
| `exclude` | Optional file/folder names to drop from every skill (e.g. `evals`). |
| `dropFrontmatter` | Optional top-level SKILL.md frontmatter keys to remove when upstream breaks the skills spec (e.g. `compatibility` must be a string). Remove once fixed upstream. |

## Syncing

```sh
npm run skills:sync                       # every source
npm run skills:sync -- --only pactflow    # one source
npm run skills:sync -- --check            # exit 1 if anything is out of date (CI)
npm run skills:sync -- --local pactflow=../pact-agent-skills   # use a local checkout
```

A scheduled workflow (`.github/workflows/sync-skills.yml`, Mondays 03:00 UTC, also
manually runnable) syncs every source and opens a PR when a new upstream release
changes the skills, so they are reviewed like any other change.

## Runtime

Skills are loaded once at startup from `skills/` (override with `MCP_SKILLS_DIR`).
Set `MCP_SKILLS_DISABLED=true` to turn the feature off. Invalid skills are skipped
with a warning on stderr; the rest keep serving.
