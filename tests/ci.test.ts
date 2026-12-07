import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { test } from "node:test";
import { root } from "../scripts/config.js";

test("CI checks the same example base that README publishes", async () => {
  const [workflow, readme] = await Promise.all([
    readFile(resolve(root, ".github/workflows/ci.yml"), "utf8"),
    readFile(resolve(root, "README.md"), "utf8"),
  ]);
  const branch = workflow.match(/^\s*EXAMPLE_BRANCH:\s*(\S+)\s*$/mu)?.[1];
  assert.ok(branch, "the workflow names EXAMPLE_BRANCH");
  assert.ok(readme.includes(`\`${branch}\``), `README names ${branch}`);
});
