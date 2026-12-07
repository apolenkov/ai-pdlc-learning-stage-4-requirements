import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

const root = resolve(import.meta.dirname, "..");
const skip = process.platform === "win32" && "the stubs are POSIX shell scripts";

// Runs the real hook with stand-ins for npm and gitleaks, so no real check or scan starts.
async function push({ gitleaks, scanFails = false }: { gitleaks: boolean; scanFails?: boolean }) {
  const bin = await mkdtemp(join(tmpdir(), "pre-push-"));
  const stub = async (name: string, body: string) => {
    await writeFile(join(bin, name), `#!/bin/sh\n${body}\n`);
    await chmod(join(bin, name), 0o755);
  };
  try {
    await stub("npm", `echo "npm $*"\n[ "$2" = secrets:scan ] && exit ${scanFails ? 1 : 0}\nexit 0`);
    if (gitleaks) await stub("gitleaks", "exit 0");
    return spawnSync("sh", [".githooks/pre-push"], {
      cwd: root,
      encoding: "utf8",
      env: { PATH: `${bin}:/usr/bin:/bin` }
    });
  } finally {
    await rm(bin, { recursive: true, force: true });
  }
}

test("pre-push scans for secrets first and stops when the scan fails", { skip }, async () => {
  const clean = await push({ gitleaks: true });
  assert.equal(clean.status, 0, clean.stderr);
  assert.match(clean.stdout, /^npm run secrets:scan\nnpm run check\n$/u);

  const leaking = await push({ gitleaks: true, scanFails: true });
  assert.notEqual(leaking.status, 0);
  assert.equal(leaking.stdout, "npm run secrets:scan\n");
});

test("pre-push says so and goes on when gitleaks is not installed", { skip }, async () => {
  const result = await push({ gitleaks: false });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "npm run check\n");
  assert.match(result.stderr, /gitleaks is not installed/u);
});
