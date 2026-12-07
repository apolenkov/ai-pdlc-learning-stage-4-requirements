import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { ServiceLock } from "./config.js";
import { isGitSha } from "./hashes.js";

const run = promisify(execFile);

async function git(workspace: string, args: string[], environment: NodeJS.ProcessEnv): Promise<string> {
  const { stdout } = await run("git", ["-C", workspace, ...args], { env: environment });
  return stdout.trim();
}

export async function assertPinnedWorkspace(
  lock: ServiceLock,
  workspace: string,
  environment: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  if (!isGitSha(lock.commit)) {
    throw new Error(`lock commit is not a full SHA: ${lock.commit}`);
  }

  const head = await git(workspace, ["rev-parse", "--verify", "HEAD^{commit}"], environment);
  if (head !== lock.commit) {
    throw new Error(`workspace HEAD ${head} does not match locked commit ${lock.commit}`);
  }

  const status = await git(workspace, ["status", "--porcelain=v1", "--untracked-files=all"], environment);
  if (status) {
    throw new Error("workspace has local changes; restore a clean pinned checkout before continuing");
  }

  // Read the stored URL. `git remote get-url` applies url.<base>.insteadOf from the user's
  // Git config, so a machine that rewrites https://github.com/ to SSH would reject a correct checkout.
  const origin = await git(workspace, ["config", "--get", "remote.origin.url"], environment).catch(() => {
    throw new Error("workspace has no origin remote URL");
  });
  if (origin !== lock.repository) {
    throw new Error(`workspace origin ${origin} does not match locked repository ${lock.repository}`);
  }
}
