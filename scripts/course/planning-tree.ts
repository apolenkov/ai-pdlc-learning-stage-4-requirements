import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { promisify } from "node:util";

import { byCodeUnit } from "../order.js";

const run = promisify(execFile);
// 10 MiB keeps the Git output of a planning tree in memory.
const maxBuffer = 10_485_760;

export type PlanningTreeFile = Readonly<{ path: string; blob: string }>;

export const sha256 = (content: Buffer): string =>
  createHash("sha256").update(content).digest("hex");

/** An imported Change keeps its implementation for the developer: at least one open task and no closed one. */
export const keepsAllTasksPending = (tasks: string): boolean =>
  /^- \[ \]/mu.test(tasks) && !/- \[[xX]\]/u.test(tasks);

/**
 * Files under openspec/specs and openspec/changes at a planning commit. Stage and verify share this
 * list, so both accept only regular non-executable files (mode 100644) and refuse symlinks,
 * executables and submodules.
 */
export async function planningTreeFiles(
  repository: string,
  commit: string,
): Promise<PlanningTreeFile[]> {
  const { stdout } = await run(
    "git",
    ["-C", repository, "ls-tree", "-r", "-z", commit, "--", "openspec/specs", "openspec/changes"],
    { maxBuffer },
  );
  return stdout
    .split("\0")
    .filter(Boolean)
    .map((entry) => {
      const match = /^100644 blob ([0-9a-f]{40})\t(.+)$/u.exec(entry);
      if (!match?.[1] || !match[2])
        throw new Error(`planning source contains unsupported entry: ${entry}`);
      return { blob: match[1], path: match[2] };
    })
    .sort((left, right) => byCodeUnit(left.path, right.path));
}

/** Active Changes: folders directly under openspec/changes, except archive. */
export function activeChangeNames(files: readonly PlanningTreeFile[]): string[] {
  return [
    ...new Set(
      files.flatMap(({ path }) => {
        const match = /^openspec\/changes\/([^/]+)\//u.exec(path);
        return match?.[1] && match[1] !== "archive" ? [match[1]] : [];
      }),
    ),
  ].sort(byCodeUnit);
}

export async function gitBlob(repository: string, blob: string): Promise<Buffer> {
  const result = await run("git", ["-C", repository, "cat-file", "blob", blob], {
    encoding: "buffer",
    maxBuffer,
  });
  return Buffer.isBuffer(result.stdout) ? result.stdout : Buffer.from(result.stdout);
}
