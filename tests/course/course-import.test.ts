import assert from "node:assert/strict";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { test } from "node:test";

import {
  stageCourseImport,
  verifyCourseImport,
} from "../../scripts/course/prepare-course-import.js";
import {
  addMainSpec,
  assertBrokenOutputRejected,
  assertCliOriginRejected,
  assertInvalidOutputsRejected,
  assertManifestInventory,
  assertStageIgnoresRewrite,
  assertSymlinkSeparation,
  assertVerificationCases,
  createMetaFromStage,
  createPlanningSource,
  mapImportedMainRequirement,
  restoreEnvironment,
  run,
  stageRejectsCredential,
  stageTwoChanges,
  verificationCases,
  verifyExtendedTraceability,
} from "../fixtures/course-import-fixtures.js";
import { commitAll } from "../fixtures/git-fixtures.js";

test("stage derives exact inventory for one or several active Changes without importing archive", async () => {
  const fixture = await mkdtemp(resolve(tmpdir(), "course-import-stage-"));
  try {
    const planning = await createPlanningSource(fixture, ["add-reset-and-years-term"]);
    const oneOutput = resolve(fixture, "stage-one");
    const one = await stageCourseImport({ ...planning, output: oneOutput });
    assert.deepEqual(one.activeChanges, ["add-reset-and-years-term"]);
    await assert.rejects(access(resolve(oneOutput, "openspec/changes/archive/.gitkeep")));

    const next = await stageTwoChanges(fixture, planning);
    assert.deepEqual(next.result.activeChanges, [
      "add-payment-summary",
      "add-reset-and-years-term",
    ]);
    await assertManifestInventory(next.planning, next.output, next.result.activeChanges);

    const target = await createMetaFromStage(fixture, "meta-mixed-case-inventory", {
      staged: next.output,
      sourceCommit: next.planning.commit,
      changes: next.result.activeChanges,
    });
    await verifyCourseImport(next.planning.source, target);
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});

test("stage reads the stored origin URL, so a url.insteadOf rewrite does not make it look like SSH", async () => {
  const fixture = await mkdtemp(resolve(tmpdir(), "course-import-rewrite-"));
  const previous = {
    GIT_CONFIG_GLOBAL: process.env.GIT_CONFIG_GLOBAL,
    GIT_CONFIG_NOSYSTEM: process.env.GIT_CONFIG_NOSYSTEM,
  };
  try {
    const planning = await createPlanningSource(fixture, ["add-reset-and-years-term"]);
    await assertStageIgnoresRewrite(fixture, planning);
  } finally {
    restoreEnvironment(previous);
    await rm(fixture, { recursive: true, force: true });
  }
});

test("stage refuses a dirty source and never overwrites an existing output", async () => {
  const fixture = await mkdtemp(resolve(tmpdir(), "course-import-guard-"));
  try {
    const planning = await createPlanningSource(fixture, ["add-reset-and-years-term"]);
    const output = resolve(fixture, "existing-output");
    await mkdir(output);
    await writeFile(resolve(output, "keep.txt"), "preserve me\n");
    await assert.rejects(
      stageCourseImport({ ...planning, output }),
      /stage output already exists/u,
    );
    assert.equal(await readFile(resolve(output, "keep.txt"), "utf8"), "preserve me\n");

    await writeFile(resolve(planning.source, "do-not-import.md"), "uncommitted work\n");
    await assert.rejects(
      stageCourseImport({ ...planning, output: resolve(fixture, "dirty-output") }),
      /planning source checkout has local changes/u,
    );
    await assert.rejects(access(resolve(fixture, "dirty-output")));
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});

test("stage resolves a symlinked output parent before enforcing source separation", async () => {
  const fixture = await mkdtemp(resolve(tmpdir(), "course-import-path-"));
  try {
    const planning = await createPlanningSource(fixture, ["add-reset-and-years-term"]);
    const traversedOutput = `${planning.source}/../allowed-output`;
    await stageCourseImport({ ...planning, output: traversedOutput });
    await access(resolve(fixture, "allowed-output/docs/course/planning-provenance.json"));

    const invalidOutputs = [
      resolve(planning.source, "..cache", "output"),
      resolve(planning.source, "new-parent", "output"),
    ];
    await assertInvalidOutputsRejected(planning, invalidOutputs);
    await assertSymlinkSeparation(fixture, planning);
    await assertBrokenOutputRejected(fixture, planning);
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});

test("stage and its CLI reject HTTPS origins with userinfo without exposing it", async () => {
  const fixture = await mkdtemp(resolve(tmpdir(), "course-import-origin-"));
  const credential = "fixture-password-must-not-leak";
  try {
    const planning = await createPlanningSource(fixture, ["add-reset-and-years-term"]);
    await run("git", [
      "-C",
      planning.source,
      "remote",
      "set-url",
      "origin",
      `https://fixture-user:${credential}@example.invalid/learner-planning.git`,
    ]);
    await stageRejectsCredential(fixture, planning);
    await assertCliOriginRejected(fixture, planning, credential);
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});

test("stage rejects an active Change with completed implementation tasks", async () => {
  const fixture = await mkdtemp(resolve(tmpdir(), "course-import-tasks-"));
  try {
    const planning = await createPlanningSource(fixture, ["add-reset-and-years-term"]);
    await writeFile(
      resolve(planning.source, "openspec/changes/add-reset-and-years-term/tasks.md"),
      "- [x] 1.1 Implemented too early.\n",
    );
    const commit = await commitAll(planning.source, "complete task too early");
    await assert.rejects(
      stageCourseImport({ ...planning, commit, output: resolve(fixture, "rejected") }),
      /must keep all implementation tasks pending/u,
    );
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});

test("verify reuses the bootstrap contract and rejects loss, extra files and changed content", async () => {
  const fixture = await mkdtemp(resolve(tmpdir(), "course-import-verify-"));
  try {
    const changes = ["add-payment-summary", "add-reset-and-years-term"];
    const planning = await createPlanningSource(fixture, changes);
    const staged = resolve(fixture, "staged");
    await stageCourseImport({ ...planning, output: staged });
    const seed = await createMetaFromStage(fixture, "meta-seed", {
      staged,
      sourceCommit: planning.commit,
      changes,
    });
    await verifyCourseImport(planning.source, seed);
    await verifyExtendedTraceability(fixture, planning, seed);
    await assertVerificationCases({ fixture, planning, seed }, verificationCases);
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});

test("verify allows independently selected planning and service roles to use the same SHA", async () => {
  const fixture = await mkdtemp(resolve(tmpdir(), "course-import-same-sha-"));
  try {
    const changes = ["add-reset-and-years-term"];
    const initial = await createPlanningSource(fixture, changes);
    const planning = await addMainSpec(initial);
    const staged = resolve(fixture, "staged");
    await stageCourseImport({ ...planning, output: staged });
    const target = await createMetaFromStage(fixture, "meta-same-sha", {
      staged,
      sourceCommit: planning.commit,
      changes,
      serviceSha: planning.commit,
    });
    await mapImportedMainRequirement(target, planning.commit);
    await assert.doesNotReject(verifyCourseImport(planning.source, target));
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});
