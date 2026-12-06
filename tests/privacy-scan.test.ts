import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { root } from "../scripts/config.js";
import { scanRepository } from "../scripts/privacy-scan.js";

const run = promisify(execFile);

// Secret-shaped samples are assembled at runtime, so this file itself passes the scan.
const pemHeader = (kind: string) => ["-----BEGIN", kind, "PRIVATE", "KEY-----"].filter(Boolean).join(" ");
const token = (prefix: string) => prefix + "x".repeat(24);

async function scanFixture(files: Record<string, string | Buffer>): Promise<string[]> {
  const fixture = await mkdtemp(resolve(tmpdir(), "privacy-scan-"));
  try {
    for (const [path, content] of Object.entries(files)) {
      await mkdir(dirname(resolve(fixture, path)), { recursive: true });
      await writeFile(resolve(fixture, path), content);
    }
    return await scanRepository(fixture);
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
}

test("privacy scan finds every PEM private key header, not only PKCS#8", async () => {
  const findings = await scanFixture({
    "pkcs8.md": `${pemHeader("")}\n`,
    "rsa.txt": `${pemHeader("RSA")}\n`,
    "deploy/ssh.sh": `echo '${pemHeader("OPENSSH")}'\n`,
  });
  assert.deepEqual(findings, ["deploy/ssh.sh: private key", "pkcs8.md: private key", "rsa.txt: private key"]);
});

test("privacy scan finds tokens in any text file, including files without an extension", async () => {
  const findings = await scanFixture({
    ".githooks/pre-push": `curl -H "PRIVATE-TOKEN: ${token("gl" + "pat-")}"\n`,
    "config.toml": `token = "${token("github" + "_pat_")}"\n`,
  });
  assert.deepEqual(findings, [".githooks/pre-push: GitLab token", "config.toml: GitHub fine-grained token"]);
});

test("privacy scan ignores prose, binary files and dependency or snapshot folders", async () => {
  const findings = await scanFixture({
    "README.md": "Begin with a private key policy; never commit the key itself.\n",
    "docs/media/demo.gif": Buffer.concat([Buffer.from([0x47, 0x49, 0x46, 0x00]), Buffer.from(token("gh" + "p_"))]),
    "node_modules/pkg/index.js": token("gh" + "p_"),
    ".workspace/services/app/.env": "SECRET=1\n",
  });
  assert.deepEqual(findings, []);
});

test("privacy scan forbids key and environment files by name", async () => {
  const findings = await scanFixture({
    ".env.local": "PORT=3000\n",
    "deploy/id_ed25519": "placeholder\n",
    "certs/server.pem": "placeholder\n",
  });
  assert.deepEqual(findings, ["forbidden file: .env.local", "forbidden file: certs/server.pem", "forbidden file: deploy/id_ed25519"]);
});

test("privacy scan still runs when started through a symlinked path", async () => {
  const links = await mkdtemp(resolve(tmpdir(), "privacy-link-"));
  const scripts = resolve(links, "scripts");
  try {
    await symlink(resolve(root, "scripts"), scripts, "dir");
    const { stdout } = await run(process.execPath, ["--import", "tsx", resolve(scripts, "privacy-scan.ts")], { cwd: root });
    assert.match(stdout, /privacy:scan: PASS/u);
  } finally {
    await unlink(scripts).catch(() => undefined);
    await rm(links, { recursive: true, force: true });
  }
});
