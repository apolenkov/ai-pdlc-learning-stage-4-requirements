import { readdir, readFile } from "node:fs/promises";
import { relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { root } from "./config.js";

const ignoredDirectories = new Set([".git", ".workspace", "dist", "node_modules"]);
const forbiddenFiles = [/(^|\/)\.env($|\.)/u, /(^|\/)id_(?:rsa|dsa|ecdsa|ed25519)$/u, /\.(?:key|pem|p12|pfx)$/u];
// Each pattern is assembled from parts so that this file does not match itself.
const sensitivePatterns = [
  { label: "private key", pattern: new RegExp("-----" + "BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----", "u") },
  { label: "OpenAI-style API key", pattern: new RegExp("\\b" + "sk" + "-[A-Za-z0-9_-]{20,}\\b", "u") },
  { label: "GitHub token", pattern: new RegExp("\\b" + "gh" + "[pousr]_[A-Za-z0-9_]{20,}\\b", "u") },
  { label: "GitHub fine-grained token", pattern: new RegExp("\\b" + "github" + "_pat_[A-Za-z0-9_]{20,}\\b", "u") },
  { label: "GitLab token", pattern: new RegExp("\\b" + "gl" + "pat-[A-Za-z0-9_-]{20,}\\b", "u") },
  { label: "AWS access key", pattern: new RegExp("\\b" + "AK" + "IA[0-9A-Z]{16}\\b", "u") },
  { label: "Bearer credential", pattern: new RegExp("\\bBearer\\s+[A-Za-z0-9._~+/=-]{20,}", "iu") },
  { label: "corporate address", pattern: new RegExp("\\b[a-z0-9.-]+\\." + "corp-example" + "\\.com\\b", "iu") },
];

async function collect(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(entries.map(async (entry) => {
    if (entry.isDirectory() && ignoredDirectories.has(entry.name)) return [];
    const absolute = resolve(directory, entry.name);
    if (entry.isDirectory()) return collect(absolute);
    return entry.isFile() ? [absolute] : [];
  }));
  return files.flat();
}

/** Returns one finding per forbidden file name or secret pattern; scans every non-binary file. */
export async function scanRepository(projectRoot: string): Promise<string[]> {
  const findings: string[] = [];
  for (const file of await collect(projectRoot)) {
    const name = relative(projectRoot, file).replaceAll("\\", "/");
    if (forbiddenFiles.some((pattern) => pattern.test(name))) findings.push(`forbidden file: ${name}`);
    const content = await readFile(file);
    if (content.includes(0)) continue; // binary, for example the demo GIF
    const text = content.toString("utf8");
    for (const { label, pattern } of sensitivePatterns) {
      if (pattern.test(text)) findings.push(`${name}: ${label}`);
    }
  }
  return findings.sort();
}

async function main(): Promise<void> {
  const findings = await scanRepository(root);
  if (findings.length > 0) {
    console.error(`privacy:scan: FAIL\n- ${findings.join("\n- ")}`);
    process.exitCode = 1;
    return;
  }
  console.log("privacy:scan: PASS — no credential patterns, private keys, corporate addresses or forbidden local files found");
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : "";
if (invokedPath === fileURLToPath(import.meta.url)) {
  await main();
}
