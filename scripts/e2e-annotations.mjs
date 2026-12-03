import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = "test-results";

function files(dir) {
  try {
    return readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name === "error-context.md")
      .map((entry) => join(entry.parentPath, entry.name));
  } catch {
    return [];
  }
}

const reports = files(root);

if (reports.length === 0) {
  console.log("No Playwright error-context files found");
}

for (const file of reports) {
  const text = readFileSync(file, "utf8");
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (trimmed) {
      console.log(`::error::${trimmed.replaceAll("%", "%25").replaceAll("\r", "").slice(0, 4000)}`);
    }
  }
}
