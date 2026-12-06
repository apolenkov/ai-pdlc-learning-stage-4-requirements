import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parse } from "yaml";
import { isCredentialFreeHttpsUrl } from "./repository-url.js";
import { isGitSha } from "./hashes.js";

export const root = resolve(import.meta.dirname, "..");
export const lockPath = resolve(root, "services.lock.yaml");
const expectedWorkspace = ".workspace/services/credit-calculator";

export interface ServiceLock {
  repository: string;
  commit: string;
  workspace: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export async function readLock(projectRoot = root): Promise<ServiceLock> {
  const text = await readFile(resolve(projectRoot, "services.lock.yaml"), "utf8");
  let document: unknown;
  try {
    // The failsafe schema keeps every scalar a string, so a SHA is never read as a number.
    document = parse(text, { schema: "failsafe" });
  } catch (error) {
    throw new Error(`services.lock.yaml: invalid YAML: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!isRecord(document) || document.version !== "1" || !isRecord(document.services)) {
    throw new Error("services.lock.yaml: expected version 1 with a services map");
  }
  const service = document.services["credit-calculator"];
  const fields: Record<string, unknown> = isRecord(service) ? service : {};
  const { repository, commit, workspace } = fields;
  if (typeof repository !== "string" || typeof commit !== "string" || !isGitSha(commit)
    || typeof workspace !== "string") {
    throw new Error("services.lock.yaml: expected repository, full 40-character commit and workspace");
  }
  if (!isCredentialFreeHttpsUrl(repository)) {
    throw new Error("services.lock.yaml: service repository must be a credential-free HTTPS URL");
  }
  if (workspace !== expectedWorkspace) {
    throw new Error("services.lock.yaml: unexpected service workspace");
  }
  return { repository, commit, workspace };
}

/** The id this checkout declares for its OpenSpec Store in .openspec-store/store.yaml. */
export async function readStoreId(projectRoot = root): Promise<string> {
  const text = await readFile(resolve(projectRoot, ".openspec-store/store.yaml"), "utf8");
  let document: unknown;
  try {
    document = parse(text, { schema: "failsafe" });
  } catch (error) {
    throw new Error(`.openspec-store/store.yaml: invalid YAML: ${error instanceof Error ? error.message : String(error)}`);
  }
  const id = isRecord(document) ? document.id : undefined;
  if (typeof id !== "string" || id === "") throw new Error(".openspec-store/store.yaml: expected a non-empty id");
  return id;
}
