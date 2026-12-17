import { execFile } from "node:child_process";
import { access, mkdir, mkdtemp, realpath, rename, rm } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { promisify } from "node:util";

import { readLock, root, type ServiceLock } from "./config.js";
import {
  assertPreparedCourseContext,
  type PlanningProvenance,
  readPlanningProvenance,
} from "./course/course-context.js";
import { isEntryPoint } from "./entry.js";
import { assertPinnedWorkspace } from "./workspace.js";

// The Store this checkout must be registered under. The id is a fixed expectation, not read from the file it
// is compared with; tests/repository/meta.test.ts checks that .openspec-store/store.yaml declares the same id.
export const storeId = "sdd-credit-calculator-product-meta";

const run = promisify(execFile);

interface StoreList {
  stores?: { id?: string; root?: string }[];
}

type PinnedSource = Readonly<{ repository: string; commit: string; workspace: string }>;
export type PreparedWorkspace = Readonly<{ destination: string; temporary?: string }>;
type PublishedWorkspace = Required<PreparedWorkspace>;
type CommandContext = Readonly<{ cwd: string; environment: NodeJS.ProcessEnv }>;
type BootstrapContext = Readonly<{
  projectRoot: string;
  lock: ServiceLock;
  provenance: PlanningProvenance;
  environment: NodeJS.ProcessEnv;
}>;

const exists = async (path: string) =>
  access(path)
    .then(() => true)
    .catch(() => false);

async function command(name: string, args: string[], context: CommandContext): Promise<string> {
  const { stdout } = await run(name, args, { cwd: context.cwd, env: context.environment });
  return stdout.trim();
}

export async function assertCleanMetaCheckout(
  projectRoot: string,
  environment: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  const status = await command("git", ["status", "--porcelain=v1", "--untracked-files=all"], {
    cwd: projectRoot,
    environment,
  });
  if (status) {
    throw new Error(
      `meta checkout has local changes; preserve them and ask the organizer to provide a clean prepared directory:\n${status}`,
    );
  }
}

function parseStoreList(output: string): StoreList {
  try {
    return JSON.parse(output) as StoreList;
  } catch {
    throw new Error(
      "OpenSpec Store registry returned invalid JSON; ask the organizer to repair the prepared environment",
    );
  }
}

export async function assertExpectedStoreRegistration(
  projectRoot: string,
  environment: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  const output = await command("openspec", ["store", "list", "--json"], {
    cwd: projectRoot,
    environment,
  });
  const parsed = parseStoreList(output);
  const registered = parsed.stores?.find((store) => store.id === storeId);
  const registeredPath = registered?.root;
  if (!registeredPath) {
    throw new Error(
      `Store ${storeId} is not registered; ask the organizer to prepare it instead of registering it from the analyst workflow`,
    );
  }

  const [expectedRoot, registeredRoot] = await Promise.all([
    realpath(projectRoot),
    realpath(registeredPath).catch(() => resolve(registeredPath)),
  ]);
  if (registeredRoot !== expectedRoot) {
    throw new Error(
      `Store ${storeId} points to ${registeredRoot}, expected ${expectedRoot}; do not replace the other registration automatically`,
    );
  }
}

async function existingPinnedWorkspace(
  projectRoot: string,
  source: PinnedSource,
  environment: NodeJS.ProcessEnv,
): Promise<PreparedWorkspace | undefined> {
  const destination = resolve(projectRoot, source.workspace);
  if (await exists(resolve(destination, ".git"))) {
    await assertPinnedWorkspace(source, destination, environment);
    return { destination };
  }
  if (await exists(destination)) {
    throw new Error(
      `workspace path already exists and is not a Git checkout: ${source.workspace}; move it aside and retry`,
    );
  }
  return undefined;
}

async function fetchPinnedCommit(
  source: PinnedSource,
  temporary: string,
  context: CommandContext,
): Promise<void> {
  try {
    await command(
      "git",
      ["clone", "--filter=blob:none", "--no-checkout", source.repository, temporary],
      context,
    );
    await command(
      "git",
      ["-C", temporary, "fetch", "--depth", "1", "origin", source.commit],
      context,
    );
    await command("git", ["-C", temporary, "cat-file", "-e", `${source.commit}^{commit}`], context);
  } catch (error) {
    throw new Error(
      `pinned source commit is unavailable: ${source.commit}; ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
}

async function preparePinnedWorkspace(
  projectRoot: string,
  source: PinnedSource,
  environment: NodeJS.ProcessEnv,
): Promise<PreparedWorkspace> {
  const existing = await existingPinnedWorkspace(projectRoot, source, environment);
  if (existing) return existing;
  const destination = resolve(projectRoot, source.workspace);
  await mkdir(dirname(destination), { recursive: true });
  const temporary = await mkdtemp(
    resolve(dirname(destination), `.${basename(destination)}.setup-`),
  );
  try {
    await fetchPinnedCommit(source, temporary, { cwd: projectRoot, environment });
    await command("git", ["-C", temporary, "checkout", "--detach", source.commit], {
      cwd: projectRoot,
      environment,
    });
    await assertPinnedWorkspace(source, temporary, environment);
    return { destination, temporary };
  } catch (error) {
    await rm(temporary, { recursive: true, force: true });
    throw error;
  }
}

async function removeTemporary(workspace: PreparedWorkspace | undefined): Promise<void> {
  if (workspace?.temporary) await rm(workspace.temporary, { recursive: true, force: true });
}

async function rollbackPublished(published: readonly PublishedWorkspace[]): Promise<void> {
  await published.toReversed().reduce(async (previous, workspace) => {
    await previous;
    await rename(workspace.destination, workspace.temporary).catch(() => undefined);
  }, Promise.resolve());
}

export async function publishPreparedWorkspaces(
  workspaces: readonly PreparedWorkspace[],
): Promise<void> {
  await workspaces.reduce(async (previous: Promise<PublishedWorkspace[]>, workspace) => {
    const published = await previous;
    if (!workspace.temporary) return published;
    try {
      await rename(workspace.temporary, workspace.destination);
      return [...published, { destination: workspace.destination, temporary: workspace.temporary }];
    } catch (error) {
      // Two renames cannot be atomic: move what this call published back to its temporary
      // path, so the caller removes it with the rest and the disk matches the FAIL message.
      await rollbackPublished(published);
      throw error;
    }
  }, Promise.resolve<PublishedWorkspace[]>([]));
}

async function prepareAndPublish(
  context: BootstrapContext,
): Promise<readonly [PreparedWorkspace, PreparedWorkspace]> {
  const { projectRoot, lock, provenance, environment } = context;
  const planningWorkspace = await preparePinnedWorkspace(
    projectRoot,
    provenance.source,
    environment,
  );
  const serviceWorkspace = await preparePinnedWorkspace(projectRoot, lock, environment).catch(
    async (error: unknown) => {
      await removeTemporary(planningWorkspace);
      throw error;
    },
  );
  try {
    await assertPreparedCourseContext({
      projectRoot,
      lock,
      sourceWorkspace: planningWorkspace.temporary ?? planningWorkspace.destination,
      provenance,
      environment,
    });
    await publishPreparedWorkspaces([planningWorkspace, serviceWorkspace]);
    return [planningWorkspace, serviceWorkspace];
  } catch (error) {
    await Promise.all([removeTemporary(planningWorkspace), removeTemporary(serviceWorkspace)]);
    throw error;
  }
}

export async function bootstrap(
  projectRoot = root,
  environment: NodeJS.ProcessEnv = process.env,
): Promise<string> {
  await assertCleanMetaCheckout(projectRoot, environment);
  await assertExpectedStoreRegistration(projectRoot, environment);

  const lock = await readLock(projectRoot);
  const provenance = await readPlanningProvenance(projectRoot);
  const [planningWorkspace, serviceWorkspace] = await prepareAndPublish({
    projectRoot,
    lock,
    provenance,
    environment,
  });
  if (!planningWorkspace.temporary && !serviceWorkspace.temporary) {
    return `bootstrap: PASS — Store root ${storeId}; already at clean pinned planning ${provenance.source.commit} and service ${lock.commit} workspaces`;
  }
  return `bootstrap: PASS — Store root ${storeId}; loaded read-only planning ${provenance.source.commit} and source-only service ${lock.commit} workspaces; dependencies were not installed`;
}

async function main(): Promise<void> {
  try {
    console.log(await bootstrap());
  } catch (error) {
    console.error(`bootstrap: FAIL — ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}

if (await isEntryPoint(import.meta.url)) {
  await main();
}
