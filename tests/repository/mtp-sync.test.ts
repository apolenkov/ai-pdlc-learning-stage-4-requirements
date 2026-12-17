import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { test } from "node:test";

import {
  buildLock,
  managedSkills,
  type MtpLock,
  verifyInstalledSkills,
} from "../../scripts/sync-mtp-skills.js";

const commit = "a".repeat(40);

async function put(root: string, path: string, content: string): Promise<void> {
  await mkdir(dirname(resolve(root, path)), { recursive: true });
  await writeFile(resolve(root, path), content);
}

/** An upstream checkout with the three managed skills and a license; mixed-case names probe the sort order. */
async function upstreamFixture(parent: string): Promise<string> {
  const upstream = resolve(parent, "upstream");
  await Promise.all(
    managedSkills.map(async (skill) => {
      await put(upstream, `${skill.upstreamPath}/SKILL.md`, `# ${skill.name}\n`);
      await put(upstream, `${skill.upstreamPath}/references/Zeta.md`, "upper-case name\n");
      await put(upstream, `${skill.upstreamPath}/references/alpha.md`, "lower-case name\n");
    }),
  );
  await put(upstream, "LICENSE", "MIT fixture\n");
  return upstream;
}

/** Copies what a lock lists into a fresh project root, as `install` does. */
async function installInto(parent: string, upstream: string, lock: MtpLock): Promise<string> {
  const project = resolve(parent, "project");
  await Promise.all(
    lock.files.map(async (file) => {
      await mkdir(dirname(resolve(project, file.localPath)), { recursive: true });
      await cp(resolve(upstream, file.upstreamPath), resolve(project, file.localPath));
    }),
  );
  await mkdir(resolve(project, ".agents/skills"), { recursive: true });
  await cp(resolve(upstream, "LICENSE"), resolve(project, lock.license.localPath));
  return project;
}

async function withInstalledSkills(
  check: (project: string, lock: MtpLock) => Promise<void>,
): Promise<void> {
  const parent = await mkdtemp(resolve(tmpdir(), "mtp-sync-"));
  try {
    const upstream = await upstreamFixture(parent);
    const lock = await buildLock(upstream, commit);
    await check(await installInto(parent, upstream, lock), lock);
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
}

test("buildLock lists every file of the managed skills with portable paths in code unit order", async () => {
  const parent = await mkdtemp(resolve(tmpdir(), "mtp-sync-lock-"));
  try {
    const lock = await buildLock(await upstreamFixture(parent), commit);
    assert.equal(lock.commit, commit);
    assert.equal(lock.files.length, managedSkills.length * 3);
    const local = lock.files.map((file) => file.localPath);
    assert.deepEqual(local, [...local].sort());
    assert.ok(
      local.indexOf(".agents/skills/grilling/references/Zeta.md") <
        local.indexOf(".agents/skills/grilling/references/alpha.md"),
    );
    assert.ok(local.every((path) => !path.includes("\\")));
    assert.match(lock.license.sha256, /^[0-9a-f]{64}$/u);
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

test("buildLock refuses a branch name where a full SHA is required", async () => {
  const parent = await mkdtemp(resolve(tmpdir(), "mtp-sync-sha-"));
  try {
    await assert.rejects(
      buildLock(await upstreamFixture(parent), "main"),
      /full 40-character lowercase Git SHA/u,
    );
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

test("buildLock refuses an upstream skill that contains a link", async () => {
  const parent = await mkdtemp(resolve(tmpdir(), "mtp-sync-upstream-link-"));
  try {
    const upstream = await upstreamFixture(parent);
    await symlink(
      resolve(upstream, "LICENSE"),
      resolve(upstream, managedSkills[0].upstreamPath, "LICENSE-link"),
    );
    await assert.rejects(buildLock(upstream, commit), /LICENSE-link is not a regular file/u);
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

test("verifyInstalledSkills accepts exactly what the lock lists", async () => {
  await assert.doesNotReject(
    withInstalledSkills(async (project, lock) => {
      await verifyInstalledSkills(lock, project);
    }),
  );
});

test("verifyInstalledSkills rejects a changed skill file and a changed license", async () => {
  await withInstalledSkills(async (project, lock) => {
    await writeFile(resolve(project, ".agents/skills/grilling/SKILL.md"), "# tampered\n");
    await assert.rejects(
      verifyInstalledSkills(lock, project),
      /grilling\/SKILL\.md does not match MTP provenance lock/u,
    );
  });
  await withInstalledSkills(async (project, lock) => {
    await writeFile(resolve(project, ".agents/skills/MTP-LICENSE"), "Proprietary\n");
    await assert.rejects(
      verifyInstalledSkills(lock, project),
      /MTP-LICENSE does not match MTP provenance lock/u,
    );
  });
});

test("verifyInstalledSkills rejects a file the lock does not list", async () => {
  await withInstalledSkills(async (project, lock) => {
    await put(project, ".agents/skills/domain-modeling/injected.md", "not in the lock\n");
    await assert.rejects(
      verifyInstalledSkills(lock, project),
      /domain-modeling contains files outside the MTP provenance lock/u,
    );
  });
});

test("verifyInstalledSkills rejects a link inside a managed skill", async () => {
  await withInstalledSkills(async (project, lock) => {
    await symlink(
      resolve(project, ".agents/skills/grilling/SKILL.md"),
      resolve(project, ".agents/skills/grilling/alias.md"),
    );
    await assert.rejects(verifyInstalledSkills(lock, project), /alias\.md is not a regular file/u);
  });
});

test("verifyInstalledSkills rejects a lock whose skill closure differs from the repository contract", async () => {
  await withInstalledSkills(async (project, lock) => {
    await assert.rejects(
      verifyInstalledSkills({ ...lock, managedSkills: ["grill-with-docs"] }, project),
      /managed skill closure differs/u,
    );
  });
});

test("verifyInstalledSkills reports a skill file that was deleted", async () => {
  await withInstalledSkills(async (project, lock) => {
    await rm(resolve(project, ".agents/skills/grill-with-docs/SKILL.md"));
    await assert.rejects(verifyInstalledSkills(lock, project), /ENOENT/u);
  });
});
