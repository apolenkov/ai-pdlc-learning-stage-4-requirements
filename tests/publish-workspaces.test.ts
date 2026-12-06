import assert from "node:assert/strict";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { type PreparedWorkspace, publishPreparedWorkspaces } from "../scripts/bootstrap.js";

const exists = async (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

async function prepared(parent: string, name: string): Promise<Required<PreparedWorkspace>> {
  const temporary = join(parent, `.${name}.setup`);
  await mkdir(temporary, { recursive: true });
  await writeFile(join(temporary, "marker"), name);
  return { destination: join(parent, name), temporary };
}

async function withParent(body: (parent: string) => Promise<void>): Promise<void> {
  const parent = await mkdtemp(join(tmpdir(), "publish-workspaces-"));
  try {
    await body(parent);
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
}

test("publication moves every prepared workspace to its destination", async () => {
  await withParent(async (parent) => {
    const planning = await prepared(parent, "planning");
    const service = await prepared(parent, "service");

    await publishPreparedWorkspaces([planning, service]);

    assert.equal(await readFile(join(planning.destination, "marker"), "utf8"), "planning");
    assert.equal(await readFile(join(service.destination, "marker"), "utf8"), "service");
    assert.equal(await exists(planning.temporary), false);
    assert.equal(await exists(service.temporary), false);
  });
});

test("a workspace that was already in place is left alone", async () => {
  await withParent(async (parent) => {
    const present = join(parent, "present");
    await mkdir(present);
    await writeFile(join(present, "marker"), "kept");
    const service = await prepared(parent, "service");

    await publishPreparedWorkspaces([{ destination: present }, service]);

    assert.equal(await readFile(join(present, "marker"), "utf8"), "kept");
    assert.equal(await readFile(join(service.destination, "marker"), "utf8"), "service");
  });
});

test("a failed second publication leaves no published workspace behind", async () => {
  await withParent(async (parent) => {
    const planning = await prepared(parent, "planning");
    const service = await prepared(parent, "service");
    // A directory appeared at the service destination after preparation, so renaming onto it fails.
    await mkdir(service.destination);
    await writeFile(join(service.destination, "other"), "foreign");

    await assert.rejects(
      publishPreparedWorkspaces([planning, service]),
      (error: NodeJS.ErrnoException) => ["ENOTEMPTY", "EEXIST"].includes(error.code ?? ""),
    );

    assert.equal(await exists(planning.destination), false);
    assert.equal(await readFile(join(planning.temporary, "marker"), "utf8"), "planning");
    assert.equal(await readFile(join(service.temporary, "marker"), "utf8"), "service");
    assert.equal(await readFile(join(service.destination, "other"), "utf8"), "foreign");
  });
});
