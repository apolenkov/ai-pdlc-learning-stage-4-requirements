import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmod, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

const root = resolve(import.meta.dirname, "../..");

// Runs the real hook with stand-ins for npm and gitleaks, so no real check or scan starts.
interface Machine {
  gitleaks: "current" | "old" | "none";
  scanFails?: boolean;
}

async function push({ gitleaks, scanFails = false }: Machine) {
  const bin = await mkdtemp(join(tmpdir(), "pre-push-"));
  const stub = async (name: string, body: string) => {
    await writeFile(join(bin, name), `#!/bin/sh\n${body}\n`);
    await chmod(join(bin, name), 0o755);
  };
  try {
    await stub(
      "npm",
      `echo "npm $*"\n[ "$2" = secrets:scan ] && exit ${String(scanFails ? 1 : 0)}\nexit 0`,
    );
    // 8.19 added `gitleaks git`; an older program fails on it as on any unknown command.
    if (gitleaks !== "none") await stub("gitleaks", `exit ${String(gitleaks === "old" ? 1 : 0)}`);
    // PATH holds the stand-ins and Git only, so a gitleaks installed on this machine is not seen.
    const git = spawnSync("/bin/sh", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
    await symlink(git, join(bin, "git"));
    return spawnSync("/bin/sh", [".githooks/pre-push"], {
      cwd: root,
      encoding: "utf8",
      env: { PATH: bin },
    });
  } finally {
    await rm(bin, { recursive: true, force: true });
  }
}

test("pre-push scans for secrets first and stops when the scan fails", async (t) => {
  if (process.platform === "win32") {
    t.skip("the stubs are POSIX shell scripts");
    return;
  }
  const clean = await push({ gitleaks: "current" });
  assert.equal(clean.status, 0, clean.stderr);
  assert.match(clean.stdout, /^npm run secrets:scan\nnpm run check\n$/u);

  const leaking = await push({ gitleaks: "current", scanFails: true });
  assert.notEqual(leaking.status, 0);
  assert.equal(leaking.stdout, "npm run secrets:scan\n");
});

(["none", "old"] as const).forEach((gitleaks) => {
  test(`pre-push says so and goes on with ${gitleaks} gitleaks`, async (t) => {
    if (process.platform === "win32") {
      t.skip("the stubs are POSIX shell scripts");
      return;
    }
    const result = await push({ gitleaks });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, "npm run check\n");
    assert.match(result.stderr, /secrets were not scanned/u);
  });
});
