import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { test } from "node:test";
import assert from "node:assert/strict";
import type { ServiceLock } from "../scripts/config.js";
import { assertPinnedWorkspace } from "../scripts/workspace.js";

const run = promisify(execFile);

test("workspace origin check reads the stored URL, so a url.insteadOf rewrite does not break it", async () => {
  const fixture = await mkdtemp(resolve(tmpdir(), "meta-workspace-rewrite-"));
  try {
    const repository = "https://example.invalid/service.git";
    await run("git", ["init", "--quiet", fixture]);
    await writeFile(resolve(fixture, "README.md"), "local fixture\n");
    await run("git", ["-C", fixture, "add", "README.md"]);
    await run("git", ["-C", fixture, "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "--quiet", "-m", "fixture"]);
    await run("git", ["-C", fixture, "remote", "add", "origin", repository]);
    const { stdout } = await run("git", ["-C", fixture, "rev-parse", "HEAD"]);
    const lock: ServiceLock = { repository, commit: stdout.trim(), workspace: ".workspace/services/credit-calculator" };

    // The common developer setting: clone every HTTPS URL over SSH.
    const globalConfig = `${fixture}.gitconfig`; // outside the checkout, which must stay clean
    await writeFile(globalConfig, '[url "ssh://git@example.invalid/"]\n\tinsteadOf = https://example.invalid/\n');
    const rewrite = { GIT_CONFIG_GLOBAL: globalConfig, GIT_CONFIG_NOSYSTEM: "1" };
    const { stdout: rewritten } = await run("git", ["-C", fixture, "remote", "get-url", "origin"], { env: { ...process.env, ...rewrite } });
    assert.equal(rewritten.trim(), "ssh://git@example.invalid/service.git", "the fixture must reproduce the rewrite");

    // Once through the environment of the process, once through the explicit parameter.
    const previous = { global: process.env.GIT_CONFIG_GLOBAL, system: process.env.GIT_CONFIG_NOSYSTEM };
    try {
      Object.assign(process.env, rewrite);
      await assertPinnedWorkspace(lock, fixture);
      await assert.rejects(
        assertPinnedWorkspace({ ...lock, repository: "https://example.invalid/other.git" }, fixture),
        /does not match locked repository/,
      );
    } finally {
      if (previous.global === undefined) delete process.env.GIT_CONFIG_GLOBAL; else process.env.GIT_CONFIG_GLOBAL = previous.global;
      if (previous.system === undefined) delete process.env.GIT_CONFIG_NOSYSTEM; else process.env.GIT_CONFIG_NOSYSTEM = previous.system;
    }
    await assertPinnedWorkspace(lock, fixture, { ...process.env, ...rewrite });
    await rm(globalConfig, { force: true });

    // The explicit environment reaches Git: a config value injected through it changes the answer.
    const injected = { ...process.env, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "remote.origin.url", GIT_CONFIG_VALUE_0: "https://example.invalid/injected.git" };
    await assert.rejects(assertPinnedWorkspace(lock, fixture, injected), /workspace origin https:\/\/example\.invalid\/injected\.git does not match/);
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});

test("workspace verification names a checkout that has no origin", async () => {
  const fixture = await mkdtemp(resolve(tmpdir(), "meta-workspace-no-origin-"));
  try {
    await run("git", ["init", "--quiet", fixture]);
    await writeFile(resolve(fixture, "README.md"), "local fixture\n");
    await run("git", ["-C", fixture, "add", "README.md"]);
    await run("git", ["-C", fixture, "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "--quiet", "-m", "fixture"]);
    const { stdout } = await run("git", ["-C", fixture, "rev-parse", "HEAD"]);
    const lock: ServiceLock = {
      repository: "https://example.invalid/service.git",
      commit: stdout.trim(),
      workspace: ".workspace/services/credit-calculator",
    };
    await assert.rejects(assertPinnedWorkspace(lock, fixture), /no origin remote URL/);
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});

test("workspace verification accepts the snapshot and rejects SHA, origin and dirty state without modifying it", async () => {
  const fixture = await mkdtemp(resolve(tmpdir(), "meta-workspace-"));
  try {
    await run("git", ["init", "--quiet", fixture]);
    await writeFile(resolve(fixture, "README.md"), "local fixture\n");
    await run("git", ["-C", fixture, "add", "README.md"]);
    await run("git", ["-C", fixture, "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "--quiet", "-m", "fixture"]);
    await run("git", ["-C", fixture, "remote", "add", "origin", "https://example.invalid/service.git"]);
    const { stdout } = await run("git", ["-C", fixture, "rev-parse", "HEAD"]);
    const lock: ServiceLock = {
      repository: "https://example.invalid/service.git",
      commit: stdout.trim(),
      workspace: ".workspace/services/credit-calculator",
    };

    await assertPinnedWorkspace(lock, fixture);
    await assert.rejects(assertPinnedWorkspace({ ...lock, commit: lock.commit.replace(/^./, (character) => character === "0" ? "1" : "0") }, fixture), /does not match locked commit/);
    await assert.rejects(assertPinnedWorkspace({ ...lock, repository: "https://example.invalid/other.git" }, fixture), /does not match locked repository/);
    await writeFile(resolve(fixture, "README.md"), "keep my local work\n");
    await assert.rejects(assertPinnedWorkspace(lock, fixture), /local changes/);
    const { stdout: diff } = await run("git", ["-C", fixture, "diff", "--", "README.md"]);
    assert.match(diff, /keep my local work/);
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});
