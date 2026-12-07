import { realpath } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** True when Node was started with this module, also through a symlinked path. */
export async function isEntryPoint(moduleUrl: string): Promise<boolean> {
  const invoked = process.argv[1];
  if (!invoked) return false;
  const [invokedPath, modulePath] = await Promise.all([
    realpath(resolve(invoked)).catch(() => resolve(invoked)),
    realpath(fileURLToPath(moduleUrl)),
  ]);
  return invokedPath === modulePath;
}
