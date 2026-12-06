import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { test } from "node:test";
import { parse } from "yaml";
import { root } from "../scripts/config.js";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

async function readYaml(path: string): Promise<Record<string, unknown>> {
  const document: unknown = parse(await readFile(resolve(root, path), "utf8"));
  assert.ok(isRecord(document), `${path} is a mapping`);
  return document;
}

test("CI checks the same example base that README publishes", async () => {
  const [workflow, readme] = await Promise.all([
    readFile(resolve(root, ".github/workflows/ci.yml"), "utf8"),
    readFile(resolve(root, "README.md"), "utf8"),
  ]);
  const branch = workflow.match(/^\s*EXAMPLE_BRANCH:\s*(\S+)\s*$/mu)?.[1];
  assert.ok(branch, "the workflow names EXAMPLE_BRANCH");
  assert.ok(readme.includes(`\`${branch}\``), `README names ${branch}`);
});

test("every workflow action is pinned to a full commit SHA and the token can only read", async () => {
  const workflow = await readYaml(".github/workflows/ci.yml");
  assert.deepEqual(workflow.permissions, { contents: "read" });
  assert.ok(isRecord(workflow.jobs));
  const references: string[] = [];
  for (const job of Object.values(workflow.jobs)) {
    assert.ok(isRecord(job) && Array.isArray(job.steps));
    for (const step of job.steps) {
      if (isRecord(step) && typeof step.uses === "string") references.push(step.uses);
      if (isRecord(step) && isRecord(step.with)) assert.notEqual(step.with["persist-credentials"], true);
    }
  }
  assert.ok(references.length >= 4, "the workflow uses actions");
  for (const reference of references) assert.match(reference, /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/u, reference);
});

test("the history scan downloads gitleaks at a pinned version and checks its digest", async () => {
  const workflow = await readYaml(".github/workflows/ci.yml");
  assert.ok(isRecord(workflow.jobs) && isRecord(workflow.jobs["history-scan"]));
  const job = workflow.jobs["history-scan"];
  assert.ok(isRecord(job.env));
  assert.match(String(job.env.GITLEAKS_VERSION), /^\d+\.\d+\.\d+$/u);
  assert.match(String(job.env.GITLEAKS_SHA256), /^[0-9a-f]{64}$/u);
  assert.ok(Array.isArray(job.steps));
  const commands = job.steps.flatMap((step) => (isRecord(step) && typeof step.run === "string" ? [step.run] : []));
  const checkout = job.steps.find((step) => isRecord(step) && typeof step.uses === "string" && step.uses.startsWith("actions/checkout@"));
  assert.ok(isRecord(checkout) && isRecord(checkout.with));
  assert.equal(checkout.with["fetch-depth"], 0, "every commit is scanned, not only the tip");
  const install = commands.find((command) => command.includes("sha256sum --check"));
  assert.ok(install, "the download is verified before it is unpacked");
  assert.ok(install.indexOf("sha256sum --check") < install.indexOf("tar "), "verify, then unpack");
  assert.ok(commands.some((command) => /gitleaks"? git\b/u.test(command)), "the scan walks the Git history");
});

test("Dependabot watches the npm packages and the GitHub Actions", async () => {
  const config = await readYaml(".github/dependabot.yml");
  assert.equal(config.version, 2);
  assert.ok(Array.isArray(config.updates));
  const ecosystems = config.updates.flatMap((update) => (isRecord(update) ? [update["package-ecosystem"]] : []));
  assert.deepEqual([...ecosystems].sort(), ["github-actions", "npm"]);
});
