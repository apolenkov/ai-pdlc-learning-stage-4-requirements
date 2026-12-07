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
 * The environment without the variables that make Git work on some other repository than the one in
 * `projectRoot` (GIT_DIR, GIT_WORK_TREE and the like, which a Git hook or a script hands down).
 * GIT_CONFIG_COUNT and GIT_CONFIG_PARAMETERS stay: they are how a user sets options for a single command.
 * GIT_CONFIG goes: it points at the configuration file of some other repository.
 */
async function withoutInheritedRepository(environment: NodeJS.ProcessEnv): Promise<NodeJS.ProcessEnv> {
  const { stdout } = await run("git", ["rev-parse", "--local-env-vars"], { env: environment });
  const cleaned = { ...environment };
  for (const name of stdout.split("\n")) {
    if (name && !name.startsWith("GIT_CONFIG_")) delete cleaned[name];
  }
  return cleaned;
}

/**
 * Points the checkout at the project hooks in `.githooks` (the pre-push hook scans for secrets, then runs `npm run check`).
 * A hooks path the user already chose, locally or globally, is kept, and so is a directory that is not
 * itself the top of a Git work tree. The npm `prepare` step must never fail an install.
 */
export async function installHooks(projectRoot: string, inherited: NodeJS.ProcessEnv = process.env): Promise<string> {
  let environment: NodeJS.ProcessEnv;
  try {
    environment = await withoutInheritedRepository(inherited);
  } catch {
    return "hooks: skipped, Git is not available";
  }
  if ((await git(projectRoot, ["rev-parse", "--is-inside-work-tree"], environment)) !== "true") {
    return "hooks: skipped, this is not a Git checkout";
  }
  const prefix = await git(projectRoot, ["rev-parse", "--show-prefix"], environment);
  if (prefix !== "") return "hooks: skipped, this directory is inside another Git checkout";
  const current = await git(projectRoot, ["config", "--get", "core.hooksPath"], environment);
  if (current === hooksDirectory) return `hooks: already using ${hooksDirectory}`;
  if (current) return `hooks: kept your hooks path ${current}; run the pre-push checks by hand with npm run secrets:scan and npm run check`;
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
