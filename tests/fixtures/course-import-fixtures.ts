// Shared fixtures for tests/course/course-import.test.ts.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { access, cp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { promisify } from "node:util";

import type { PlanningProvenance } from "../../scripts/course/course-context.js";
import {
  stageCourseImport,
  type StageCourseImportResult,
  verifyCourseImport,
} from "../../scripts/course/prepare-course-import.js";
import { commitAll, forEachSequential } from "./git-fixtures.js";

export const run = promisify(execFile);
const projectRoot = resolve(import.meta.dirname, "../..");
const planningUrl = "https://example.invalid/learner-planning.git";
const FULL_SHA_LENGTH = 40;
const serviceCommit = "1".repeat(FULL_SHA_LENGTH);
const REQUIREMENTS_TRACEABILITY_PATH = "docs/course/requirements-traceability.md";
const PLANNING_PROVENANCE_PATH = "docs/course/planning-provenance.json";

interface PlanningSource {
  source: string;
  commit: string;
}

interface MetaFromStageOptions {
  staged: string;
  sourceCommit: string;
  changes: readonly string[];
  serviceSha?: string;
}

interface VerificationCase {
  name: string;
  mutate: (target: string) => Promise<void>;
  expected: RegExp;
}

interface VerificationContext {
  fixture: string;
  planning: PlanningSource;
  seed: string;
}

async function writeChange(repository: string, name: string): Promise<void> {
  const root = resolve(repository, "openspec/changes", name);
  await mkdir(resolve(root, "specs/credit-calculator"), { recursive: true });
  await writeFile(resolve(root, ".openspec.yaml"), "schema: spec-driven\ncreated: 2026-09-07\n");
  await writeFile(resolve(root, "proposal.md"), `## Why\n\nPlanning-only fixture for ${name}.\n`);
  await writeFile(resolve(root, "design.md"), "## Context\n\nNo implementation in this source.\n");
  await writeFile(
    resolve(root, "specs/credit-calculator/spec.md"),
    `## ADDED Requirements\n\n### Requirement: ${name}\n\nThe system SHALL preserve this Change.\n\n#### Scenario: Pending\n\n- **WHEN** Apply has not run\n- **THEN** implementation remains pending\n`,
  );
  await writeFile(
    resolve(root, "tasks.md"),
    "- [ ] 1.1 Implement and verify the planned behavior later.\n",
  );
}

export async function createPlanningSource(
  parent: string,
  changes: readonly string[],
): Promise<PlanningSource> {
  const source = resolve(parent, "learner-source");
  await run("git", ["init", "--quiet", source]);
  await run("git", ["-C", source, "remote", "add", "origin", planningUrl]);
  await mkdir(resolve(source, "openspec/specs"), { recursive: true });
  await mkdir(resolve(source, "openspec/changes/archive"), { recursive: true });
  await writeFile(resolve(source, "openspec/specs/.gitkeep"), "");
  await writeFile(resolve(source, "openspec/changes/archive/.gitkeep"), "");
  await forEachSequential(changes, (change) => writeChange(source, change));
  return { source, commit: await commitAll(source, "planning source") };
}

async function writeStageTransfer(target: string, options: MetaFromStageOptions): Promise<void> {
  await writeFile(
    resolve(target, "docs/course/stage-3-transfer.md"),
    [
      `- Planning source repository: \`${planningUrl}\``,
      `- Planning source SHA: \`${options.sourceCommit}\``,
      `- Service context SHA in \`services.lock.yaml\`: \`${options.serviceSha ?? serviceCommit}\``,
      "- Main specs source/target: `openspec/specs/`",
      ...options.changes.map(
        (change) => `- Active Change source/target: \`openspec/changes/${change}/\``,
      ),
      "",
    ].join("\n"),
  );
}

async function writeStageTraceability(
  target: string,
  options: MetaFromStageOptions,
): Promise<void> {
  await writeFile(
    resolve(target, REQUIREMENTS_TRACEABILITY_PATH),
    [
      "| Требование / сценарий | Источник: repo + SHA + путь | Владеющий артефакт Store | Состояние до R4 | Незавершённая task | Проверка результата | Решение / review |",
      "| --- | --- | --- | --- | --- | --- | --- |",
      ...options.changes.map((change) => {
        const specPath = `openspec/changes/${change}/specs/credit-calculator/spec.md`;
        return `| ${change} | ${planningUrl}@${options.sourceCommit}:${specPath} | ${specPath} | pending implementation | openspec/changes/${change}/tasks.md: 1.1 | Pending | pending |`;
      }),
      "",
    ].join("\n"),
  );
}

async function writeStageLock(target: string, serviceSha: string): Promise<void> {
  await writeFile(
    resolve(target, "services.lock.yaml"),
    [
      "version: 1",
      "services:",
      "  credit-calculator:",
      "    repository: https://example.invalid/service.git",
      `    commit: ${serviceSha}`,
      "    workspace: .workspace/services/credit-calculator",
      "",
    ].join("\n"),
  );
}

export async function createMetaFromStage(
  parent: string,
  name: string,
  options: MetaFromStageOptions,
): Promise<string> {
  const target = resolve(parent, name);
  await mkdir(resolve(target, "docs/course"), { recursive: true });
  await cp(resolve(options.staged, "openspec"), resolve(target, "openspec"), { recursive: true });
  await cp(
    resolve(options.staged, PLANNING_PROVENANCE_PATH),
    resolve(target, PLANNING_PROVENANCE_PATH),
  );
  await writeStageTransfer(target, options);
  await writeStageTraceability(target, options);
  await writeStageLock(target, options.serviceSha ?? serviceCommit);
  await run("git", ["init", "--quiet", target]);
  await commitAll(target, "prepared meta fixture");
  return target;
}

async function readManifest(output: string): Promise<PlanningProvenance> {
  return JSON.parse(
    await readFile(resolve(output, PLANNING_PROVENANCE_PATH), "utf8"),
  ) as PlanningProvenance;
}

async function sourceInventoryPaths(
  planning: PlanningSource,
  activeChanges: readonly string[],
): Promise<string[]> {
  const { stdout } = await run("git", [
    "-C",
    planning.source,
    "ls-tree",
    "-r",
    "--name-only",
    planning.commit,
    "--",
    "openspec/specs",
    ...activeChanges.map((change) => `openspec/changes/${change}`),
  ]);
  return stdout.trim().split("\n").toSorted();
}

export async function assertManifestInventory(
  planning: PlanningSource,
  output: string,
  activeChanges: readonly string[],
): Promise<void> {
  const manifest = await readManifest(output);
  const manifestPaths = manifest.files.map(({ path }) => path);
  assert.deepEqual(manifestPaths, await sourceInventoryPaths(planning, activeChanges));
  assert.ok(
    manifestPaths.indexOf("openspec/changes/add-reset-and-years-term/README.md") <
      manifestPaths.indexOf("openspec/changes/add-reset-and-years-term/design.md"),
    "mixed-case paths must use locale-independent lexical ordering",
  );
  assert.equal(manifest.source.commit, planning.commit);
  assert.equal(manifest.source.repository, planningUrl);
}

export async function stageTwoChanges(
  fixture: string,
  planning: PlanningSource,
): Promise<{ planning: PlanningSource; output: string; result: StageCourseImportResult }> {
  await writeChange(planning.source, "add-payment-summary");
  await writeFile(
    resolve(planning.source, "openspec/changes/add-reset-and-years-term/README.md"),
    "# Mixed-case inventory fixture\n",
  );
  const updated = {
    ...planning,
    commit: await commitAll(planning.source, "add optional AI Change"),
  };
  const output = resolve(fixture, "stage-two");
  const result = await stageCourseImport({ ...updated, output });
  return { planning: updated, output, result };
}

function setEnvironment(values: Record<string, string>): void {
  Object.entries(values).forEach(([name, value]) => {
    Reflect.set(process.env, name, value);
  });
}

export function restoreEnvironment(previous: Record<string, string | undefined>): void {
  Object.entries(previous).forEach(([name, value]) => {
    if (value === undefined) Reflect.deleteProperty(process.env, name);
    else Reflect.set(process.env, name, value);
  });
}

async function writeRewriteConfig(fixture: string): Promise<string> {
  const globalConfig = resolve(fixture, "gitconfig");
  await writeFile(
    globalConfig,
    '[url "ssh://git@example.invalid/"]\n\tinsteadOf = https://example.invalid/\n',
  );
  return globalConfig;
}

export async function assertStageIgnoresRewrite(
  fixture: string,
  planning: PlanningSource,
): Promise<void> {
  const globalConfig = await writeRewriteConfig(fixture);
  setEnvironment({ GIT_CONFIG_GLOBAL: globalConfig, GIT_CONFIG_NOSYSTEM: "1" });
  const { stdout } = await run("git", ["-C", planning.source, "remote", "get-url", "origin"]);
  assert.match(stdout, /^ssh:\/\//u, "the fixture must reproduce the rewrite");
  const output = resolve(fixture, "stage-rewrite");
  await stageCourseImport({ ...planning, output });
  const manifest = await readManifest(output);
  assert.equal(manifest.source.repository, planningUrl);
}

export async function assertInvalidOutputsRejected(
  planning: PlanningSource,
  outputs: readonly string[],
): Promise<void> {
  await outputs.reduce<Promise<void>>(async (previous, output) => {
    await previous;
    await assert.rejects(
      stageCourseImport({ ...planning, output }),
      /stage output must be outside the planning source checkout/u,
    );
    await assert.rejects(access(output));
  }, Promise.resolve());
}

export async function assertSymlinkSeparation(
  fixture: string,
  planning: PlanningSource,
): Promise<void> {
  const sourceAlias = resolve(fixture, "source-alias");
  await symlink(planning.source, sourceAlias, "dir");
  await assert.rejects(
    stageCourseImport({ ...planning, output: resolve(sourceAlias, "must-not-exist") }),
    /stage output must be outside the planning source checkout/u,
  );
  await assert.rejects(access(resolve(planning.source, "must-not-exist")));
  const { stdout: sourceStatus } = await run("git", [
    "-C",
    planning.source,
    "status",
    "--porcelain=v1",
    "--untracked-files=all",
  ]);
  assert.equal(sourceStatus, "", "invalid outputs must not mutate the planning source");
}

export async function assertBrokenOutputRejected(
  fixture: string,
  planning: PlanningSource,
): Promise<void> {
  const brokenOutput = resolve(fixture, "broken-output");
  await symlink(resolve(fixture, "missing-target"), brokenOutput);
  await assert.rejects(
    stageCourseImport({ ...planning, output: brokenOutput }),
    /stage output already exists/u,
  );
}

export async function stageRejectsCredential(
  fixture: string,
  planning: PlanningSource,
): Promise<void> {
  const directOutput = resolve(fixture, "direct-output");
  await assert.rejects(
    stageCourseImport({ ...planning, output: directOutput }),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /credential-free HTTPS URL/u);
      assert.doesNotMatch(error.message, /fixture-user|fixture-password/u);
      return true;
    },
  );
  await assert.rejects(access(directOutput));
}

function runStageCli(
  planning: PlanningSource,
  output: string,
): Promise<(Error & { stdout?: string; stderr?: string }) | undefined> {
  return run(
    resolve(projectRoot, "node_modules/.bin/tsx"),
    [
      resolve(projectRoot, "scripts/course/prepare-course-import.ts"),
      "stage",
      "--source",
      planning.source,
      "--commit",
      planning.commit,
      "--output",
      output,
    ],
    { cwd: projectRoot },
  ).then(
    () => undefined,
    (error: unknown) => error as Error & { stdout?: string; stderr?: string },
  );
}

export async function assertCliOriginRejected(
  fixture: string,
  planning: PlanningSource,
  credential: string,
): Promise<void> {
  const cliOutput = resolve(fixture, "cli-output");
  const cliFailure = await runStageCli(planning, cliOutput);
  assert.ok(cliFailure, "CLI must reject an origin containing userinfo");
  const cliOutputText = `${cliFailure.stdout ?? ""}${cliFailure.stderr ?? ""}`;
  assert.match(cliOutputText, /credential-free HTTPS URL/u);
  assert.doesNotMatch(cliOutputText, /fixture-user|fixture-password/u);
  assert.doesNotMatch(cliOutputText, new RegExp(credential, "u"));
  await assert.rejects(access(cliOutput));
}

export async function verifyExtendedTraceability(
  fixture: string,
  planning: PlanningSource,
  seed: string,
): Promise<void> {
  const extended = resolve(fixture, "meta-new-r4-row");
  await run("git", ["clone", "--quiet", seed, extended]);
  const traceabilityPath = resolve(extended, REQUIREMENTS_TRACEABILITY_PATH);
  const traceability = await readFile(traceabilityPath, "utf8");
  await writeFile(
    traceabilityPath,
    `${traceability.trimEnd()}\n| Inclusive amount limits | condition R4 | openspec/changes/limit-credit-amount/specs/credit-calculator/spec.md | pending implementation | openspec/changes/limit-credit-amount/tasks.md: 1.1 | Boundary checks | pending |\n`,
  );
  await commitAll(extended, "add a new R4 traceability row");
  await verifyCourseImport(planning.source, extended);
}

export const verificationCases: readonly VerificationCase[] = [
  {
    name: "missing",
    mutate: (target: string) =>
      rm(resolve(target, "openspec/changes/add-payment-summary"), { recursive: true }),
    expected: /missing openspec\/changes\/add-payment-summary/u,
  },
  {
    name: "extra",
    mutate: (target: string) =>
      writeFile(resolve(target, "openspec/changes/add-reset-and-years-term/extra.md"), "extra\n"),
    expected: /unexpected imported files: .*extra\.md/u,
  },
  {
    name: "mismatch",
    mutate: (target: string) =>
      writeFile(
        resolve(target, "openspec/changes/add-reset-and-years-term/proposal.md"),
        "changed\n",
      ),
    expected: /planning file differs.*proposal\.md/u,
  },
  {
    name: "lost-inherited-row",
    mutate: async (target: string): Promise<void> => {
      const path = resolve(target, REQUIREMENTS_TRACEABILITY_PATH);
      const content = await readFile(path, "utf8");
      await writeFile(
        path,
        content
          .split("\n")
          .filter((line) => !line.startsWith("| add-payment-summary |"))
          .join("\n"),
      );
    },
    expected: /missing inherited requirement row for add-payment-summary/u,
  },
  {
    name: "changed-inherited-status",
    mutate: async (target: string): Promise<void> => {
      const path = resolve(target, REQUIREMENTS_TRACEABILITY_PATH);
      const content = await readFile(path, "utf8");
      await writeFile(path, content.replace("| pending implementation |", "| baseline |"));
    },
    expected: /inherited row status changed for add-payment-summary/u,
  },
];

async function assertVerificationCase(
  context: VerificationContext,
  candidate: VerificationCase,
): Promise<void> {
  const target = resolve(context.fixture, `meta-${candidate.name}`);
  await run("git", ["clone", "--quiet", context.seed, target]);
  await candidate.mutate(target);
  await commitAll(target, candidate.name);
  await assert.rejects(verifyCourseImport(context.planning.source, target), candidate.expected);
}

export async function assertVerificationCases(
  context: VerificationContext,
  candidates: readonly VerificationCase[],
): Promise<void> {
  await candidates.reduce<Promise<void>>(
    (previous, candidate) => previous.then(() => assertVerificationCase(context, candidate)),
    Promise.resolve(),
  );
}

export async function addMainSpec(planning: PlanningSource): Promise<PlanningSource> {
  const mainSpecPath = "openspec/specs/credit-calculator/spec.md";
  await mkdir(resolve(planning.source, mainSpecPath, ".."), { recursive: true });
  await writeFile(
    resolve(planning.source, mainSpecPath),
    [
      "## Requirements",
      "",
      "### Requirement: Imported source behavior",
      "",
      "The source records behavior without proving its runtime status.",
      "",
    ].join("\n"),
  );
  const commit = await commitAll(planning.source, "add a source main spec");
  return { ...planning, commit };
}

export async function mapImportedMainRequirement(
  target: string,
  planningCommit: string,
): Promise<void> {
  const mainSpecPath = "openspec/specs/credit-calculator/spec.md";
  const traceabilityPath = resolve(target, REQUIREMENTS_TRACEABILITY_PATH);
  const traceability = await readFile(traceabilityPath, "utf8");
  await writeFile(
    traceabilityPath,
    `${traceability.trimEnd()}\n| Imported source behavior | ${planningUrl}@${planningCommit}:${mainSpecPath} | ${mainSpecPath} | runtime status not proven | not applicable | Read the imported source | pending review |\n`,
  );
  await commitAll(target, "map the imported main requirement without inventing baseline status");
}
