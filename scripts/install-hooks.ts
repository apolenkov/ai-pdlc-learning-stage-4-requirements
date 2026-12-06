import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { root } from "./config.js";
import { isEntryPoint } from "./entry.js";

const run = promisify(execFile);
const hooksDirectory = ".githooks";

async function git(projectRoot: string, args: string[], environment: NodeJS.ProcessEnv): Promise<string | undefined> {
  try {
    const { stdout } = await run("git", ["-C", projectRoot, ...args], { env: environment });
    return stdout.trim();
  } catch {
    return undefined; // not a Git checkout, or the key is not set
  }
}

/**
 * Points the checkout at the project hooks in `.githooks` (the pre-push hook runs `npm run check`).
 * A hooks path the user already chose, locally or globally, is kept, and so is a directory that is not
 * itself the top of a Git checkout. The npm `prepare` step must never fail an install.
 */
export async function installHooks(projectRoot: string, environment: NodeJS.ProcessEnv = process.env): Promise<string> {
  const prefix = await git(projectRoot, ["rev-parse", "--show-prefix"], environment);
  if (prefix === undefined) return "hooks: skipped, this is not a Git checkout";
  if (prefix !== "") return "hooks: skipped, this directory is inside another Git checkout";
  const current = await git(projectRoot, ["config", "--get", "core.hooksPath"], environment);
  if (current === hooksDirectory) return `hooks: already using ${hooksDirectory}`;
  if (current) return `hooks: kept your hooks path ${current}; run the pre-push check by hand with npm run check`;
  await run("git", ["-C", projectRoot, "config", "--local", "core.hooksPath", hooksDirectory], { env: environment });
  return `hooks: pre-push now runs from ${hooksDirectory}`;
}

if (await isEntryPoint(import.meta.url)) {
  try {
    console.log(await installHooks(root));
  } catch (error) {
    console.log(`hooks: skipped — ${error instanceof Error ? error.message : String(error)}`);
  }
}
