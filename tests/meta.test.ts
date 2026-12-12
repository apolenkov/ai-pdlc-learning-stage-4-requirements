import { test } from "node:test";
import assert from "node:assert/strict";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { storeId } from "../scripts/bootstrap.js";
import { readLock } from "../scripts/config.js";
import { assertInheritedTraceability, readPlanningProvenance } from "../scripts/course-context.js";

const root = resolve(import.meta.dirname, "..");
const planningManifest = resolve(root, "docs/course/planning-provenance.json");
const hasPlanningManifest = async (): Promise<boolean> => access(planningManifest).then(() => true).catch(() => false);

test("Store checks do not require or execute the service", async () => {
  const pkg = JSON.parse(await readFile(resolve(root, "package.json"), "utf8"));
  assert.equal(pkg.scripts.setup, "npm run doctor && npm run check");
  assert.equal(pkg.scripts.check, "npm run typecheck && npm run lint && npm test && npm run skills:check && npm run openspec:validate && npm run privacy:scan");
  for (const script of ["start", "acceptance:http", "validate:structure", "contract:check"]) {
    assert.equal(pkg.scripts[script], undefined);
  }
  await readLock();
  const files = ["AGENTS.md", "CONTEXT.md", "README.md", "product.yaml", ".agents/skills/grill-with-docs/SKILL.md", ".agents/skills/domain-modeling/SKILL.md"];
  files.push("openspec/specs/credit-calculator/spec.md");
  if (await hasPlanningManifest()) files.pop();
  for (const file of files) {
    await access(resolve(root, file));
  }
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
  if (!await hasPlanningManifest()) {
    context.skip("the pristine template has no personal planning import");
    return;
  }
  const [provenance, lock] = await Promise.all([readPlanningProvenance(root), readLock()]);
  assert.match(provenance.source.commit, /^[0-9a-f]{40}$/u);
  assert.match(lock.commit, /^[0-9a-f]{40}$/u);
  assert.equal(provenance.source.workspace, ".workspace/planning/stage-3");
  assert.ok(provenance.imports.activeChanges.length >= 1);
  assert.deepEqual(provenance.imports.activeChanges, [...provenance.imports.activeChanges].sort());
  for (const file of provenance.files) await access(resolve(root, file.path));
  for (const change of provenance.imports.activeChanges) {
    assert.ok(
      provenance.files.some(({ path }) => path === `openspec/changes/${change}/tasks.md`),
      `missing tasks.md for ${change}`,
    );
  }
});

test("OpenSpec Store identity is committed and points to this meta repository", async () => {
  const [store, lock] = await Promise.all([
    readFile(resolve(root, ".openspec-store/store.yaml"), "utf8"),
    readFile(resolve(root, "services.lock.yaml"), "utf8"),
  ]);
  assert.match(store, /^version:\s*1$/m);
  assert.match(store, new RegExp(`^id:\\s*${storeId}$`, "m"));
  assert.match(store, /remote:\s*https:\/\/github\.com\/apolenkov\/ai-pdlc-learning-stage-4-requirements\.git/);
  assert.match(lock, /repository:\s*https:\/\/github\.com\/apolenkov\/ai-pdlc-learning-stage-4-code\.git/u);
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
  assert.doesNotMatch(readme, /(?:\/Users\/|\/home\/|[A-Za-z]:\\Users\\)[^\s/\\<]+/u, "no personal home path");
});

test("organizer copy guard stops before overwriting an inherited Change", async () => {
  const organizer = await readFile(resolve(root, "docs/organizer-stage-4.md"), "utf8");
  const copyBlock = organizer.match(/```bash\n(mkdir -p openspec\/specs docs\/course[\s\S]*?cp docs\/templates\/requirements-traceability\.md docs\/course\/requirements-traceability\.md)\n```/u)?.[1];
  assert.ok(copyBlock, "organizer copy block must remain executable");

  const fixture = await mkdtemp(resolve(tmpdir(), "course-organizer-copy-"));
  const target = resolve(fixture, "target");
  const staged = resolve(fixture, "staged");
  const change = "existing-change";
  try {
    await mkdir(resolve(target, "openspec/changes", change), { recursive: true });
    await mkdir(resolve(staged, "openspec/specs"), { recursive: true });
    await mkdir(resolve(staged, "openspec/changes", change), { recursive: true });
    await mkdir(resolve(staged, "docs/course"), { recursive: true });
    await writeFile(resolve(target, "openspec/changes", change, "preserved.txt"), "original\n");
    await writeFile(resolve(staged, "openspec/changes", change, "must-not-copy.txt"), "replacement\n");
    await writeFile(resolve(staged, "docs/course/planning-provenance.json"), JSON.stringify({
      imports: { activeChanges: [change] },
    }));

    const failure = await promisify(execFile)("/bin/bash", ["-c", copyBlock], {
      cwd: target,
      env: { ...process.env, staged_import: staged },
    }).then(
      () => undefined,
      (error: unknown) => error as Error & { stderr?: string },
    );
    assert.ok(failure, "copy block must stop when an inherited Change already exists");
    assert.match(failure.stderr ?? "", /STOP: target Change already exists: existing-change/u);
    await access(resolve(target, "openspec/changes", change, "preserved.txt"));
    await assert.rejects(access(resolve(target, "openspec/changes", change, "must-not-copy.txt")));
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});

test("OpenSpec skills live in the universal .agents/skills tree", async () => {
  for (const skill of ["openspec-propose", "openspec-apply-change", "openspec-archive-change"]) {
    const content = await readFile(resolve(root, ".agents", "skills", skill, "SKILL.md"), "utf8");
    assert.doesNotMatch(content, /generatedBy:/, `${skill}: OpenSpec 2.x skills carry no generatedBy`);
  }
  assert.equal(existsSync(resolve(root, ".agents", "skills", "openspec", "SKILL.md")), true, "OpenSpec 2.2 router skill must be present");
  assert.equal(existsSync(resolve(root, ".kilo", "command")), false, "/opsx commands were removed in OpenSpec 2.0");
  assert.equal(existsSync(resolve(root, ".opencode")), false, ".opencode must stay retired");
});

test("the template carries the transfer templates, a prepared context its inherited traceability", async () => {
  if (!await hasPlanningManifest()) {
    for (const name of ["stage-3-transfer", "requirements-traceability"]) {
      await access(resolve(root, "docs/templates", `${name}.md`));
    }
    return;
  }
  const [transfer, traceability, config, provenance] = await Promise.all([
    readFile(resolve(root, "docs/course/stage-3-transfer.md"), "utf8"),
    readFile(resolve(root, "docs/course/requirements-traceability.md"), "utf8"),
    readFile(resolve(root, "openspec/config.yaml"), "utf8"),
    readPlanningProvenance(root),
  ]);
  await assertInheritedTraceability(root, traceability, provenance);
  for (const change of provenance.imports.activeChanges) {
    assert.match(transfer, new RegExp(change, "u"));
  }
  assert.doesNotMatch(config, /add-reset-and-years-term|add-payment-summary/u);
});

test("the learner route never forces a push or targets upstream or main", async () => {
  const readme = await readRoute();
  assert.match(readme, /^\s*git push\s+/mu);
  assert.doesNotMatch(readme, /remote add fork|push_remote=fork|git push[^\n]*upstream|git push[^\n]*\bmain\b|--force/u);
});

test("product.yaml points at the service lock and has no workspace key", async () => {
  const product = await readFile(resolve(root, "product.yaml"), "utf8");
  assert.doesNotMatch(product, /^workspace:/m);
  assert.match(product, /^service_lock: services\.lock\.yaml$/m);
});

test("generated and local artifacts stay outside Git", async () => {
  const gitignore = await readFile(resolve(root, ".gitignore"), "utf8");
  for (const entry of ["node_modules/", "dist/", "coverage/", "test-results/", "playwright-report/", ".workspace/", ".env", ".DS_Store", ".idea/", ".vscode/", "*.log"]) {
    assert.match(gitignore, new RegExp(`^${entry.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "m"));
  }
});
