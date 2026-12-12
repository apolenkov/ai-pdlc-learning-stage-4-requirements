import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";

const run = promisify(execFile);
const root = resolve(import.meta.dirname, "..");
const login = "alice";
const branch = `course/${login}/stage-4-import-base`;
// The fixture must not pick up the user's global Git settings, hooks or URL rewrites.
const gitEnvironment = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };

async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await run("git", args, { cwd, env: gitEnvironment });
  return stdout.trim();
}

async function setupFallbackBlock(): Promise<string> {
  const readme = await readFile(resolve(root, "docs/workspace-setup.md"), "utf8");
  const block = readme.match(/```bash\n(set -eu\ngit clone --no-checkout <FORK_REPOSITORY_URL>[\s\S]*?test "\$remote_head" = "<IMPORT_BASE_SHA>")\n```/u)?.[1];
  assert.ok(block, "Setup guide keeps the fork fallback as one executable block");
  return block;
}

/**
 * Upstream has the organizer's base branch, a release tag on it and a decoy tag named like the branch
 * on another commit, so a fetch without refs/heads/ gets the decoy. The fork was created with
 * "Copy the main branch only".
 */
async function createRepositories(fixture: string): Promise<{ upstream: string; fork: string; base: string; other: string }> {
  const work = resolve(fixture, "work");
  const upstream = resolve(fixture, "upstream.git");
  const fork = resolve(fixture, "fork.git");
  await git(fixture, "init", "--quiet", "--initial-branch=main", work);
  const commit = async (message: string): Promise<string> => {
    await writeFile(resolve(work, "README.md"), `${message}\n`);
    await git(work, "add", "README.md");
    await git(work, "-c", "user.name=Course Test", "-c", "user.email=course@example.invalid", "commit", "--quiet", "-m", message);
    return git(work, "rev-parse", "HEAD");
  };
  const other = await commit("main");
  await git(work, "switch", "--quiet", "-c", branch);
  const base = await commit("organizer base");
  await git(work, "tag", "course-release", base);
  await git(work, "switch", "--quiet", "-c", "decoy", "main");
  await git(work, "tag", branch, await commit("decoy"));
  await git(work, "switch", "--quiet", "main");
  await git(work, "branch", "--quiet", "-D", "decoy");
  await git(fixture, "clone", "--quiet", "--bare", work, upstream);
  await git(fixture, "clone", "--quiet", "--bare", "--single-branch", "--no-tags", "--branch", "main", upstream, fork);
  return { upstream, fork, base, other };
}

async function runFallback(fixture: string, values: { fork: string; upstream: string; sha: string }) {
  const block = (await setupFallbackBlock())
    .replaceAll("<FORK_REPOSITORY_URL>", `'${values.fork}'`)
    .replaceAll("<META_REPOSITORY_URL>", `'${values.upstream}'`)
    .replaceAll("<LOGIN>", login)
    .replaceAll("<IMPORT_BASE_SHA>", values.sha);
  const learner = await mkdtemp(resolve(fixture, "learner-"));
  // A learner may have remote.<name>.tagOpt=--tags; the block's --no-tags must still keep upstream tags out.
  const environment = { ...gitEnvironment, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "remote.upstream.tagOpt", GIT_CONFIG_VALUE_0: "--tags" };
  const code = await run("/bin/bash", ["-c", block], { cwd: learner, env: environment }).then(
    () => 0,
    (error: { code?: number }) => error.code ?? 1,
  );
  return { code, clone: resolve(learner, "ai-pdlc-learning-stage-4-requirements") };
}

const forkBranch = (fork: string) => git(fork, "for-each-ref", "--format=%(objectname)", `refs/heads/${branch}`);

test("Setup guide fork fallback publishes the organizer base at the verified SHA", async () => {
  const fixture = await mkdtemp(resolve(tmpdir(), "fork-fallback-"));
  try {
    const { upstream, fork, base } = await createRepositories(fixture);
    const { code, clone } = await runFallback(fixture, { fork, upstream, sha: base });
    assert.equal(code, 0);
    assert.equal(await forkBranch(fork), base);
    assert.equal(await git(clone, "tag", "--list"), "", "--no-tags keeps upstream tags out even with tagOpt=--tags");
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});

test("Setup guide fork fallback stops on a different SHA and pushes nothing", async () => {
  const fixture = await mkdtemp(resolve(tmpdir(), "fork-fallback-"));
  try {
    const { upstream, fork, other } = await createRepositories(fixture);
    assert.notEqual((await runFallback(fixture, { fork, upstream, sha: other })).code, 0);
    assert.equal(await forkBranch(fork), "");
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});

test("Setup guide fork fallback stops when the fork already has the base branch", async () => {
  const fixture = await mkdtemp(resolve(tmpdir(), "fork-fallback-"));
  try {
    const { upstream, fork, base, other } = await createRepositories(fixture);
    await git(fork, "update-ref", `refs/heads/${branch}`, other);
    assert.notEqual((await runFallback(fixture, { fork, upstream, sha: base })).code, 0);
    assert.equal(await forkBranch(fork), other);
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});
