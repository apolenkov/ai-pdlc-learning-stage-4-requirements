import { execFile } from "node:child_process";
import { lstat, mkdir, mkdtemp, realpath, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";

import { readLock } from "../config.js";
import { isEntryPoint } from "../entry.js";
import { isGitSha } from "../hashes.js";
import { isCredentialFreeHttpsUrl } from "../repository-url.js";
import {
  assertPreparedCourseContext,
  type PlanningProvenance,
  readPlanningProvenance,
} from "./course-context.js";
import {
  activeChangeNames,
  gitBlob,
  keepsAllTasksPending,
  type PlanningTreeFile,
  planningTreeFiles,
  sha256,
} from "./planning-tree.js";

const run = promisify(execFile);
const mainSpecsRoot = "openspec/specs" as const;
const planningWorkspace = ".workspace/planning/stage-3" as const;
const OPTIONS_START_INDEX = 3;
// 10 MiB keeps the Git output of one course import command in memory.
const MAX_GIT_OUTPUT_BYTES = 10_485_760;

export type StageCourseImportOptions = Readonly<{
  source: string;
  commit: string;
  output: string;
}>;

export type StageCourseImportResult = Readonly<{
  repository: string;
  commit: string;
  output: string;
  activeChanges: readonly string[];
  files: number;
}>;

type SourceInspection = Readonly<{
  source: string;
  repository: string;
  activeChanges: string[];
  files: PlanningTreeFile[];
}>;

type ManifestFile = PlanningProvenance["files"][number];

const exists = async (path: string): Promise<boolean> =>
  lstat(path)
    .then(() => true)
    .catch(() => false);

async function gitText(repository: string, args: string[]): Promise<string> {
  const { stdout } = await run("git", ["-C", repository, ...args], {
    maxBuffer: MAX_GIT_OUTPUT_BYTES,
  });
  return stdout.trim();
}

function assertSeparatePaths(source: string, output: string): void {
  const outputFromSource = relative(source, output);
  const sourceFromOutput = relative(output, source);
  if (
    !outputFromSource ||
    !sourceFromOutput ||
    !isOutside(outputFromSource) ||
    !isOutside(sourceFromOutput)
  ) {
    throw new Error("stage output must be outside the planning source checkout");
  }
}

function isOutside(relativePath: string): boolean {
  return isAbsolute(relativePath) || relativePath === ".." || relativePath.startsWith(`..${sep}`);
}

async function resolveBeforeCreating(path: string): Promise<string> {
  if (await exists(path)) return resolve(await realpath(path));
  const parent = dirname(path);
  if (parent === path) throw new Error("stage output has no existing parent");
  const resolvedParent = await resolveBeforeCreating(parent);
  return resolve(resolvedParent, basename(path));
}

function assertSafeHttpsRepository(repository: string): void {
  if (!isCredentialFreeHttpsUrl(repository)) {
    throw new Error("planning source origin must be a credential-free HTTPS URL");
  }
}

async function resolveSourceRoot(sourceInput: string): Promise<string> {
  const source = await realpath(sourceInput).catch(() => {
    throw new Error(`planning source checkout does not exist: ${sourceInput}`);
  });
  const root = await realpath(await gitText(source, ["rev-parse", "--show-toplevel"]));
  if (root !== source) throw new Error(`planning source must name its Git root: ${root}`);
  return source;
}

async function assertCleanAtCommit(source: string, commit: string): Promise<void> {
  const status = await gitText(source, ["status", "--porcelain=v1", "--untracked-files=all"]);
  if (status) throw new Error(`planning source checkout has local changes:\n${status}`);
  const head = await gitText(source, ["rev-parse", "--verify", "HEAD^{commit}"]);
  if (head !== commit) {
    throw new Error(`planning source HEAD ${head} does not match requested commit ${commit}`);
  }
}

async function readSourceRepository(source: string): Promise<string> {
  // The stored URL, not `git remote get-url`: that one applies the user's url.<base>.insteadOf rewrites.
  const repository = await gitText(source, ["config", "--get", "remote.origin.url"]).catch(() => {
    throw new Error("planning source has no origin remote URL");
  });
  assertSafeHttpsRepository(repository);
  return repository;
}

function selectImportedFiles(
  treeFiles: readonly PlanningTreeFile[],
  activeChanges: readonly string[],
): PlanningTreeFile[] {
  const prefixes = [
    `${mainSpecsRoot}/`,
    ...activeChanges.map((name) => `openspec/changes/${name}/`),
  ];
  return treeFiles.filter(({ path }) => prefixes.some((prefix) => path.startsWith(prefix)));
}

async function assertChangeTasksPending(
  source: string,
  change: string,
  files: readonly PlanningTreeFile[],
): Promise<void> {
  const tasksPath = `openspec/changes/${change}/tasks.md`;
  const tasksFile = files.find(({ path }) => path === tasksPath);
  if (!tasksFile) throw new Error(`active Change ${change} is missing tasks.md`);
  const tasks = (await gitBlob(source, tasksFile.blob)).toString("utf8");
  if (!keepsAllTasksPending(tasks)) {
    throw new Error(`${tasksPath} must keep all implementation tasks pending`);
  }
}

async function assertChangesTasksPending(
  source: string,
  activeChanges: readonly string[],
  files: readonly PlanningTreeFile[],
): Promise<void> {
  await activeChanges.reduce(async (previous, change) => {
    await previous;
    await assertChangeTasksPending(source, change, files);
  }, Promise.resolve());
}

async function inspectSource(sourceInput: string, commit: string): Promise<SourceInspection> {
  if (!isGitSha(commit)) {
    throw new Error("planning commit must be a full 40-character lowercase Git SHA");
  }
  const source = await resolveSourceRoot(sourceInput);
  await assertCleanAtCommit(source, commit);
  const repository = await readSourceRepository(source);

  const treeFiles = await planningTreeFiles(source, commit);
  const activeChanges = activeChangeNames(treeFiles);
  if (activeChanges.length === 0) {
    throw new Error("planning source has no active Changes to import");
  }
  const invalidChange = activeChanges.find((name) => !/^[a-z0-9][a-z0-9-]*$/u.test(name));
  if (invalidChange) {
    throw new Error(`planning source has invalid active Change name: ${invalidChange}`);
  }

  const files = selectImportedFiles(treeFiles, activeChanges);
  await assertChangesTasksPending(source, activeChanges, files);
  return { source, repository, activeChanges, files };
}

async function writeImportedFile(
  temporary: string,
  source: string,
  file: PlanningTreeFile,
): Promise<ManifestFile> {
  const content = await gitBlob(source, file.blob);
  const destination = resolve(temporary, file.path);
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, content);
  return { path: file.path, blob: file.blob, sha256: sha256(content) };
}

async function writeImportedFiles(
  temporary: string,
  source: string,
  files: readonly PlanningTreeFile[],
): Promise<readonly ManifestFile[]> {
  return files.reduce(async (previous: Promise<ManifestFile[]>, file) => {
    const written = await previous;
    const manifestFile = await writeImportedFile(temporary, source, file);
    return [...written, manifestFile];
  }, Promise.resolve([]));
}

function buildManifest(
  inspected: SourceInspection,
  commit: string,
  files: PlanningProvenance["files"],
): PlanningProvenance {
  return {
    schemaVersion: 1,
    source: {
      repository: inspected.repository,
      commit,
      workspace: planningWorkspace,
    },
    imports: {
      mainSpecsRoot,
      activeChanges: inspected.activeChanges,
    },
    files,
  };
}

async function writeManifest(temporary: string, manifest: PlanningProvenance): Promise<void> {
  const manifestPath = resolve(temporary, "docs/course/planning-provenance.json");
  await mkdir(dirname(manifestPath), { recursive: true });
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
}

async function stageIntoOutput(
  inspected: SourceInspection,
  options: StageCourseImportOptions,
  output: string,
): Promise<void> {
  await mkdir(dirname(output), { recursive: true });
  const temporary = await mkdtemp(resolve(dirname(output), ".course-import-"));
  try {
    await mkdir(resolve(temporary, mainSpecsRoot), { recursive: true });
    const manifestFiles = await writeImportedFiles(temporary, inspected.source, inspected.files);
    await writeManifest(temporary, buildManifest(inspected, options.commit, manifestFiles));
    await rename(temporary, output);
  } catch (error) {
    await rm(temporary, { recursive: true, force: true });
    throw error;
  }
}

export async function stageCourseImport(
  options: StageCourseImportOptions,
): Promise<StageCourseImportResult> {
  const inspected = await inspectSource(options.source, options.commit);
  const requestedOutput = resolve(options.output);
  if (await exists(requestedOutput)) {
    throw new Error(
      `stage output already exists; preserve it and choose a new path: ${requestedOutput}`,
    );
  }
  const output = await resolveBeforeCreating(requestedOutput);
  assertSeparatePaths(inspected.source, output);
  if (await exists(output)) {
    throw new Error(`stage output already exists; preserve it and choose a new path: ${output}`);
  }
  await stageIntoOutput(inspected, options, output);
  return {
    repository: inspected.repository,
    commit: options.commit,
    output,
    activeChanges: inspected.activeChanges,
    files: inspected.files.length,
  };
}

export async function verifyCourseImport(source: string, target: string): Promise<void> {
  const targetRoot = await realpath(target).catch(() => {
    throw new Error(`target meta checkout does not exist: ${target}`);
  });
  const provenance = await readPlanningProvenance(targetRoot);
  const sourceRoot = await realpath(source).catch(() => {
    throw new Error(`planning source checkout does not exist: ${source}`);
  });
  await assertPreparedCourseContext({
    projectRoot: targetRoot,
    lock: await readLock(targetRoot),
    sourceWorkspace: sourceRoot,
    provenance,
  });
}

function parseOptions(
  args: readonly string[],
  parsed: Readonly<Record<string, string>> = {},
): Record<string, string> {
  const [flag, value, ...rest] = args;
  if (args.length === 0) return { ...parsed };
  if (!flag?.startsWith("--") || !value || value.startsWith("--")) {
    throw new Error(`invalid arguments near ${flag ?? "end of command"}`);
  }
  const name = flag.slice(2);
  if (parsed[name]) throw new Error(`duplicate option: ${flag}`);
  return parseOptions(rest, { ...parsed, [name]: value });
}

/** The options when exactly the expected ones were given, typed so each is a string rather than string | undefined. */
function exactOptions<const Name extends string>(
  options: Readonly<Record<string, string>>,
  expected: readonly Name[],
): Record<Name, string> | undefined {
  const actual = Object.keys(options).toSorted();
  const wanted = [...expected].toSorted();
  const exact =
    actual.length === expected.length && wanted.every((name, index) => actual[index] === name);
  return exact ? (options as Record<Name, string>) : undefined;
}

async function main(): Promise<void> {
  const mode = process.argv[2];
  const options = parseOptions(process.argv.slice(OPTIONS_START_INDEX));
  const stage =
    mode === "stage" ? exactOptions(options, ["commit", "output", "source"]) : undefined;
  if (stage) {
    const result = await stageCourseImport({
      source: stage.source,
      commit: stage.commit,
      output: stage.output,
    });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return;
  }
  const verify = mode === "verify" ? exactOptions(options, ["source", "target"]) : undefined;
  if (verify) {
    await verifyCourseImport(verify.source, verify.target);
    process.stdout.write("course import: PASS\n");
    return;
  }
  throw new Error(
    [
      "usage:",
      "  prepare-course-import.ts stage --source <checkout> --commit <full-sha> --output <new-directory>",
      "  prepare-course-import.ts verify --source <checkout> --target <meta-checkout>",
    ].join("\n"),
  );
}

if (await isEntryPoint(import.meta.url)) {
  try {
    await main();
  } catch (error) {
    process.stderr.write(
      `course import: FAIL — ${error instanceof Error ? error.message : String(error)}\n`,
      () => {
        process.exit(1);
      },
    );
  }
}
