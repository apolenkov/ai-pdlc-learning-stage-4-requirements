import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readStoreId, root } from "../scripts/config.js";

async function withStoreFile(content: string | undefined, body: (directory: string) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(resolve(tmpdir(), "meta-store-id-"));
  try {
    if (content !== undefined) {
      await mkdir(resolve(directory, ".openspec-store"));
      await writeFile(resolve(directory, ".openspec-store/store.yaml"), content);
    }
    await body(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test("the Store id is the one this checkout declares in .openspec-store/store.yaml", async () => {
  assert.equal(await readStoreId(root), "sdd-credit-calculator-product-meta");
  await withStoreFile("version: 1\nid: another-store\nremote: https://example.invalid/x.git\n", async (directory) => {
    assert.equal(await readStoreId(directory), "another-store");
  });
});

test("a missing, broken or empty Store declaration is an error, not a default", async () => {
  await withStoreFile(undefined, async (directory) => {
    await assert.rejects(readStoreId(directory), /ENOENT/u);
  });
  await withStoreFile("id: [unclosed\n", async (directory) => {
    await assert.rejects(readStoreId(directory), /invalid YAML/u);
  });
  for (const content of ["version: 1\n", "id: \"\"\n", "id: [a, b]\n", "- id\n"]) {
    await withStoreFile(content, async (directory) => {
      await assert.rejects(readStoreId(directory), /expected a non-empty id/u, content);
    });
  }
});
