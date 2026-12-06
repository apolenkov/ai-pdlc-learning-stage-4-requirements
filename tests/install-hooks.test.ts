import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { test } from "node:test";
import assert from "node:assert/strict";
import { installHooks } from "../scripts/install-hooks.js";

const run = promisify(execFile);

/** A fresh directory, a Git configuration of its own, and none of the machine's. */
async function withDirectory(body: (directory: string, environment: NodeJS.ProcessEnv, globalConfig: string) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(resolve(tmpdir(), "meta-hooks-"));
  const globalConfig = resolve(directory, "global.gitconfig");
  await writeFile(globalConfig, "");
  const environment = { ...process.env, GIT_CONFIG_GLOBAL: globalConfig, GIT_CONFIG_NOSYSTEM: "1", GIT_CEILING_DIRECTORIES: directory };
  try {
    await body(resolve(directory, "project"), environment, globalConfig);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function hooksPath(project: string, environment: NodeJS.ProcessEnv): Promise<string> {
  try {
    return (await run("git", ["-C", project, "config", "--get", "core.hooksPath"], { env: environment })).stdout.trim();
  } catch {
    return "";
  }
}

test("hooks are enabled in a fresh checkout and left alone when the user already chose a path", async () => {
  await withDirectory(async (project, environment) => {
    await mkdir(project);
    await run("git", ["init", "--quiet", project], { env: environment });
    assert.match(await installHooks(project, environment), /pre-push now runs from \.githooks/u);
    assert.equal(await hooksPath(project, environment), ".githooks");
    assert.match(await installHooks(project, environment), /already using/u);

    await run("git", ["-C", project, "config", "--local", "core.hooksPath", "my-hooks"], { env: environment });
    assert.match(await installHooks(project, environment), /kept your hooks path my-hooks/u);
    assert.equal(await hooksPath(project, environment), "my-hooks");
  });
});

test("a hooks path from the global Git configuration is not overridden", async () => {
  await withDirectory(async (project, environment, globalConfig) => {
    await mkdir(project);
    await run("git", ["init", "--quiet", project], { env: environment });
    await writeFile(globalConfig, "[core]\n\thooksPath = /company/hooks\n");
    assert.match(await installHooks(project, environment), /kept your hooks path \/company\/hooks/u);
    assert.equal((await run("git", ["-C", project, "config", "--local", "--get-all", "core.hooksPath"], { env: environment }).catch(() => ({ stdout: "" }))).stdout.trim(), "");
  });
});

test("a directory that is not the top of a Git checkout is skipped without an error", async () => {
  await withDirectory(async (project, environment) => {
    await mkdir(project);
    assert.match(await installHooks(project, environment), /not a Git checkout/u);

    const outer = resolve(project, "outer");
    const inner = resolve(outer, "inner");
    await mkdir(inner, { recursive: true });
    await run("git", ["init", "--quiet", outer], { env: environment });
    assert.match(await installHooks(inner, environment), /inside another Git checkout/u);
    assert.equal(await hooksPath(outer, environment), "");
  });
});
