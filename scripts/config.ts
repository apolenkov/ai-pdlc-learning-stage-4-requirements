import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { parse } from "yaml";

import { isGitSha } from "./hashes.js";
import { isCredentialFreeHttpsUrl } from "./repository-url.js";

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

function parseLockDocument(text: string): unknown {
  try {
    // The failsafe schema keeps every scalar a string, so a SHA is never read as a number.
    return parse(text, { schema: "failsafe" });
  } catch (error) {
    throw new Error(
      `services.lock.yaml: invalid YAML: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
}

function readServiceFields(document: unknown): Record<string, unknown> {
  if (!isRecord(document) || document.version !== "1" || !isRecord(document.services)) {
    throw new Error("services.lock.yaml: expected version 1 with a services map");
  }
  const service = document.services["credit-calculator"];
  return isRecord(service) ? service : {};
}

function validateServiceLock(fields: Record<string, unknown>): ServiceLock {
  const { repository, commit, workspace } = fields;
  if (
    typeof repository !== "string" ||
    typeof commit !== "string" ||
    !isGitSha(commit) ||
    typeof workspace !== "string"
  ) {
    throw new Error(
      "services.lock.yaml: expected repository, full 40-character commit and workspace",
    );
  }
  if (!isCredentialFreeHttpsUrl(repository)) {
    throw new Error("services.lock.yaml: service repository must be a credential-free HTTPS URL");
  }
  if (workspace !== expectedWorkspace) {
    throw new Error("services.lock.yaml: unexpected service workspace");
  }
  return { repository, commit, workspace };
}

export async function readLock(projectRoot = root): Promise<ServiceLock> {
  const text = await readFile(resolve(projectRoot, "services.lock.yaml"), "utf8");
  return validateServiceLock(readServiceFields(parseLockDocument(text)));
}
