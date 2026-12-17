import { execFile } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { relative, resolve } from "node:path";
import { promisify } from "node:util";

import { root } from "./config.js";
import { isEntryPoint } from "./entry.js";

const run = promisify(execFile);
const ignoredDirectories = new Set([".git", ".workspace", "dist", "node_modules"]);
const BOM_BYTE_FF = 0xff;
const BOM_BYTE_FE = 0xfe;
const forbiddenFiles = [
  /(^|\/)\.env($|\.)/u,
  /(^|\/)id_(?:rsa|dsa|ecdsa|ed25519)$/u,
  /\.(?:key|pem|p12|pfx)$/u,
];
// Secrets are not searched here: gitleaks does that (the pre-push hook and the `history-scan` CI job). Left is the rule
// only this course has. The pattern is assembled from parts so that this file does not match itself.
const sensitivePatterns = [
  {
    label: "host name under the example domain corp-example.com",
    pattern: new RegExp("\\b[a-z0-9.-]+\\." + "corp-example" + "\\.com\\b", "iu"),
  },
];

type Entries = Readonly<{ files: string[]; symlinks: string[] }>;

async function collect(directory: string): Promise<Entries> {
  const entries = await readdir(directory, { withFileTypes: true });
  const parts = await Promise.all(
    entries.map(async (entry): Promise<Entries> => {
      if (entry.isDirectory() && ignoredDirectories.has(entry.name)) {
        return { files: [], symlinks: [] };
      }
      const absolute = resolve(directory, entry.name);
      if (entry.isDirectory()) return collect(absolute);
      if (entry.isSymbolicLink()) return { files: [], symlinks: [absolute] };
      return { files: entry.isFile() ? [absolute] : [], symlinks: [] };
    }),
  );
  return {
    files: parts.flatMap((part) => part.files),
    symlinks: parts.flatMap((part) => part.symlinks),
  };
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
  if (content[0] === BOM_BYTE_FF && content[1] === BOM_BYTE_FE)
    return content.subarray(2).toString("utf16le");
  if (content[0] === BOM_BYTE_FE && content[1] === BOM_BYTE_FF) {
    // swap16 needs whole 16-bit units: a truncated file keeps its last byte out instead of crashing the scan.
    const body = content.subarray(2);
    return Buffer.from(body.subarray(0, body.length - (body.length % 2)))
      .swap16()
      .toString("utf16le");
  }
  return content.includes(0) ? undefined : content.toString("utf8"); // the demo GIF is binary
}

function displayPath(projectRoot: string, path: string): string {
  return relative(projectRoot, path).replaceAll("\\", "/");
}

async function symlinkFindings(
  projectRoot: string,
  links: readonly string[],
): Promise<readonly string[]> {
  const findings = await Promise.all(
    links.map(async (link): Promise<readonly string[]> => {
      if (await ignoredByGit(projectRoot, link)) return [];
      return [`symbolic link: ${displayPath(projectRoot, link)}`];
    }),
  );
  return findings.flat();
}

async function fileFindings(projectRoot: string, file: string): Promise<readonly string[]> {
  const name = displayPath(projectRoot, file);
  const forbidden = forbiddenFiles.some((pattern) => pattern.test(name))
    ? [`forbidden file: ${name}`]
    : [];
  const text = textOf(await readFile(file));
  if (text === undefined) return forbidden;
  const sensitive = sensitivePatterns
    .filter(({ pattern }) => pattern.test(text))
    .map(({ label }) => `${name}: ${label}`);
  return [...forbidden, ...sensitive];
}

/** Returns one finding per forbidden file name, symbolic link or sensitive pattern; scans every non-binary file. */
export async function scanRepository(projectRoot: string): Promise<string[]> {
  const { files, symlinks } = await collect(projectRoot);
  // A link is never followed, so what it points to would escape the scan: refuse it unless Git ignores it.
  const [linkResults, fileResults] = await Promise.all([
    symlinkFindings(projectRoot, symlinks),
    Promise.all(files.map((file) => fileFindings(projectRoot, file))),
  ]);
  return [...linkResults, ...fileResults.flat()].toSorted();
}

async function main(): Promise<void> {
  const findings = await scanRepository(root);
  if (findings.length > 0) {
    console.error(`privacy:scan: FAIL\n- ${findings.join("\n- ")}`);
    process.exit(1);
  }
  console.log(
    "privacy:scan: PASS — no corp-example.com host names, symbolic links or forbidden local files found",
  );
}

if (await isEntryPoint(import.meta.url)) {
  await main();
}
