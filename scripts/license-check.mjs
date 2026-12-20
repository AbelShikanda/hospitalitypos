import { execFileSync } from "node:child_process";

const ALLOWED = new Set([
  "0BSD",
  "Apache-2.0",
  "Artistic-2.0",
  "BlueOak-1.0.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "CC0-1.0",
  "CC-BY-3.0",
  "CC-BY-4.0",
  "ISC",
  "MIT",
  "MIT/X11",
  "Python-2.0",
  "Unlicense",
  "WTFPL",
  "Zlib",
]);

const EXCEPTIONS = new Set(["buffers@0.1.1"]);

function normalize(value) {
  return value
    .trim()
    .replace(/^\(+|\)+$/g, "")
    .replace(/^Apache 2\.0$/, "Apache-2.0");
}

function allows(expression) {
  const value = normalize(expression);
  if (/\s+OR\s+/i.test(value)) {
    return value.split(/\s+OR\s+/i).some(allows);
  }
  if (/\s+AND\s+/i.test(value)) {
    return value.split(/\s+AND\s+/i).every(allows);
  }
  return ALLOWED.has(normalize(value));
}

const raw = execFileSync("pnpm", ["licenses", "list", "--json"], {
  encoding: "utf8",
});
const packages = JSON.parse(raw);
const rejected = [];
const counts = {};
let total = 0;

for (const [license, entries] of Object.entries(packages)) {
  counts[license] = entries.length;
  total += entries.length;
  if (!allows(license)) {
    for (const entry of entries) {
      const id = `${entry.name}@${entry.versions.join(",")}`;
      if (!EXCEPTIONS.has(id)) rejected.push(`${id} (${license})`);
    }
  }
}

for (const [license, count] of Object.entries(counts).sort()) {
  console.log(`${license}: ${count}`);
}
console.log(`\n${total} packages checked`);

if (rejected.length > 0) {
  console.error("\nDisallowed licenses:");
  for (const entry of rejected) console.error(`- ${entry}`);
  process.exit(1);
}

console.log("All dependency licenses are permissive/OSS.");
