import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { capturedSha, readPlanningProvenance } from "../scripts/course-context.js";

const manifestPath = "docs/course/planning-provenance.json";

type Manifest = {
  schemaVersion: unknown;
  source: Record<string, unknown>;
  imports: Record<string, unknown>;
  files: unknown[];
};

const valid = (): Manifest => ({
  schemaVersion: 1,
  source: {
    repository: "https://example.invalid/planning.git",
    commit: "a".repeat(40),
    workspace: ".workspace/planning/stage-3",
  },
  imports: { mainSpecsRoot: "openspec/specs", activeChanges: ["add-first", "add-second"] },
  files: [
    { path: "openspec/changes/add-first/proposal.md", blob: "b".repeat(40), sha256: "c".repeat(64) },
    { path: "openspec/specs/credit-calculator/spec.md", blob: "d".repeat(40), sha256: "e".repeat(64) },
  ],
});

async function read(content: string | undefined): Promise<ReturnType<typeof readPlanningProvenance>> {
  const project = await mkdtemp(resolve(tmpdir(), "provenance-"));
  try {
    if (content !== undefined) {
      await mkdir(dirname(resolve(project, manifestPath)), { recursive: true });
      await writeFile(resolve(project, manifestPath), content);
    }
    return await readPlanningProvenance(project);
  } finally {
    await rm(project, { recursive: true, force: true });
  }
}

const mutated = (change: (manifest: Manifest) => void): string => {
  const manifest = valid();
  change(manifest);
  return JSON.stringify(manifest);
};

test("a complete manifest is read back unchanged", async () => {
  const provenance = await read(JSON.stringify(valid()));
  assert.deepEqual(provenance, valid());
});

const rejected: ReadonlyArray<readonly [string, string | undefined, RegExp]> = [
  ["a missing file", undefined, /missing docs\/course\/planning-provenance\.json/u],
  ["text that is not JSON", "{not json", /invalid JSON/u],
  ["an unknown schema version", mutated((m) => { m.schemaVersion = 2; }), /unsupported planning provenance contract/u],
  ["a files list that is not an array", mutated((m) => { (m as { files: unknown }).files = {}; }), /unsupported planning provenance contract/u],
  ["a repository URL with credentials", mutated((m) => { m.source.repository = "https://user:secret@example.invalid/planning.git"; }), /credential-free HTTPS URL/u],
  ["an SSH repository URL", mutated((m) => { m.source.repository = "git@example.invalid:planning.git"; }), /credential-free HTTPS URL/u],
  ["a short commit", mutated((m) => { m.source.commit = "abc1234"; }), /full lowercase Git SHA/u],
  ["an upper-case commit", mutated((m) => { m.source.commit = "A".repeat(40); }), /full lowercase Git SHA/u],
  ["another workspace", mutated((m) => { m.source.workspace = ".workspace/planning/elsewhere"; }), /workspace must be \.workspace\/planning\/stage-3/u],
  ["another main specs root", mutated((m) => { m.imports.mainSpecsRoot = "openspec/other"; }), /invalid planning import roots/u],
  ["the archive as an active Change", mutated((m) => { m.imports.activeChanges = ["archive"]; }), /invalid planning import roots/u],
  ["an upper-case Change name", mutated((m) => { m.imports.activeChanges = ["Add-First"]; }), /invalid planning import roots/u],
  ["unsorted Changes", mutated((m) => { m.imports.activeChanges = ["add-second", "add-first"]; }), /imports\.activeChanges must be sorted and unique/u],
  ["a repeated Change", mutated((m) => { m.imports.activeChanges = ["add-first", "add-first"]; }), /imports\.activeChanges must be sorted and unique/u],
  ["no active Change", mutated((m) => { m.imports.activeChanges = []; }), /at least one active Change is required/u],
  ["a file entry that is not an object", mutated((m) => { m.files = ["openspec/specs/a.md"]; }), /invalid files\[0\]/u],
  ["a file entry without a hash", mutated((m) => { m.files = [{ path: "openspec/specs/a.md", blob: "b".repeat(40) }]; }), /invalid files\[0\]/u],
  ["a path that climbs out of the tree", mutated((m) => { m.files = [{ path: "openspec/../secrets", blob: "b".repeat(40), sha256: "c".repeat(64) }]; }), /unsafe files\[0\]\.path/u],
  ["an absolute path", mutated((m) => { m.files = [{ path: "/etc/passwd", blob: "b".repeat(40), sha256: "c".repeat(64) }]; }), /unsafe files\[0\]\.path/u],
  ["a path with a backslash", mutated((m) => { m.files = [{ path: "openspec\\specs", blob: "b".repeat(40), sha256: "c".repeat(64) }]; }), /unsafe files\[0\]\.path/u],
  ["a short blob ID", mutated((m) => { m.files = [{ path: "openspec/specs/a.md", blob: "b".repeat(39), sha256: "c".repeat(64) }]; }), /invalid hashes for openspec\/specs\/a\.md/u],
  ["a short SHA-256", mutated((m) => { m.files = [{ path: "openspec/specs/a.md", blob: "b".repeat(40), sha256: "c".repeat(63) }]; }), /invalid hashes for openspec\/specs\/a\.md/u],
  ["unsorted file paths", mutated((m) => { m.files = [...m.files].reverse(); }), /files paths must be sorted and unique/u],
  ["a repeated file path", mutated((m) => { m.files = [m.files[0], m.files[0]]; }), /files paths must be sorted and unique/u],
];

for (const [name, content, message] of rejected) {
  test(`readPlanningProvenance rejects ${name}`, async () => {
    await assert.rejects(read(content), message);
  });
}

test("capturedSha matches its label as literal text", () => {
  const sha = "f".repeat(40);
  const label = "Service context SHA in `services.lock.yaml`";
  assert.equal(capturedSha(`- ${label}: \`${sha}\`\n`, label), sha);
  assert.equal(capturedSha(`- ${label}: ${sha}\n`, label), sha);
  // An unescaped "." would accept any character in its place.
  assert.throws(() => capturedSha(`- Service context SHA in \`services-lock-yaml\`: ${sha}\n`, label), /missing full SHA/u);
  assert.throws(() => capturedSha(`- ${label}: ${sha.slice(1)}\n`, label), /missing full SHA/u);
});
