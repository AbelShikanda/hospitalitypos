import { readFileSync, writeFileSync } from "node:fs";

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function writeJson(path, value) {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

function releaseNotes(markdown) {
  const notes = String(markdown ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /^[*-]\s+/.test(line))
    .map((line) =>
      line
        .replace(/^[*-]\s+/, "")
        .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
        .trim(),
    )
    .filter(Boolean);
  return notes.slice(0, 8);
}

export async function prepare(pluginConfig, context) {
  const { nextRelease, logger } = context;
  const version = nextRelease.version;
  for (const path of ["package.json", "apps/web/package.json"]) {
    const pkg = readJson(path);
    pkg.version = version;
    writeJson(path, pkg);
  }
  const notes = releaseNotes(nextRelease.notes);
  writeJson("apps/web/public/changelog.json", {
    version,
    notes: notes.length > 0 ? notes : [`Release ${version}`],
  });
  logger.log("Updated release metadata for %s", version);
}
