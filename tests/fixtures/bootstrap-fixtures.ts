// Git and Store fixtures for tests/bootstrap/bootstrap.test.ts.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { byCodeUnit } from "../../scripts/order.js";
import { commitAll, forEachSequential, run } from "./git-fixtures.js";

export { commitAll, run };

export const planningUrl = "https://example.invalid/course-planning.git";
export const serviceUrl = "https://example.invalid/course-service.git";
export const planningWorkspace = ".workspace/planning/stage-3";
export const serviceWorkspace = ".workspace/services/credit-calculator";
export const storeId = "sdd-credit-calculator-product-meta";
const importedChanges = ["add-payment-summary", "add-reset-and-years-term"] as const;
const OPENSPEC_CHANGES = "openspec/changes";
const OPENSPEC_SPECS = "openspec/specs";
const OPENSPEC_SPECS_GITKEEP = "openspec/specs/.gitkeep";

async function writeChange(repository: string, name: string, checked = false): Promise<void> {
  const root = resolve(repository, OPENSPEC_CHANGES, name);
  await mkdir(resolve(root, "specs/credit-calculator"), { recursive: true });
  await writeFile(resolve(root, ".openspec.yaml"), "schema: spec-driven\ncreated: 2026-09-06\n");
  await writeFile(resolve(root, "proposal.md"), `## Why\n\nPlanning-only fixture for ${name}.\n`);
  await writeFile(
    resolve(root, "design.md"),
    "## Context\n\nNo application exists in this planning source.\n",
  );
  await writeFile(
    resolve(root, "specs/credit-calculator/spec.md"),
    `## ADDED Requirements\n\n### Requirement: ${name}\n\nThe planning fixture SHALL preserve this Change.\n\n#### Scenario: Pending behavior\n\n- **WHEN** Apply has not run\n- **THEN** implementation remains pending\n`,
  );
  await writeFile(
    resolve(root, "tasks.md"),
    [
      `- [${checked ? "x" : " "}] 1.1 Keep the first implementation task pending.`,
      "- [ ] 1.2 Keep the second implementation task pending.",
      "",
    ].join("\n"),
  );
  if (name === "add-reset-and-years-term") {
    await writeFile(
      resolve(root, "traceability.md"),
      "# Traceability\n\nThe inherited reset and years contract remains planning-only.\n",
    );
  }
}

export async function createPlanningFixture(
  parent: string,
): Promise<{ bare: string; commit: string; work: string }> {
  const work = resolve(parent, "planning-work");
  const bare = resolve(parent, "planning.git");
  await run("git", ["init", "--quiet", work]);
  await mkdir(resolve(work, OPENSPEC_SPECS), { recursive: true });
  await mkdir(resolve(work, "openspec/changes/archive"), { recursive: true });
  await writeFile(resolve(work, OPENSPEC_SPECS_GITKEEP), "");
  await writeFile(resolve(work, "openspec/changes/archive/.gitkeep"), "");
  await writeFile(resolve(work, "openspec/config.yaml"), "schema: spec-driven\n");
  await forEachSequential(importedChanges, (change) => writeChange(work, change));
  const commit = await commitAll(work, "planning fixture without an application or main spec");
  await run("git", ["clone", "--quiet", "--bare", work, bare]);
  return { bare, commit, work };
}

export async function createServiceFixture(
  parent: string,
): Promise<{ bare: string; commit: string }> {
  const work = resolve(parent, "service-work");
  const bare = resolve(parent, "service.git");
  await run("git", ["init", "--quiet", work]);
  await writeFile(resolve(work, "README.md"), "synthetic service source\n");
  const commit = await commitAll(work, "service fixture independent from planning");
  await run("git", ["clone", "--quiet", "--bare", work, bare]);
  return { bare, commit };
}

interface PlanningTreeEntry {
  path: string;
  blob: string;
  sha256: string;
}

interface MetaFixtureOptions {
  planning: { commit: string; work: string };
  serviceCommit: string;
}

async function planningFile(repository: string, entry: string): Promise<PlanningTreeEntry> {
  const match = /^\d+ blob ([0-9a-f]{40})\t(.+)$/u.exec(entry);
  assert.ok(match?.[1] && match[2]);
  const result = await run("git", ["-C", repository, "cat-file", "blob", match[1]], {
    encoding: "buffer",
  });
  const content = Buffer.isBuffer(result.stdout) ? result.stdout : Buffer.from(result.stdout);
  return {
    path: match[2],
    blob: match[1],
    sha256: createHash("sha256").update(content).digest("hex"),
  };
}

async function planningFiles(repository: string, commit: string): Promise<PlanningTreeEntry[]> {
  const { stdout } = await run("git", [
    "-C",
    repository,
    "ls-tree",
    "-r",
    "-z",
    commit,
    "--",
    OPENSPEC_SPECS,
    ...importedChanges.map((name) => `openspec/changes/${name}`),
  ]);
  const entries = stdout.split("\0").filter(Boolean);
  const files = await entries.reduce<Promise<PlanningTreeEntry[]>>(
    async (previous, entry) => [...(await previous), await planningFile(repository, entry)],
    Promise.resolve([]),
  );
  return files.toSorted((left, right) => byCodeUnit(left.path, right.path));
}

async function createMetaLayout(meta: string): Promise<void> {
  await mkdir(resolve(meta, ".openspec-store"), { recursive: true });
  await mkdir(resolve(meta, "openspec/changes/archive"), { recursive: true });
  await mkdir(resolve(meta, OPENSPEC_SPECS), { recursive: true });
  await mkdir(resolve(meta, "docs/course"), { recursive: true });
  await writeFile(resolve(meta, ".gitignore"), ".workspace/\n");
  await writeFile(
    resolve(meta, ".openspec-store/store.yaml"),
    ["version: 1", `id: ${storeId}`, "remote: https://example.invalid/product-meta.git", ""].join(
      "\n",
    ),
  );
  await writeFile(resolve(meta, "openspec/config.yaml"), "schema: spec-driven\n");
}

async function copyPlanningChanges(meta: string, planningWork: string): Promise<void> {
  await cp(resolve(planningWork, OPENSPEC_SPECS_GITKEEP), resolve(meta, OPENSPEC_SPECS_GITKEEP));
  await importedChanges.reduce<Promise<void>>(
    (previous, change) =>
      previous.then(() =>
        cp(
          resolve(planningWork, OPENSPEC_CHANGES, change),
          resolve(meta, OPENSPEC_CHANGES, change),
          { recursive: true },
        ),
      ),
    Promise.resolve(),
  );
  await writeChange(meta, "enforce-spec-centric-meta-contract", true);
}

async function writeMetaProvenance(meta: string, options: MetaFixtureOptions): Promise<void> {
  const manifest = {
    schemaVersion: 1,
    source: {
      repository: planningUrl,
      commit: options.planning.commit,
      workspace: planningWorkspace,
    },
    imports: {
      mainSpecsRoot: OPENSPEC_SPECS,
      activeChanges: [...importedChanges],
    },
    files: await planningFiles(options.planning.work, options.planning.commit),
  };
  await writeFile(
    resolve(meta, "docs/course/planning-provenance.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
}

async function writeMetaTransfer(meta: string, options: MetaFixtureOptions): Promise<void> {
  await writeFile(
    resolve(meta, "docs/course/stage-3-transfer.md"),
    [
      `- Planning source repository: \`${planningUrl}\``,
      `- Planning source SHA: \`${options.planning.commit}\``,
      `- Service context SHA in \`services.lock.yaml\`: \`${options.serviceCommit}\``,
      "- Imported main specs root: `openspec/specs`",
      ...importedChanges.map((name) => `- Active Change source: \`openspec/changes/${name}/\``),
      "",
    ].join("\n"),
  );
}

async function writeMetaTraceability(meta: string, options: MetaFixtureOptions): Promise<void> {
  await writeFile(
    resolve(meta, "docs/course/requirements-traceability.md"),
    [
      "| Требование / сценарий | Источник: repo + SHA + путь | Владеющий артефакт Store | Состояние до R4 | Незавершённая task | Проверка результата | Решение / review |",
      "| --- | --- | --- | --- | --- | --- | --- |",
      ...importedChanges.map((name) => {
        const specPath = `openspec/changes/${name}/specs/credit-calculator/spec.md`;
        return `| ${name} | ${planningUrl}@${options.planning.commit}:${specPath} | ${specPath} | pending implementation | openspec/changes/${name}/tasks.md: 1.1 | Pending behavior | pending |`;
      }),
      "",
    ].join("\n"),
  );
}

async function writeMetaServiceLock(meta: string, serviceCommit: string): Promise<void> {
  await writeFile(
    resolve(meta, "services.lock.yaml"),
    [
      "version: 1",
      "services:",
      "  credit-calculator:",
      `    repository: ${serviceUrl}`,
      `    commit: ${serviceCommit}`,
      `    workspace: ${serviceWorkspace}`,
      "",
    ].join("\n"),
  );
}

export async function createMetaFixture(
  parent: string,
  name: string,
  options: MetaFixtureOptions,
): Promise<string> {
  const meta = resolve(parent, name);
  await createMetaLayout(meta);
  await copyPlanningChanges(meta, options.planning.work);
  await writeMetaProvenance(meta, options);
  await writeMetaTransfer(meta, options);
  await writeMetaTraceability(meta, options);
  await writeMetaServiceLock(meta, options.serviceCommit);
  await run("git", ["init", "--quiet", meta]);
  await commitAll(meta, "meta fixture");
  return meta;
}

export function fixtureEnvironment(
  fixture: string,
  planningBare: string,
  serviceBare: string,
): NodeJS.ProcessEnv {
  return {
    ...process.env,
    XDG_DATA_HOME: resolve(fixture, "xdg-data"),
    GIT_CONFIG_COUNT: "2",
    GIT_CONFIG_KEY_0: `url.${pathToFileURL(planningBare).href}.insteadOf`,
    GIT_CONFIG_VALUE_0: planningUrl,
    GIT_CONFIG_KEY_1: `url.${pathToFileURL(serviceBare).href}.insteadOf`,
    GIT_CONFIG_VALUE_1: serviceUrl,
  };
}

export async function registerStore(meta: string, environment: NodeJS.ProcessEnv): Promise<void> {
  await run("openspec", ["store", "register", meta, "--id", storeId, "--yes", "--json"], {
    cwd: meta,
    env: environment,
  });
}

export async function createPreparedBootstrapFixture(prefix: string): Promise<{
  fixture: string;
  meta: string;
  environment: NodeJS.ProcessEnv;
  planning: { bare: string; commit: string; work: string };
  service: { bare: string; commit: string };
}> {
  const fixture = await mkdtemp(resolve(tmpdir(), prefix));
  const planning = await createPlanningFixture(fixture);
  const service = await createServiceFixture(fixture);
  assert.notEqual(planning.commit, service.commit);
  const meta = await createMetaFixture(fixture, "meta", {
    planning,
    serviceCommit: service.commit,
  });
  const environment = fixtureEnvironment(fixture, planning.bare, service.bare);
  await registerStore(meta, environment);
  return { fixture, meta, environment, planning, service };
}
