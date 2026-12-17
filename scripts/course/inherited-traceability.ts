import type { PlanningProvenance } from "./planning-provenance.js";
import { requireFile } from "./planning-provenance.js";

const TRACEABILITY_COLUMN_COUNT = 7;

type TraceabilityRow = Readonly<{
  requirement: string;
  source: string;
  owner: string;
  state: string;
  task: string;
}>;

function plainCell(value: string): string {
  return value.trim().replace(/^`|`$/gu, "");
}

function traceabilityRows(content: string): TraceabilityRow[] {
  return content.split("\n").flatMap((rawLine) => {
    const line = rawLine.replace(/\r$/u, "");
    if (!line.startsWith("|") || !line.endsWith("|")) return [];
    const cells = line.slice(1, -1).split("|").map(plainCell);
    const [requirement = "", source = "", owner = "", state = "", task = ""] = cells;
    if (
      cells.length < TRACEABILITY_COLUMN_COUNT ||
      requirement === "Требование / сценарий" ||
      /^-+$/u.test(requirement)
    ) {
      return [];
    }
    return [{ requirement, source, owner, state, task }];
  });
}

function requirementNames(spec: string, path: string): string[] {
  const names = [...spec.matchAll(/^### Requirement:\s+(.+?)\s*$/gmu)].map((match) =>
    (match[1] ?? "").trim(),
  );
  if (new Set(names).size !== names.length) {
    throw new Error(`${path}: duplicate Requirement heading`);
  }
  return names;
}

type RowCheck = Readonly<{
  rows: readonly TraceabilityRow[];
  requirement: string;
  specPath: string;
  owner: string;
  activeChange: string | undefined;
  provenance: PlanningProvenance;
}>;

function findRequirementRow(check: RowCheck): TraceabilityRow {
  const row = check.rows.find(
    (candidate) =>
      candidate.requirement === check.requirement && candidate.owner === check.specPath,
  );
  if (!row) {
    throw new Error(
      `docs/course/requirements-traceability.md: missing inherited requirement row for ${check.owner}: ${check.requirement}`,
    );
  }
  return row;
}

function assertRowSource(row: TraceabilityRow, check: RowCheck): void {
  if (
    !row.source.includes(check.provenance.source.repository) ||
    !row.source.includes(check.provenance.source.commit) ||
    !row.source.includes(check.specPath)
  ) {
    throw new Error(
      `docs/course/requirements-traceability.md: inherited row has wrong source for ${check.owner}: ${check.requirement}`,
    );
  }
}

function assertRowPending(row: TraceabilityRow, check: RowCheck): void {
  if (!check.activeChange) return;
  if (row.state !== "pending implementation") {
    throw new Error(
      `docs/course/requirements-traceability.md: inherited row status changed for ${check.activeChange}: ${check.requirement}`,
    );
  }
  if (!row.task.includes(`${check.activeChange}/tasks.md`)) {
    throw new Error(
      `docs/course/requirements-traceability.md: inherited row has no pending task mapping for ${check.activeChange}: ${check.requirement}`,
    );
  }
}

function assertRequirementRow(check: RowCheck): void {
  const row = findRequirementRow(check);
  assertRowSource(row, check);
  assertRowPending(row, check);
}

function isInheritedSpecPath(path: string, provenance: PlanningProvenance): boolean {
  if (!path.endsWith("/spec.md")) return false;
  return (
    path.startsWith(`${provenance.imports.mainSpecsRoot}/`) ||
    provenance.imports.activeChanges.some((change) =>
      path.startsWith(`openspec/changes/${change}/specs/`),
    )
  );
}

type SpecTraceabilityContext = Readonly<{
  projectRoot: string;
  specPath: string;
  rows: readonly TraceabilityRow[];
  provenance: PlanningProvenance;
}>;

async function assertSpecTraceability(context: SpecTraceabilityContext): Promise<void> {
  const { projectRoot, specPath, rows, provenance } = context;
  const activeChange = provenance.imports.activeChanges.find((change) =>
    specPath.startsWith(`openspec/changes/${change}/specs/`),
  );
  const owner = activeChange ?? "main specs";
  const spec = await requireFile(projectRoot, specPath);
  requirementNames(spec, specPath).forEach((requirement) => {
    assertRequirementRow({ rows, requirement, specPath, owner, activeChange, provenance });
  });
}

export async function assertInheritedTraceability(
  projectRoot: string,
  traceability: string,
  provenance: PlanningProvenance,
): Promise<void> {
  const rows = traceabilityRows(traceability);
  const specPaths = provenance.files
    .map(({ path }) => path)
    .filter((path) => isInheritedSpecPath(path, provenance));
  await specPaths.reduce(async (previous, specPath) => {
    await previous;
    await assertSpecTraceability({ projectRoot, specPath, rows, provenance });
  }, Promise.resolve());
}
