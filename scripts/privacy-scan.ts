import { execFile } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { relative, resolve } from "node:path";
import { promisify } from "node:util";
import { root } from "./config.js";
import { isEntryPoint } from "./entry.js";

const run = promisify(execFile);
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
  { label: "Bearer credential", pattern: /\bBearer\s+[A-Za-z0-9._~+/=-]{20,}/iu },
  { label: "host name under the example domain corp-example.com", pattern: new RegExp("\\b[a-z0-9.-]+\\." + "corp-example" + "\\.com\\b", "iu") },
];

type Entries = Readonly<{ files: string[]; symlinks: string[] }>;

async function collect(directory: string): Promise<Entries> {
  const entries = await readdir(directory, { withFileTypes: true });
  const parts = await Promise.all(entries.map(async (entry): Promise<Entries> => {
    if (entry.isDirectory() && ignoredDirectories.has(entry.name)) return { files: [], symlinks: [] };
    const absolute = resolve(directory, entry.name);
    if (entry.isDirectory()) return collect(absolute);
    if (entry.isSymbolicLink()) return { files: [], symlinks: [absolute] };
    return { files: entry.isFile() ? [absolute] : [], symlinks: [] };
  }));
  return { files: parts.flatMap((part) => part.files), symlinks: parts.flatMap((part) => part.symlinks) };
}

/**
 * Whether Git itself ignores the path, so it can never be committed. A pattern such as `node_modules/`
 * names directories only and does not hide a link of that name. Anything unclear counts as not ignored.
 */
async function ignoredByGit(projectRoot: string, path: string): Promise<boolean> {
  try {
    await run("git", ["-C", projectRoot, "check-ignore", "--quiet", "--", path]);
    return true;
  } catch {
    return false; // exit 1: not ignored; 128: not a Git checkout
  }
}

/** Text of a file, or undefined for binary data. UTF-16 with a byte order mark is decoded: it holds zero bytes. */
function textOf(content: Buffer): string | undefined {
  if (content[0] === 0xff && content[1] === 0xfe) return content.subarray(2).toString("utf16le");
  if (content[0] === 0xfe && content[1] === 0xff) {
    // swap16 needs whole 16-bit units: a truncated file keeps its last byte out instead of crashing the scan.
    const body = content.subarray(2);
    return Buffer.from(body.subarray(0, body.length - (body.length % 2))).swap16().toString("utf16le");
  }
  return content.includes(0) ? undefined : content.toString("utf8"); // the demo GIF is binary
}

/** Returns one finding per forbidden file name or secret pattern; scans every non-binary file. */
export async function scanRepository(projectRoot: string): Promise<string[]> {
  const findings: string[] = [];
  const { files, symlinks } = await collect(projectRoot);
  // A link is never followed, so what it points to would escape the scan: refuse it unless Git ignores it.
  for (const link of symlinks) {
    if (await ignoredByGit(projectRoot, link)) continue;
    findings.push(`symbolic link: ${relative(projectRoot, link).replaceAll("\\", "/")}`);
  }
  for (const file of files) {
    const name = relative(projectRoot, file).replaceAll("\\", "/");
    if (forbiddenFiles.some((pattern) => pattern.test(name))) findings.push(`forbidden file: ${name}`);
    const text = textOf(await readFile(file));
    if (text === undefined) continue;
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
  console.log("privacy:scan: PASS — no credential patterns, private keys, corp-example.com host names or forbidden local files found");
}

if (await isEntryPoint(import.meta.url)) {
  await main();
}
