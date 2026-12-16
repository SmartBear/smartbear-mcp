#!/usr/bin/env node

import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ROOT_DIR = path.resolve(__dirname, "..");
const PACKAGE_JSON_PATH = path.join(ROOT_DIR, "package.json");
const CHANGELOG_PATH = path.join(ROOT_DIR, "CHANGELOG.md");
const PLUGIN_JSON_PATH = path.join(
  ROOT_DIR,
  "plugin/.claude-plugin/plugin.json",
);
const PLUGIN_MCP_JSON_PATH = path.join(ROOT_DIR, "plugin/.mcp.json");

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

const askQuestion = (query) => {
  return new Promise((resolve) => rl.question(query, resolve));
};

const runCommand = (command) => {
  try {
    execSync(command, { stdio: "inherit", cwd: ROOT_DIR });
  } catch (error) {
    console.error(`Error running command: ${command}, error: ${error}`);
    process.exit(1);
  }
};

const getCurrentVersion = () => {
  const packageJson = JSON.parse(fs.readFileSync(PACKAGE_JSON_PATH, "utf-8"));
  return packageJson.version;
};

const getNextVersionSuggestion = (currentVersion, changelogContent) => {
  const unreleasedSection = changelogContent
    .split("## Unreleased")[1]
    .split("## [")[0];

  let type = "patch";
  if (
    unreleasedSection.includes("### Added") ||
    unreleasedSection.includes("### Changed")
  ) {
    type = "minor";
  }
  // Major version changes are usually manual decisions, defaulting to minor/patch logic here.

  const [major, minor, patch] = currentVersion.split(".").map(Number);

  if (type === "minor") {
    return `${major}.${minor + 1}.0`;
  }
  return `${major}.${minor}.${patch + 1}`;
};

const updateChangelog = (newVersion) => {
  let content = fs.readFileSync(CHANGELOG_PATH, "utf-8");
  const date = new Date().toISOString().split("T")[0];

  // Replace "## Unreleased" with "## Unreleased\n\n## [Version] - Date"
  // But we need to be careful not to duplicate the Unreleased header if we just prepend.
  // The goal is to keep the *content* of Unreleased under the new version.

  const header = `## Unreleased\n\n## [${newVersion}] - ${date}`;
  content = content.replace("## Unreleased", header);

  fs.writeFileSync(CHANGELOG_PATH, content);
  console.log(`Updated CHANGELOG.md`);
};

// The Claude plugin is read straight from the repository, so its version and
// the npm package it runs must be pinned in the committed files.
const updatePlugin = (newVersion) => {
  const pluginJson = JSON.parse(fs.readFileSync(PLUGIN_JSON_PATH, "utf-8"));
  pluginJson.version = newVersion;
  fs.writeFileSync(
    PLUGIN_JSON_PATH,
    `${JSON.stringify(pluginJson, null, 2)}\n`,
  );

  const mcpJson = fs.readFileSync(PLUGIN_MCP_JSON_PATH, "utf-8");
  fs.writeFileSync(
    PLUGIN_MCP_JSON_PATH,
    mcpJson.replace(/@smartbear\/mcp@[^"]+/, `@smartbear/mcp@${newVersion}`),
  );
  console.log(`Updated Claude plugin version`);
  const serverJsonPath = path.join(ROOT_DIR, "server.json");
  const serverJson = JSON.parse(fs.readFileSync(serverJsonPath, "utf-8"));
  serverJson.version = newVersion;
  serverJson.packages[0].version = newVersion;
  fs.writeFileSync(serverJsonPath, JSON.stringify(serverJson, null, 2) + "\n");
  console.log("Updated server.json");
};

const main = async () => {
  console.log("🚀 Starting Release Process...");

  // 1. Check for clean git status
  try {
    const status = execSync("git status --porcelain", {
      cwd: ROOT_DIR,
    }).toString();
    if (status.trim() !== "") {
      console.error(
        "❌ Git working directory is not clean. Please commit or stash changes first.",
      );
      process.exit(1);
    }
  } catch (e) {
    console.error("❌ Failed to check git status.", e);
  }

  const currentVersion = getCurrentVersion();
  const changelogContent = fs.readFileSync(CHANGELOG_PATH, "utf-8");
  const suggestedVersion = getNextVersionSuggestion(
    currentVersion,
    changelogContent,
  );

  console.log(`Current Version: ${currentVersion}`);
  const inputVersion = await askQuestion(
    `Enter new version (default: ${suggestedVersion}): `,
  );
  const newVersion = inputVersion.trim() || suggestedVersion;

  if (!/^\d+\.\d+\.\d+$/.test(newVersion)) {
    console.error("❌ Invalid version format. Must be X.Y.Z");
    process.exit(1);
  }

  console.log(`\nPreparing release for v${newVersion}...`);

  // 2. Create Release Branch
  const branchName = `release/v${newVersion}`;

  console.log("Switching to main and pulling latest changes...");
  runCommand("git checkout main");
  runCommand("git pull origin main");

  console.log(`Creating branch ${branchName}...`);
  runCommand(`git checkout -b ${branchName}`);

  // 3. Update NPM Version (updates package.json and package-lock.json)
  console.log("Updating package version...");
  runCommand(`npm version ${newVersion} --no-git-tag-version`);

  // 4. Update Changelog
  updateChangelog(newVersion);
  updatePlugin(newVersion);

  // 5. Commit Changes
  console.log("Committing changes...");
  runCommand(
    "git add package.json package-lock.json CHANGELOG.md plugin/.claude-plugin/plugin.json plugin/.mcp.json server.json",
  );
  runCommand(`git commit -m "release: v${newVersion}"`);

  // 6. Push branch
  console.log(`Pushing branch ${branchName} to origin...`);
  runCommand(`git push -u origin ${branchName}`);

  console.log("\n✅ Release preparation complete!");
  console.log(`\nNext steps:`);
  console.log(`1. Review the changes: git show HEAD`);
  console.log(`3. Create a PR to main.`);

  rl.close();
};

main();
