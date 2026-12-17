import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";

import { ESLint } from "eslint";

import { storeId } from "../../scripts/bootstrap.js";
import { readLock } from "../../scripts/config.js";
import {
  assertInheritedTraceability,
  readPlanningProvenance,
} from "../../scripts/course/course-context.js";

const root = resolve(import.meta.dirname, "../..");
const planningManifest = resolve(root, "docs/course/planning-provenance.json");
const hasPlanningManifest = async (): Promise<boolean> =>
  access(planningManifest)
    .then(() => true)
    .catch(() => false);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

async function readPackageScripts(): Promise<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(await readFile(resolve(root, "package.json"), "utf8"));
  assert.ok(isRecord(parsed));
  assert.ok(isRecord(parsed.scripts));
  return parsed.scripts;
}

async function requiredContextFiles(): Promise<string[]> {
  const files = [
    "AGENTS.md",
    "CONTEXT.md",
    "README.md",
    "product.yaml",
    ".agents/skills/grill-with-docs/SKILL.md",
    ".agents/skills/domain-modeling/SKILL.md",
  ];
  return (await hasPlanningManifest())
    ? files
    : [...files, "openspec/specs/credit-calculator/spec.md"];
}

test("Store checks do not require or execute the service", async () => {
  const scripts = await readPackageScripts();
  assert.equal(scripts.setup, "npm run doctor && npm run check");
  assert.equal(
    scripts.check,
    "npm run typecheck && npm run lint && npm run format:check && npm run spell && npm run layers && npm run unused && npm run copies && npm test && npm run skills:check && npm run openspec:validate && npm run privacy:scan",
  );
  ["start", "acceptance:http", "validate:structure", "contract:check"].forEach((script) => {
    assert.equal(scripts[script], undefined);
  });
  await readLock();
  const files = await requiredContextFiles();
  await Promise.all(files.map((file) => access(resolve(root, file))));
  const { stdout } = await promisify(execFile)("git", ["ls-files", ".workspace"], { cwd: root });
  assert.equal(stdout.trim(), "", "service snapshot must not be tracked");
});

test("lock pins a full SHA and ignored workspace", async () => {
  const lock = await readFile(resolve(root, "services.lock.yaml"), "utf8");
  assert.match(lock, /repository:\s*https:\/\/\S+/);
  assert.match(lock, /commit:\s*[0-9a-f]{40}/);
  assert.match(lock, /workspace:\s*\.workspace\/services\/credit-calculator/);
});

test("prepared personal context separates planning provenance from the service pin", async (context) => {
  if (!(await hasPlanningManifest())) {
    context.skip("the pristine template has no personal planning import");
    return;
  }
  const [provenance, lock] = await Promise.all([readPlanningProvenance(root), readLock()]);
  assert.match(provenance.source.commit, /^[0-9a-f]{40}$/u);
  assert.match(lock.commit, /^[0-9a-f]{40}$/u);
  assert.equal(provenance.source.workspace, ".workspace/planning/stage-3");
  assert.ok(provenance.imports.activeChanges.length >= 1);
  assert.deepEqual(provenance.imports.activeChanges, [...provenance.imports.activeChanges].sort());
  await Promise.all(provenance.files.map((file) => access(resolve(root, file.path))));
  provenance.imports.activeChanges.forEach((change) => {
    assert.ok(
      provenance.files.some(({ path }) => path === `openspec/changes/${change}/tasks.md`),
      `missing tasks.md for ${change}`,
    );
  });
});

test("OpenSpec Store identity is committed and points to this meta repository", async () => {
  const [store, lock] = await Promise.all([
    readFile(resolve(root, ".openspec-store/store.yaml"), "utf8"),
    readFile(resolve(root, "services.lock.yaml"), "utf8"),
  ]);
  assert.match(store, /^version:\s*1$/m);
  assert.match(store, new RegExp(`^id:\\s*${storeId}$`, "m"));
  assert.match(
    store,
    /remote:\s*https:\/\/github\.com\/apolenkov\/ai-pdlc-learning-stage-4-requirements\.git/,
  );
  assert.match(
    lock,
    /repository:\s*https:\/\/github\.com\/apolenkov\/ai-pdlc-learning-stage-4-code\.git/u,
  );
});

async function readRoute() {
  const files = ["README.md", "docs/workspace-setup.md", "docs/planning-workflow.md"];
  return (await Promise.all(files.map((file) => readFile(resolve(root, file), "utf8")))).join("\n");
}

test("Store setup has no custom wrapper and the learner route names no personal home path", async () => {
  const [packageJson, readme] = await Promise.all([
    readFile(resolve(root, "package.json"), "utf8"),
    readRoute(),
  ]);
  await assert.rejects(access(resolve(root, "scripts/store.ts")));
  assert.doesNotMatch(packageJson, /store:ensure/u);
  assert.doesNotMatch(
    readme,
    /(?:\/Users\/|\/home\/|[A-Za-z]:\\Users\\)[^\s/\\<]+/u,
    "no personal home path",
  );
});

async function readOrganizerCopyBlock(): Promise<string> {
  const organizer = await readFile(resolve(root, "docs/organizer-stage-4.md"), "utf8");
  const copyBlock =
    /```bash\n(mkdir -p openspec\/specs docs\/course[\s\S]*?cp docs\/templates\/requirements-traceability\.md docs\/course\/requirements-traceability\.md)\n```/u.exec(
      organizer,
    )?.[1];
  assert.ok(copyBlock, "organizer copy block must remain executable");
  return copyBlock;
}

async function prepareOrganizerFixture(target: string, staged: string): Promise<string> {
  const change = "existing-change";
  await mkdir(resolve(target, "openspec/changes", change), { recursive: true });
  await mkdir(resolve(staged, "openspec/specs"), { recursive: true });
  await mkdir(resolve(staged, "openspec/changes", change), { recursive: true });
  await mkdir(resolve(staged, "docs/course"), { recursive: true });
  await writeFile(resolve(target, "openspec/changes", change, "preserved.txt"), "original\n");
  await writeFile(
    resolve(staged, "openspec/changes", change, "must-not-copy.txt"),
    "replacement\n",
  );
  await writeFile(
    resolve(staged, "docs/course/planning-provenance.json"),
    JSON.stringify({
      imports: { activeChanges: [change] },
    }),
  );
  return change;
}

async function runCopyBlock(
  copyBlock: string,
  target: string,
  staged: string,
): Promise<(Error & { stderr?: string }) | undefined> {
  return promisify(execFile)("/bin/bash", ["-c", copyBlock], {
    cwd: target,
    env: { ...process.env, staged_import: staged },
  }).then(
    () => undefined,
    (error: unknown) => error as Error & { stderr?: string },
  );
}

test("organizer copy guard stops before overwriting an inherited Change", async () => {
  const copyBlock = await readOrganizerCopyBlock();
  const fixture = await mkdtemp(resolve(tmpdir(), "course-organizer-copy-"));
  const target = resolve(fixture, "target");
  const staged = resolve(fixture, "staged");
  try {
    const change = await prepareOrganizerFixture(target, staged);
    const failure = await runCopyBlock(copyBlock, target, staged);
    assert.ok(failure, "copy block must stop when an inherited Change already exists");
    assert.match(failure.stderr ?? "", /STOP: target Change already exists: existing-change/u);
    await access(resolve(target, "openspec/changes", change, "preserved.txt"));
    await assert.rejects(access(resolve(target, "openspec/changes", change, "must-not-copy.txt")));
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});

test("OpenSpec skills live in the universal .agents/skills tree", async () => {
  await Promise.all(
    ["openspec-propose", "openspec-apply-change", "openspec-archive-change"].map(async (skill) => {
      const content = await readFile(resolve(root, ".agents", "skills", skill, "SKILL.md"), "utf8");
      assert.doesNotMatch(
        content,
        /generatedBy:/,
        `${skill}: OpenSpec 2.x skills carry no generatedBy`,
      );
    }),
  );
  assert.equal(
    existsSync(resolve(root, ".agents", "skills", "openspec", "SKILL.md")),
    true,
    "OpenSpec 2.2 router skill must be present",
  );
  assert.equal(
    existsSync(resolve(root, ".kilo", "command")),
    false,
    "/opsx commands were removed in OpenSpec 2.0",
  );
  assert.equal(existsSync(resolve(root, ".opencode")), false, ".opencode must stay retired");
});

test("the template carries the transfer templates, a prepared context its inherited traceability", async () => {
  if (!(await hasPlanningManifest())) {
    await Promise.all(
      ["stage-3-transfer", "requirements-traceability"].map((name) =>
        access(resolve(root, "docs/templates", `${name}.md`)),
      ),
    );
    return;
  }
  const [transfer, traceability, config, provenance] = await Promise.all([
    readFile(resolve(root, "docs/course/stage-3-transfer.md"), "utf8"),
    readFile(resolve(root, "docs/course/requirements-traceability.md"), "utf8"),
    readFile(resolve(root, "openspec/config.yaml"), "utf8"),
    readPlanningProvenance(root),
  ]);
  await assertInheritedTraceability(root, traceability, provenance);
  provenance.imports.activeChanges.forEach((change) => {
    assert.match(transfer, new RegExp(change, "u"));
  });
  assert.doesNotMatch(config, /add-reset-and-years-term|add-payment-summary/u);
});

test("the learner route never forces a push or targets upstream or main", async () => {
  const readme = await readRoute();
  assert.match(readme, /^\s*git push\s+/mu);
  assert.doesNotMatch(
    readme,
    /remote add fork|push_remote=fork|git push[^\n]*upstream|git push[^\n]*\bmain\b|--force/u,
  );
});

test("product.yaml points at the service lock and has no workspace key", async () => {
  const product = await readFile(resolve(root, "product.yaml"), "utf8");
  assert.doesNotMatch(product, /^workspace:/m);
  assert.match(product, /^service_lock: services\.lock\.yaml$/m);
});

test("ESLint ignores local snapshots in .workspace", async () => {
  const eslint = new ESLint({ cwd: root });
  const [snapshot] = await eslint.lintText("export const broken: = 1;\n", {
    filePath: resolve(root, ".workspace/planning/scripts/snapshot.ts"),
  });
  assert.ok(snapshot);
  assert.equal(snapshot.errorCount, 0);
  assert.equal(snapshot.fatalErrorCount, 0);
});

test("generated and local artifacts stay outside Git", async () => {
  const gitignore = await readFile(resolve(root, ".gitignore"), "utf8");
  [
    "node_modules/",
    "dist/",
    "coverage/",
    "test-results/",
    "playwright-report/",
    ".workspace/",
    ".env",
    ".DS_Store",
    ".idea/",
    ".vscode/",
    "*.log",
  ].forEach((entry) => {
    assert.match(gitignore, new RegExp(`^${entry.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "m"));
  });
});
