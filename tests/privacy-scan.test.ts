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

test("privacy scan refuses symbolic links, which it cannot follow", async () => {
  const fixture = await mkdtemp(resolve(tmpdir(), "privacy-scan-link-"));
  try {
    await writeFile(resolve(fixture, "notes.md"), "plain text\n");
    await symlink(resolve(fixture, "notes.md"), resolve(fixture, "alias.md"));
    await symlink(tmpdir(), resolve(fixture, "elsewhere"), "dir");
    assert.deepEqual(await scanRepository(fixture), ["symbolic link: alias.md", "symbolic link: elsewhere"]);
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});

test("privacy scan lets a link through only when Git ignores it", async () => {
  // A worktree often links node_modules to a shared copy. "node_modules/" names directories only,
  // so Git would commit that link; "node_modules" without the slash hides it.
  // A global ignore file on the developer's machine would change the answer, so switch it off.
  const names = ["GIT_CONFIG_GLOBAL", "GIT_CONFIG_NOSYSTEM", "XDG_CONFIG_HOME"] as const;
  const previous = names.map((name) => process.env[name]);
  const quiet = await mkdtemp(resolve(tmpdir(), "privacy-scan-xdg-"));
  Object.assign(process.env, { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", XDG_CONFIG_HOME: quiet });
  try {
    for (const [pattern, expected] of [["node_modules", []], ["node_modules/", ["symbolic link: node_modules"]]] as const) {
      const fixture = await mkdtemp(resolve(tmpdir(), "privacy-scan-ignored-"));
      try {
        await run("git", ["init", "--quiet", fixture]);
        await writeFile(resolve(fixture, ".gitignore"), `${pattern}\n`);
        await symlink(tmpdir(), resolve(fixture, "node_modules"), "dir");
        assert.deepEqual(await scanRepository(fixture), expected, pattern);
      } finally {
        await rm(fixture, { recursive: true, force: true });
      }
    }
  } finally {
    names.forEach((name, index) => {
      const value = previous[index];
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    });
    await rm(quiet, { recursive: true, force: true });
  }
});

test("privacy scan reads UTF-16 text with a byte order mark and still skips real binary data", async () => {
  const secret = `key = ${token("gh" + "p_")}\n`;
  const little = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(secret, "utf16le")]);
  const big = Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(secret, "utf16le").swap16()]);
  const findings = await scanFixture({
    "notes/little.txt": little,
    "notes/big.txt": big,
    "notes/cut.txt": Buffer.concat([big, Buffer.from([0x00])]),
    "notes/quiet.txt": Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("plain prose\n", "utf16le")]),
    "media/clip.bin": Buffer.concat([Buffer.from([0x00, 0x01, 0x02]), Buffer.from(secret)]),
  });
  assert.deepEqual(findings, ["notes/big.txt: GitHub token", "notes/cut.txt: GitHub token", "notes/little.txt: GitHub token"]);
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
