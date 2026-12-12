const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { mkdtemp, mkdir, writeFile, readFile, rm, access } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const vm = require("node:vm");
const ts = require("typescript");
const { test } = require("node:test");
const exportsObject = {};
vm.runInNewContext(ts.transpileModule(readFileSync(path.join(__dirname, "../server/clone-project.ts"), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, { exports: exportsObject, require, process });

async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), "paseo-clone-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = path.join(root, "source"), origin = path.join(root, "origin.git");
  await mkdir(source);
  const git = (...args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "--bare", origin);
  git("init", source);
  await writeFile(path.join(source, "committed.txt"), "original");
  git("-C", source, "add", ".");
  git("-C", source, "-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-m", "initial");
  git("-C", source, "remote", "add", "origin", origin);
  git("-C", source, "push", "origin", "HEAD");
  await writeFile(path.join(source, "committed.txt"), "local change");
  const calls = [];
  const daemon = {
    getLastServerInfoMessage: () => ({ serverId: "host" }),
    listProjects: async () => ({ projects: [{ projectId: "source", projectRootPath: source }] }),
    addProject: async directory => { calls.push(["add", directory]); return { project: { projectId: "new-project" }, error: null }; },
    renameProject: async (id, name) => { calls.push(["rename", id, name]); },
  };
  const context = { paseo: { workspaces: { create: async input => { calls.push(["workspace", input]); return { id: "new-workspace" }; } } } };
  const clone = exportsObject.createProjectCloner({ run: operation => operation(daemon, send => send()) });
  const input = { hostId: "host", projectId: "source", operationId: "operation", start: { targetDirectory: path.join(root, "copy"), customName: "Copy" } };
  const finish = async () => {
    for (let i = 0; i < 500; i++) {
      const result = await clone({ ...input, start: undefined }, context);
      if (result.status !== "running") return result;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.fail("clone timed out");
  };
  return { root, source, git, calls, daemon, context, clone, input, finish };
}

test("clone creates a separate checkout from origin and binds one workspace to the new project; repeated starts are idempotent", async t => {
  const f = await fixture(t);
  await Promise.all([f.clone(f.input, f.context), f.clone(f.input, f.context)]);
  const result = await f.finish();
  assert.equal(result.status, "done", result.error);
  assert.equal(await readFile(path.join(result.rootPath, "committed.txt"), "utf8"), "original");
  assert.equal(f.git("-C", result.rootPath, "rev-parse", "--show-toplevel"), result.rootPath);
  assert.equal(f.calls.filter(c => c[0] === "add").length, 1);
  assert.equal(f.calls.filter(c => c[0] === "workspace").length, 1);
  assert.equal(f.calls.find(c => c[0] === "workspace")[1].source.projectId, "new-project");
  await f.clone(f.input, f.context);
  assert.equal(f.calls.filter(c => c[0] === "add").length, 1);
});

test("wrong host, unknown project and relative paths are refused", async t => {
  const f = await fixture(t);
  await assert.rejects(f.clone({ ...f.input, hostId: "other" }, f.context), /does not belong/);
  await assert.rejects(f.clone({ ...f.input, projectId: "missing" }, f.context), /unavailable/);
  await assert.rejects(f.clone({ ...f.input, start: { ...f.input.start, targetDirectory: "relative" } }, f.context), /absolute/);
  assert.equal(f.calls.length, 0);
});

test("existing destinations are preserved and failed clones remove only their own new directory", async t => {
  const f = await fixture(t);
  await mkdir(f.input.start.targetDirectory);
  await writeFile(path.join(f.input.start.targetDirectory, "keep"), "keep");
  await f.clone(f.input, f.context);
  assert.equal((await f.finish()).status, "error");
  assert.equal(await readFile(path.join(f.input.start.targetDirectory, "keep"), "utf8"), "keep");
  f.input.operationId = "second";
  f.input.start.targetDirectory = path.join(f.root, "failed-copy");
  f.git("-C", f.source, "remote", "set-url", "origin", path.join(f.root, "missing.git"));
  await f.clone(f.input, f.context);
  assert.equal((await f.finish()).status, "error");
  await assert.rejects(access(f.input.start.targetDirectory));
  assert.equal(f.calls.length, 0);
});

test("registration failure preserves the successful checkout and reports its location", async t => {
  const f = await fixture(t);
  f.daemon.addProject = async () => { throw new Error("offline"); };
  await f.clone(f.input, f.context);
  const result = await f.finish();
  assert.equal(result.status, "error");
  assert.match(result.error, /Clone remains at/);
  assert.equal(await readFile(path.join(f.input.start.targetDirectory, "committed.txt"), "utf8"), "original");
});
