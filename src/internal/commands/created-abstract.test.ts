import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { BunFileSystem } from "@effect/platform-bun";
import { Effect, Record, Schema, pipe } from "effect";
import { BuildPlan, PACKAGE_SCHEMA_FILE, UnifiedDeployPlan, currentEnvironment, writePackageSchema } from "jive-abstract-library";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import packageJson from "../../../package.json";
import samplePackageJson from "../../template/package.json";
import { genPackageJsonSchema } from "../public/manifest";
import { encodeTemplate, renderTemplate, type TemplateFile } from "../public/template-format";

/**
 * An abstract `jive create abstraction` writes, and a package of that abstract's, each audited by the real
 * jive-abstract-library: what this package gives every abstract, and through its template every package of theirs.
 */

const packageRoot = resolve(import.meta.dir, "..", "..", "..");
const cli = join(packageRoot, "src", "entrypoints", "jive-abstraction.ts");
/** Outside this repository, whose .gitignore and node_modules folder would hide a package in it from the linter. */
const scratch = realpathSync(mkdtempSync(join(tmpdir(), "created-abstract-")));
/** Long, since the sample is formatted with a short name in its place: a line the name makes too long fails the format check. */
const KIND = "agentic-gizmo-assembly";
const abstractName = `jive-abstract-${KIND}`;
const abstract = join(scratch, abstractName);
const gizmo = join(scratch, `example-${KIND}`);

// Each audit type-checks, tests and lints, which takes up to a minute on a busy machine.
setDefaultTimeout(300_000);

/** In a pipeline, an audit would look up this repository's runs to choose the tests of the package it is in. */
const env = Record.remove(currentEnvironment(), "GITHUB_ACTIONS");

async function run(command: ReadonlyArray<string>, input: { readonly cwd: string }) {
  const child = Bun.spawn([...command], { cwd: input.cwd, env, stdout: "pipe", stderr: "pipe" });
  const [exitCode, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
  return { exitCode, output: stdout + stderr };
}

async function readFiles(directory: string): Promise<ReadonlyArray<TemplateFile>> {
  const paths = await Array.fromAsync(new Bun.Glob("**/*").scan({ cwd: directory, dot: true }));
  const own = paths.filter((path) => !path.split("/").includes("node_modules"));
  return Promise.all(own.map(async (path) => ({ path, contents: await Bun.file(join(directory, path)).text() })));
}

/** Writes a package as a clone and an install would leave it: a git repository with its dependencies in node_modules. */
async function install(input: {
  readonly directory: string;
  readonly files: ReadonlyArray<TemplateFile>;
  readonly abstractName: string;
  readonly abstractDirectory: string;
}) {
  const { directory, files, abstractName, abstractDirectory } = input;
  await Promise.all(files.map(({ path, contents }) => Bun.write(join(directory, path), contents)));
  const installed = join(Bun.resolveSync("@types/bun/package.json", packageRoot), "../../..");
  mkdirSync(join(directory, "node_modules"));
  for (const name of readdirSync(installed).filter((each) => each !== abstractName)) symlinkSync(join(installed, name), join(directory, "node_modules", name));
  symlinkSync(abstractDirectory, join(directory, "node_modules", abstractName));
  expect(await run(["git", "init", "--quiet", "."], { cwd: directory })).toEqual({ exitCode: 0, output: "" });
}

beforeAll(async () => {
  const { files } = encodeTemplate({ files: await readFiles(join(packageRoot, "src", "template")), replacements: packageJson.jive.abstract.replacements });
  const created = await Effect.runPromise(renderTemplate({ files, inputs: { kind: KIND } }));
  await install({ directory: abstract, files: created, abstractName: packageJson.name, abstractDirectory: packageRoot });
  const sample = await readFiles(join(abstract, "src", "template"));
  await install({ directory: gizmo, files: sample, abstractName, abstractDirectory: abstract });
});
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/** Runs a package's audit with one more file in it. */
async function auditWith(input: { readonly directory: string; readonly command: ReadonlyArray<string>; readonly path: string; readonly contents: string }) {
  const path = join(input.directory, input.path);
  await Bun.write(path, input.contents);
  const result = await run(input.command, { cwd: input.directory });
  rmSync(path);
  return result;
}

/** What an abstract publishes of itself for the install and for `jive create`. */
const Published = Schema.fromJsonString(Schema.Struct({ jive: Schema.Record(Schema.String, Schema.Unknown), files: Schema.Array(Schema.String) }));

const NULL_SOURCE = "/** The banner. */\nexport const banner = null;\n";

test("the sample abstract depends on this version of this package, and on the jive-abstract-library this one runs", () => {
  expect(samplePackageJson.devDependencies["jive-abstract-abstraction"]).toBe(packageJson.version);
  expect(samplePackageJson.dependencies["jive-abstract-library"]).toBe(packageJson.dependencies["jive-abstract-library"]);
});

test("the sample leaves daemon discovery to src/daemons", () => {
  expect(samplePackageJson.jive.library).not.toHaveProperty("daemons");
});

/** The build installs what it built, so omit this package until npm has its new version. */
const withoutUnpublishedDependency = (manifest: string) => manifest.replace(/\n *"jive-abstract-abstraction": "[^"]+",/, "");

test("the build of an abstract with a command and a daemon publishes both beside its template, for the install to set up", async () => {
  const directory = join(scratch, "with-a-daemon");
  const own = await readFiles(abstract);
  const files = own.map(({ path, contents }) => ({ path, contents: path === "package.json" ? withoutUnpublishedDependency(contents) : contents }));
  const daemon = { path: "src/daemons/gizmo-keeper.ts", contents: 'process.stdout.write("keeping\\n");\n' };
  await install({ directory, files: [...files, daemon], abstractName: packageJson.name, abstractDirectory: packageRoot });
  const { exitCode, output } = await run(["bun", cli, "cicd", "build"], { cwd: directory });
  expect({ exitCode, output: exitCode === 0 ? "" : output }).toEqual({ exitCode: 0, output: "" });

  const published = Schema.decodeSync(Published)(await Bun.file(join(directory, "dist/base/package.json")).text());
  expect(published.files).toContain("template");
  expect(published.jive).toEqual({
    daemons: ["gizmo-keeper"],
    completionCommands: [`jive-${KIND}`],
    abstract: { replacements: { [`example-${KIND}`]: "packageName" } },
  });
  expect(readFileSync(join(directory, PACKAGE_SCHEMA_FILE), "utf8")).toContain('"abstract"');
});

describe("the audit of a new abstract", () => {
  const audit = ["bun", cli, "cicd", "audit"];

  test("fails when package.schema.json is missing, then passes once package.schema.json is generated and runs its test", async () => {
    rmSync(join(abstract, PACKAGE_SCHEMA_FILE), { force: true });
    const missing = await run(audit, { cwd: abstract });
    expect(missing.exitCode).toBe(1);
    expect(missing.output).toContain(`${PACKAGE_SCHEMA_FILE} is missing`);
    expect(missing.output).toContain("bun run jive:cicd:build");

    const previous = process.cwd();
    process.chdir(abstract);
    try {
      await Effect.runPromise(pipe(writePackageSchema({ rootDir: abstract, schema: genPackageJsonSchema }), Effect.provide(BunFileSystem.layer)));
    } finally {
      process.chdir(previous);
    }

    const { exitCode, output } = await run(audit, { cwd: abstract });
    expect({ exitCode, output: exitCode === 0 ? "" : output }).toEqual({ exitCode: 0, output: "" });
    expect(output).toContain("\n 1 pass\n 0 fail\n");
  });

  test("fails on a null in its code, naming the file and line", async () => {
    const { exitCode, output } = await auditWith({ directory: abstract, command: audit, path: "src/banner.ts", contents: NULL_SOURCE });
    expect(exitCode).toBe(1);
    expect(output).toContain("null is banned");
    expect(output).toContain("src/banner.ts:2:23");
  });
});

describe("the build and audit a new abstract gives its packages", () => {
  const build = ["bun", join(abstract, `src/entrypoints/jive-${KIND}.ts`), "cicd", "build"];
  const audit = ["bun", join(abstract, `src/entrypoints/jive-${KIND}.ts`), "cicd", "audit"];

  test("audit fails before build when package.schema.json is missing, then build writes it and audit passes", async () => {
    rmSync(join(gizmo, PACKAGE_SCHEMA_FILE), { force: true });
    const missing = await run(audit, { cwd: gizmo });
    expect(missing.exitCode).toBe(1);
    expect(missing.output).toContain(`${PACKAGE_SCHEMA_FILE} is missing`);
    expect(missing.output).toContain("bun run jive:cicd:build");

    const built = await run(build, { cwd: gizmo });
    expect({ exitCode: built.exitCode, output: built.exitCode === 0 ? "" : built.output }).toEqual({ exitCode: 0, output: "" });
    expect(existsSync(join(gizmo, PACKAGE_SCHEMA_FILE))).toBe(true);

    const { exitCode, output } = await run(audit, { cwd: gizmo });
    expect({ exitCode, output: exitCode === 0 ? "" : output }).toEqual({ exitCode: 0, output: "" });
    expect(output).toContain("Nothing to type-check");
  });

  test("passes one with code, type-checked with the tsconfig.json the abstract publishes", async () => {
    const { exitCode, output } = await auditWith({ directory: gizmo, command: audit, path: "src/index.ts", contents: "export const size = 1;\n" });
    expect({ exitCode, output: exitCode === 0 ? "" : output }).toEqual({ exitCode: 0, output: "" });
    expect(output).toContain("--noEmit -p tsconfig.json");
  });

  test("fails on a null in one's code, naming the file and line", async () => {
    const { exitCode, output } = await auditWith({ directory: gizmo, command: audit, path: "src/banner.ts", contents: NULL_SOURCE });
    expect(exitCode).toBe(1);
    expect(output).toContain("null is banned");
    expect(output).toContain("src/banner.ts:2:23");
  });
});

describe("the plan hooks a new abstract gives its packages", () => {
  const widgetCli = join(abstract, `src/entrypoints/jive-${KIND}.ts`);
  const decodeBuildPlan = Schema.decodeUnknownSync(Schema.fromJsonString(BuildPlan), { onExcessProperty: "error" });
  const decodeUnifiedDeployPlan = Schema.decodeUnknownSync(Schema.fromJsonString(UnifiedDeployPlan), { onExcessProperty: "error" });
  const pipelineContext = JSON.stringify({
    provider: "Github",
    repository: { owner: "jive-sh", name: `example-${KIND}` },
    sourceBranch: "main",
    sourceCommitSha: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
    event: { type: "COMMIT" },
  });

  async function runPlanHook(hook: string) {
    const hookEnv = {
      ...Record.remove(Record.remove(env, "JIVE_DEPLOY_ENVIRONMENT"), "JIVE_PIPELINE_CONTEXT"),
      JIVE_PIPELINE_CONTEXT: pipelineContext,
    };
    const child = Bun.spawn(["bun", widgetCli, "cicd", hook], { cwd: gizmo, env: hookEnv, stdout: "pipe", stderr: "pipe" });
    const [exitCode, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
    return { exitCode, stdout, stderr };
  }

  test("build-plan prints a valid BuildPlan with a single base task", async () => {
    const { exitCode, stdout, stderr } = await runPlanHook("build-plan");
    expect({ exitCode, stderr: exitCode === 0 ? "" : stderr }).toEqual({ exitCode: 0, stderr: "" });
    expect(decodeBuildPlan(stdout)).toEqual({
      tasks: [{ id: "base", runsOn: "ubuntu-latest", requiredSecrets: [] }],
      ordering: "parallel",
    });
  });

  test("deploy-plan prints a valid empty UnifiedDeployPlan", async () => {
    const { exitCode, stdout, stderr } = await runPlanHook("deploy-plan");
    expect({ exitCode, stderr: exitCode === 0 ? "" : stderr }).toEqual({ exitCode: 0, stderr: "" });
    expect(decodeUnifiedDeployPlan(stdout)).toEqual({ tasks: [], ordering: "sequential" });
  });
});
