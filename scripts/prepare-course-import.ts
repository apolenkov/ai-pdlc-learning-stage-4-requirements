import { execFile } from "node:child_process";
import { lstat, mkdir, mkdtemp, realpath, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { readLock } from "./config.js";
import { isEntryPoint } from "./entry.js";
import { activeChangeNames, gitBlob, keepsAllTasksPending, planningTreeFiles, sha256, type PlanningTreeFile } from "./planning-tree.js";
import { isCredentialFreeHttpsUrl } from "./repository-url.js";
import { isGitSha } from "./hashes.js";
import {
  assertPreparedCourseContext,
  readPlanningProvenance,
  type PlanningProvenance,
} from "./course-context.js";

const run = promisify(execFile);
const mainSpecsRoot = "openspec/specs" as const;
const planningWorkspace = ".workspace/planning/stage-3" as const;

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

const exists = async (path: string): Promise<boolean> => lstat(path).then(() => true).catch(() => false);

async function gitText(repository: string, args: string[]): Promise<string> {
  const { stdout } = await run("git", ["-C", repository, ...args], { maxBuffer: 10 * 1024 * 1024 });
  return stdout.trim();
}

function assertSeparatePaths(source: string, output: string): void {
  const outputFromSource = relative(source, output);
  const sourceFromOutput = relative(output, source);
  if (!outputFromSource || !sourceFromOutput
    || (!isOutside(outputFromSource))
    || (!isOutside(sourceFromOutput))) {
    throw new Error("stage output must be outside the planning source checkout");
  }
}

function isOutside(relativePath: string): boolean {
  return isAbsolute(relativePath) || relativePath === ".." || relativePath.startsWith(`..${sep}`);
}

async function resolveBeforeCreating(path: string): Promise<string> {
  const missing: string[] = [];
  let ancestor = path;
  while (!await exists(ancestor)) {
    const parent = dirname(ancestor);
    if (parent === ancestor) throw new Error("stage output has no existing parent");
    missing.unshift(basename(ancestor));
    ancestor = parent;
  }
  return resolve(await realpath(ancestor), ...missing);
}

function assertSafeHttpsRepository(repository: string): void {
  if (!isCredentialFreeHttpsUrl(repository)) {
    throw new Error("planning source origin must be a credential-free HTTPS URL");
  }
}

async function inspectSource(sourceInput: string, commit: string): Promise<{
  source: string;
  repository: string;
  activeChanges: string[];
  files: PlanningTreeFile[];
}> {
  if (!isGitSha(commit)) {
    throw new Error("planning commit must be a full 40-character lowercase Git SHA");
  }
  const source = await realpath(sourceInput).catch(() => {
    throw new Error(`planning source checkout does not exist: ${sourceInput}`);
  });
  const root = await realpath(await gitText(source, ["rev-parse", "--show-toplevel"]));
  if (root !== source) throw new Error(`planning source must name its Git root: ${root}`);
  const status = await gitText(source, ["status", "--porcelain=v1", "--untracked-files=all"]);
  if (status) throw new Error(`planning source checkout has local changes:\n${status}`);
  const head = await gitText(source, ["rev-parse", "--verify", "HEAD^{commit}"]);
  if (head !== commit) throw new Error(`planning source HEAD ${head} does not match requested commit ${commit}`);
  // The stored URL, not `git remote get-url`: that one applies the user's url.<base>.insteadOf rewrites.
  const repository = await gitText(source, ["config", "--get", "remote.origin.url"]).catch(() => {
    throw new Error("planning source has no origin remote URL");
  });
  assertSafeHttpsRepository(repository);

  const treeFiles = await planningTreeFiles(source, commit);
  const activeChanges = activeChangeNames(treeFiles);
  if (activeChanges.length === 0) throw new Error("planning source has no active Changes to import");
  const invalidChange = activeChanges.find((name) => !/^[a-z0-9][a-z0-9-]*$/u.test(name));
  if (invalidChange) throw new Error(`planning source has invalid active Change name: ${invalidChange}`);

  const prefixes = [
    `${mainSpecsRoot}/`,
    ...activeChanges.map((name) => `openspec/changes/${name}/`),
  ];
  const files = treeFiles.filter(({ path }) => prefixes.some((prefix) => path.startsWith(prefix)));
  for (const change of activeChanges) {
    const tasksPath = `openspec/changes/${change}/tasks.md`;
    const tasksFile = files.find(({ path }) => path === tasksPath);
    if (!tasksFile) throw new Error(`active Change ${change} is missing tasks.md`);
    const tasks = (await gitBlob(source, tasksFile.blob)).toString("utf8");
    if (!keepsAllTasksPending(tasks)) {
      throw new Error(`${tasksPath} must keep all implementation tasks pending`);
    }
  }
  return { source, repository, activeChanges, files };
}

export async function stageCourseImport(options: StageCourseImportOptions): Promise<StageCourseImportResult> {
  const inspected = await inspectSource(options.source, options.commit);
  const requestedOutput = resolve(options.output);
  if (await exists(requestedOutput)) {
    throw new Error(`stage output already exists; preserve it and choose a new path: ${requestedOutput}`);
  }
  const output = await resolveBeforeCreating(requestedOutput);
  assertSeparatePaths(inspected.source, output);
  if (await exists(output)) throw new Error(`stage output already exists; preserve it and choose a new path: ${output}`);
  await mkdir(dirname(output), { recursive: true });
  const temporary = await mkdtemp(resolve(dirname(output), ".course-import-"));
  try {
    await mkdir(resolve(temporary, mainSpecsRoot), { recursive: true });
    const manifestFiles: PlanningProvenance["files"][number][] = [];
    for (const file of inspected.files) {
      const content = await gitBlob(inspected.source, file.blob);
      const destination = resolve(temporary, file.path);
      await mkdir(resolve(destination, ".."), { recursive: true });
      await writeFile(destination, content);
      manifestFiles.push({ path: file.path, blob: file.blob, sha256: sha256(content) });
    }
    const manifest: PlanningProvenance = {
      schemaVersion: 1,
      source: {
        repository: inspected.repository,
        commit: options.commit,
        workspace: planningWorkspace,
      },
      imports: {
        mainSpecsRoot,
        activeChanges: inspected.activeChanges,
      },
      files: manifestFiles,
    };
    const manifestPath = resolve(temporary, "docs/course/planning-provenance.json");
    await mkdir(resolve(manifestPath, ".."), { recursive: true });
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
    await rename(temporary, output);
  } catch (error) {
    await rm(temporary, { recursive: true, force: true });
    throw error;
  }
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
  await assertPreparedCourseContext(targetRoot, await readLock(targetRoot), sourceRoot, provenance);
}

function parseOptions(args: string[]): Record<string, string> {
  const parsed: Record<string, string> = {};
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index];
    const value = args[index + 1];
    if (!flag?.startsWith("--") || !value || value.startsWith("--")) {
      throw new Error(`invalid arguments near ${flag ?? "end of command"}`);
    }
    const name = flag.slice(2);
    if (parsed[name]) throw new Error(`duplicate option: ${flag}`);
    parsed[name] = value;
  }
  return parsed;
}

/** The options when exactly the expected ones were given, typed so each is a string rather than string | undefined. */
function exactOptions<const Name extends string>(options: Record<string, string>, expected: readonly Name[]): Record<Name, string> | undefined {
  const actual = Object.keys(options).sort();
  const wanted = [...expected].sort();
  const exact = actual.length === expected.length && wanted.every((name, index) => actual[index] === name);
  return exact ? (options as Record<Name, string>) : undefined;
}

async function main(): Promise<void> {
  const mode = process.argv[2];
  const options = parseOptions(process.argv.slice(3));
  const stage = mode === "stage" ? exactOptions(options, ["commit", "output", "source"]) : undefined;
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
  throw new Error([
    "usage:",
    "  prepare-course-import.ts stage --source <checkout> --commit <full-sha> --output <new-directory>",
    "  prepare-course-import.ts verify --source <checkout> --target <meta-checkout>",
  ].join("\n"));
}

if (await isEntryPoint(import.meta.url)) {
  try {
    await main();
  } catch (error) {
    process.stderr.write(`course import: FAIL — ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
