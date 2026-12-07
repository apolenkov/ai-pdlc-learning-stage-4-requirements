import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { test } from "node:test";
import { readLock } from "../scripts/config.js";
import { isCredentialFreeHttpsUrl } from "../scripts/repository-url.js";

const pinned = "0123456789abcdef0123456789abcdef01234567";
const lock = (service: Record<string, string>) => [
  "version: 1",
  "services:",
  "  credit-calculator:",
  ...Object.entries(service).map(([key, value]) => `    ${key}: ${value}`),
  "",
].join("\n");
const valid = {
  repository: "https://example.invalid/service.git",
  commit: pinned,
  workspace: ".workspace/services/credit-calculator",
};

async function readLockText(text: string) {
  const projectRoot = await mkdtemp(resolve(tmpdir(), "service-lock-"));
  try {
    await writeFile(resolve(projectRoot, "services.lock.yaml"), text);
    return await readLock(projectRoot);
  } finally {
    await rm(projectRoot, { recursive: true, force: true });
  }
}

test("readLock reads the pinned service and ignores commented-out values", async () => {
  const text = lock(valid).replace("    commit:", `    # commit: ${"f".repeat(40)}\n    commit:`);
  assert.deepEqual(await readLockText(text), valid);
});

test("readLock keeps an all-digit SHA a string", async () => {
  const digits = "1".repeat(40);
  assert.equal((await readLockText(lock({ ...valid, commit: digits }))).commit, digits);
});

test("readLock rejects user info in the URL, a short SHA and another workspace", async () => {
  await assert.rejects(
    readLockText(lock({ ...valid, repository: "https://user:secret@example.invalid/service.git" })),
    /credential-free HTTPS URL/u,
  );
  await assert.rejects(readLockText(lock({ ...valid, commit: pinned.slice(0, 12) })), /full 40-character commit/u);
  await assert.rejects(readLockText(lock({ ...valid, workspace: ".workspace/other" })), /unexpected service workspace/u);
  await assert.rejects(readLockText(lock(valid).replace("version: 1", "version: 2")), /expected version 1/u);
});

test("isCredentialFreeHttpsUrl accepts plain HTTPS only", () => {
  assert.equal(isCredentialFreeHttpsUrl("https://github.com/owner/repo.git"), true);
  for (const value of [
    "http://github.com/owner/repo.git",
    "git@github.com:owner/repo.git",
    "https://token@github.com/owner/repo.git",
    "https://user:secret@github.com/owner/repo.git",
    "https://github.com/owner/repo.git?ref=main",
    "https://github.com/owner/repo.git#main",
    "https://github.com/owner/repo.git ",
  ]) {
    assert.equal(isCredentialFreeHttpsUrl(value), false, value);
  }
});
