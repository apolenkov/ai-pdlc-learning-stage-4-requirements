import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { test } from "node:test";
import { bootstrap } from "../scripts/bootstrap.js";
import {
  run,
  planningUrl,
  serviceUrl,
  planningWorkspace,
  serviceWorkspace,
  storeId,
  commitAll,
  createPlanningFixture,
  createServiceFixture,
  createMetaFixture,
  fixtureEnvironment,
  registerStore,
  createPreparedBootstrapFixture,
} from "./bootstrap-fixtures.js";

test("bootstrap is idempotent with separate pinned planning and service commits", async () => {
  const prepared = await createPreparedBootstrapFixture("course-bootstrap-");
  try {
    const first = await bootstrap(prepared.meta, prepared.environment);
    const second = await bootstrap(prepared.meta, prepared.environment);
    assert.match(first, /loaded read-only planning/u);
    assert.match(second, /already at clean pinned planning/u);

    const { stdout: planningHead } = await run("git", ["-C", resolve(prepared.meta, planningWorkspace), "rev-parse", "HEAD"]);
    const { stdout: serviceHead } = await run("git", ["-C", resolve(prepared.meta, serviceWorkspace), "rev-parse", "HEAD"]);
    assert.equal(planningHead.trim(), prepared.planning.commit);
    assert.equal(serviceHead.trim(), prepared.service.commit);
    const { stdout: registry } = await run("openspec", ["store", "list", "--json"], {
      cwd: prepared.meta,
      env: prepared.environment,
    });
    assert.equal((JSON.parse(registry) as { stores: Array<{ root: string }> }).stores[0]?.root, await realpath(prepared.meta));
  } finally {
    await rm(prepared.fixture, { recursive: true, force: true });
  }
});

test("bootstrap accepts a fresh meta checkout normalized by core.autocrlf=true", async () => {
  const prepared = await createPreparedBootstrapFixture("course-bootstrap-crlf-");
  try {
    const meta = resolve(prepared.fixture, "meta-crlf");
    await run("git", ["-c", "core.autocrlf=true", "clone", "--quiet", prepared.meta, meta]);
    await run("git", ["-C", meta, "config", "core.autocrlf", "true"]);
    assert.match(
      await readFile(resolve(meta, "openspec/changes/add-payment-summary/proposal.md"), "utf8"),
      /\r\n/u,
      "fixture must exercise CRLF working-tree bytes",
    );
    const environment = {
      ...prepared.environment,
      XDG_DATA_HOME: resolve(prepared.fixture, "xdg-data-crlf"),
    };
    await run("openspec", ["store", "register", meta, "--id", storeId, "--yes", "--json"], {
      cwd: meta,
      env: environment,
    });
    assert.match(await bootstrap(meta, environment), /loaded read-only planning/u);
    assert.match(await bootstrap(meta, environment), /already at clean pinned planning/u);
  } finally {
    await rm(prepared.fixture, { recursive: true, force: true });
  }
});

test("bootstrap rejects dirty meta state before creating workspaces", async () => {
  const prepared = await createPreparedBootstrapFixture("course-bootstrap-dirty-");
  try {
    await writeFile(resolve(prepared.meta, "do-not-overwrite.md"), "keep this work\n");
    await assert.rejects(bootstrap(prepared.meta, prepared.environment), /meta checkout has local changes/u);
    await assert.rejects(readFile(resolve(prepared.meta, serviceWorkspace, "README.md"), "utf8"));
    await assert.rejects(readFile(resolve(prepared.meta, planningWorkspace, "openspec/config.yaml"), "utf8"));
    assert.equal(await readFile(resolve(prepared.meta, "do-not-overwrite.md"), "utf8"), "keep this work\n");
  } finally {
    await rm(prepared.fixture, { recursive: true, force: true });
  }
});

test("bootstrap rejects a documented service SHA that differs from the independent service pin", async () => {
  const prepared = await createPreparedBootstrapFixture("course-bootstrap-provenance-");
  try {
    const transferPath = resolve(prepared.meta, "docs/course/stage-3-transfer.md");
    const transfer = await readFile(transferPath, "utf8");
    await writeFile(transferPath, transfer.replace(prepared.service.commit, prepared.planning.commit));
    await commitAll(prepared.meta, "mismatched service provenance fixture");
    await assert.rejects(bootstrap(prepared.meta, prepared.environment), /service SHA .* does not match services\.lock\.yaml/u);
    await assert.rejects(readFile(resolve(prepared.meta, serviceWorkspace, "README.md"), "utf8"));
  } finally {
    await rm(prepared.fixture, { recursive: true, force: true });
  }
});

for (const mismatch of [
  {
    name: "a lost imported Change",
    path: "openspec/changes/add-payment-summary",
    mutate: async (path: string) => rm(path, { recursive: true }),
    expected: /prepared course context is missing openspec\/changes\/add-payment-summary/u,
  },
  {
    name: "a missing file from the second imported Change",
    path: "openspec/changes/add-payment-summary/design.md",
    mutate: async (path: string) => rm(path),
    expected: /planning inventory.*missing imported files: .*add-payment-summary\/design\.md/u,
  },
  {
    name: "an extra file in an imported Change",
    path: "openspec/changes/add-reset-and-years-term/extra.md",
    mutate: async (path: string) => writeFile(path, "not present in the planning source tree\n"),
    expected: /planning inventory.*unexpected imported files: .*extra\.md/u,
  },
  {
    name: "changed bytes in an imported Change",
    path: "openspec/changes/add-reset-and-years-term/proposal.md",
    mutate: async (path: string) => writeFile(path, "## Why\n\nChanged after the accepted planning SHA.\n"),
    expected: /planning file differs.*add-reset-and-years-term\/proposal\.md/u,
  },
  {
    name: "a fabricated substantive main spec",
    path: "openspec/specs/credit-calculator/spec.md",
    mutate: async (path: string) => {
      await mkdir(resolve(path, ".."), { recursive: true });
      await writeFile(path, "# Fake implemented baseline\n");
    },
    expected: /planning inventory.*unexpected imported files: .*openspec\/specs\/credit-calculator\/spec\.md/u,
  },
] as const) {
  test(`bootstrap rejects ${mismatch.name}`, async () => {
    const prepared = await createPreparedBootstrapFixture("course-bootstrap-tree-");
    try {
      await mismatch.mutate(resolve(prepared.meta, mismatch.path));
      await commitAll(prepared.meta, `fixture with ${mismatch.name}`);
      await assert.rejects(bootstrap(prepared.meta, prepared.environment), mismatch.expected);
      await assert.rejects(readFile(resolve(prepared.meta, serviceWorkspace, "README.md"), "utf8"));
    } finally {
      await rm(prepared.fixture, { recursive: true, force: true });
    }
  });
}

test("bootstrap rejects checked implementation tasks in any imported Change", async () => {
  const prepared = await createPreparedBootstrapFixture("course-bootstrap-checked-");
  try {
    const tasksPath = resolve(prepared.meta, "openspec/changes/add-payment-summary/tasks.md");
    await writeFile(tasksPath, (await readFile(tasksPath, "utf8")).replace("- [ ]", "- [x]"));
    await commitAll(prepared.meta, "checked imported task fixture");
    await assert.rejects(bootstrap(prepared.meta, prepared.environment), /add-payment-summary\/tasks\.md must keep all implementation tasks pending/u);
  } finally {
    await rm(prepared.fixture, { recursive: true, force: true });
  }
});

test("bootstrap rejects a wrong planning repository without falling back to the service", async () => {
  const prepared = await createPreparedBootstrapFixture("course-bootstrap-source-");
  try {
    const manifestPath = resolve(prepared.meta, "docs/course/planning-provenance.json");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as { source: { repository: string } };
    manifest.source.repository = serviceUrl;
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    const transferPath = resolve(prepared.meta, "docs/course/stage-3-transfer.md");
    await writeFile(transferPath, (await readFile(transferPath, "utf8")).replace(planningUrl, serviceUrl));
    await commitAll(prepared.meta, "wrong planning source fixture");
    await assert.rejects(bootstrap(prepared.meta, prepared.environment), /pinned source commit is unavailable/u);
    await assert.rejects(readFile(resolve(prepared.meta, planningWorkspace, "openspec/config.yaml"), "utf8"));
  } finally {
    await rm(prepared.fixture, { recursive: true, force: true });
  }
});

test("bootstrap rejects a source SHA whose tree is not available from the declared planning repository", async () => {
  const prepared = await createPreparedBootstrapFixture("course-bootstrap-sha-");
  try {
    const manifestPath = resolve(prepared.meta, "docs/course/planning-provenance.json");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as { source: { commit: string } };
    manifest.source.commit = prepared.service.commit;
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    const transferPath = resolve(prepared.meta, "docs/course/stage-3-transfer.md");
    await writeFile(transferPath, (await readFile(transferPath, "utf8")).replace(prepared.planning.commit, prepared.service.commit));
    await commitAll(prepared.meta, "wrong planning SHA fixture");
    await assert.rejects(bootstrap(prepared.meta, prepared.environment), /pinned source commit is unavailable/u);
  } finally {
    await rm(prepared.fixture, { recursive: true, force: true });
  }
});

test("bootstrap rejects a dirty existing planning snapshot without replacing it", async () => {
  const prepared = await createPreparedBootstrapFixture("course-bootstrap-planning-dirty-");
  try {
    await bootstrap(prepared.meta, prepared.environment);
    const sourceReadme = resolve(prepared.meta, planningWorkspace, "README-local.md");
    await writeFile(sourceReadme, "preserve this local snapshot change\n");
    await assert.rejects(bootstrap(prepared.meta, prepared.environment), /workspace has local changes/u);
    assert.equal(await readFile(sourceReadme, "utf8"), "preserve this local snapshot change\n");
  } finally {
    await rm(prepared.fixture, { recursive: true, force: true });
  }
});

test("bootstrap reports a conflicting Store root without replacing the registration", async () => {
  const fixture = await mkdtemp(resolve(tmpdir(), "course-bootstrap-store-"));
  try {
    const planning = await createPlanningFixture(fixture);
    const service = await createServiceFixture(fixture);
    const expectedMeta = await createMetaFixture(fixture, "expected-meta", planning, service.commit);
    const otherMeta = await createMetaFixture(fixture, "other-meta", planning, service.commit);
    const environment = fixtureEnvironment(fixture, planning.bare, service.bare);
    await registerStore(otherMeta, environment);
    await assert.rejects(bootstrap(expectedMeta, environment), /points to .*other-meta, expected .*expected-meta/u);
    const { stdout } = await run("openspec", ["store", "list", "--json"], { cwd: expectedMeta, env: environment });
    assert.equal((JSON.parse(stdout) as { stores: Array<{ root: string }> }).stores[0]?.root, await realpath(otherMeta));
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});
