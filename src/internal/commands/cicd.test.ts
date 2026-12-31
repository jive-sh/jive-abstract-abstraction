import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { Option, Record, Schema } from "effect";
import { BuildPlan, UnifiedDeployPlan, currentEnvironment } from "jive-abstract-library";
import { chmodSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

/**
 * The hooks as a pipeline step runs them: this package's CLI, bundled into an installed copy of this package and run as a
 * process of its own. A script stands in for the `jive-library` of the jive-abstract-library installed beside it: it prints
 * its arguments, writes the manifest the real build would, and exits with the code STAND_IN_EXIT_CODE holds.
 */

const packageRoot = resolve(import.meta.dir, "..", "..", "..");
const sourceCli = join(packageRoot, "src", "entrypoints", "jive-abstraction.ts");
/** Outside this repository, so that no node_modules above it holds a jive-abstract-library. */
const scratch = realpathSync(mkdtempSync(join(tmpdir(), "abstraction-cicd-")));
const INSTALLED_CLI = "node_modules/jive-abstract-abstraction/dist/jive-abstraction.js";
const withLibrary = join(scratch, "with-library", INSTALLED_CLI);
const withoutLibrary = join(scratch, "without-library", INSTALLED_CLI);
/** Another jive-library, on PATH, as an abstract that depends on another version of the library has. */
const onPath = join(scratch, "on-path");
const abstractWithoutBlock = join(scratch, "abstract-without-block");
const abstract = join(scratch, "abstract");

const BUILT_MANIFEST = "dist/base/package.json";
const BUILT_TEMPLATE = "dist/base/template/{kind}.md.ejs";

/** This package's own manifest, whose replacement is "widget" to `kind`, with another `copy`. */
const manifestCopying = (entry: string) => readFileSync(join(packageRoot, "package.json"), "utf8").replace('"README.md"', JSON.stringify(entry));

// Each hook starts Bun, which takes seconds on a busy machine.
setDefaultTimeout(60_000);

async function writeScript(path: string, text: string) {
  await Bun.write(path, `#!/bin/sh\n${text}`);
  chmodSync(path, 0o755);
}

beforeAll(async () => {
  for (const cli of [withLibrary, withoutLibrary]) {
    const { success, logs } = await Bun.build({
      entrypoints: [sourceCli],
      target: "bun",
      outdir: resolve(cli, ".."),
    });
    if (!success) throw new Error(logs.join("\n"));
  }
  const library = join(scratch, "with-library", "node_modules", "jive-abstract-library");
  await Bun.write(join(library, "package.json"), "{}");
  await writeScript(
    join(library, "bin", "jive-library"),
    [
      'echo "jive-library $*"',
      'if [ -n "$JIVE_AUDIT_FULL" ]; then echo "JIVE_AUDIT_FULL=$JIVE_AUDIT_FULL" >&2; fi',
      'if [ "$2" = build ]; then',
      '  case "$JIVE_BUILD_TARGET" in',
      "    darwin-arm64|darwin-x64|linux-arm64|linux-x64|windows-x64)",
      '      mkdir -p "dist/$JIVE_BUILD_TARGET"',
      "      ;;",
      "    *)",
      `      mkdir -p dist/base && echo '{"files":["dist"]}' > ${BUILT_MANIFEST}`,
      "      ;;",
      "  esac",
      "fi",
      'exit "$STAND_IN_EXIT_CODE"',
      "",
    ].join("\n"),
  );
  await writeScript(join(onPath, "jive-library"), 'echo "the jive-library on PATH"\n');
  await Bun.write(join(abstractWithoutBlock, "package.json"), '{"name":"jive-abstract-widget"}');
  await Bun.write(join(abstract, "README.md"), "");
  await Bun.write(join(abstract, "tsconfig.json"), "{}");
  await Bun.write(join(abstract, "src/template/widget.md"), "a widget\n");
});
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

async function runCli(
  args: ReadonlyArray<string>,
  input: {
    readonly cli: string;
    readonly cwd: string;
    readonly libraryExitCode: number;
    readonly maybeBuildTarget: Option.Option<string>;
  },
) {
  const baseEnv: Record<string, string> = {
    PATH: `${onPath}:/usr/bin:/bin`,
    HOME: scratch,
    STAND_IN_EXIT_CODE: String(input.libraryExitCode),
  };
  const env = Option.isSome(input.maybeBuildTarget) ? { ...baseEnv, JIVE_BUILD_TARGET: input.maybeBuildTarget.value } : baseEnv;
  const child = Bun.spawn([process.execPath, input.cli, ...args], {
    cwd: input.cwd,
    env,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [exitCode, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
  return { exitCode, stdout, stderr };
}

async function runHook(
  hook: string,
  input: {
    readonly cli: string;
    readonly cwd: string;
    readonly libraryExitCode: number;
    readonly maybeBuildTarget: Option.Option<string>;
  },
) {
  return runCli(["cicd", hook], input);
}

describe("a hook jive-abstract-library runs", () => {
  test.each(["build-plan", "get-config", "audit", "deploy-plan", "upload-artifacts", "deploy"])(
    "%s is that of the library this package depends on, not of one on PATH, with stdout holding only what it prints",
    async (hook) => {
      const { exitCode, stdout } = await runHook(hook, { cli: withLibrary, cwd: packageRoot, libraryExitCode: 0, maybeBuildTarget: Option.none() });
      expect({ exitCode, stdout }).toEqual({ exitCode: 0, stdout: `jive-library cicd ${hook}\n` });
    },
  );

  test("fails, naming the exit code, when jive-library fails", async () => {
    const { exitCode, stderr } = await runHook("audit", { cli: withLibrary, cwd: packageRoot, libraryExitCode: 3, maybeBuildTarget: Option.none() });
    expect(exitCode).toBe(1);
    expect(stderr).toEndWith("✗ jive-library cicd audit exited 3\n");
  });

  test("fails, saying what is missing, when jive-abstract-library is not installed, whatever PATH holds", async () => {
    const { exitCode, stdout, stderr } = await runHook("deploy-plan", {
      cli: withoutLibrary,
      cwd: abstractWithoutBlock,
      libraryExitCode: 0,
      maybeBuildTarget: Option.none(),
    });
    expect({ exitCode, stdout }).toEqual({ exitCode: 1, stdout: "" });
    expect(stderr).toStartWith("✗ jive-abstract-library is not installed for ");
  });

  test.each(["build-plan", "get-config", "audit"])("%s runs nothing for a package.json outside this abstract's schema", async (hook) => {
    const { exitCode, stdout } = await runHook(hook, { cli: withLibrary, cwd: abstractWithoutBlock, libraryExitCode: 0, maybeBuildTarget: Option.none() });
    expect({ exitCode, stdout }).toEqual({ exitCode: 1, stdout: "" });
  });
});

describe("build", () => {
  const build = async (input: { readonly copy: string; readonly libraryExitCode: number; readonly maybeBuildTarget: Option.Option<string> }) => {
    rmSync(join(abstract, "dist"), { recursive: true, force: true });
    await Bun.write(join(abstract, "package.json"), manifestCopying(input.copy));
    const { exitCode, stdout, stderr } = await runHook("build", {
      cli: withLibrary,
      cwd: abstract,
      libraryExitCode: input.libraryExitCode,
      maybeBuildTarget: input.maybeBuildTarget,
    });
    return { exitCode, stdout, stderr, templateWritten: existsSync(join(abstract, BUILT_TEMPLATE)) };
  };

  test("runs jive-abstract-library's, then writes the template and package.schema.json", async () => {
    rmSync(join(abstract, "package.schema.json"), { force: true });
    const { exitCode, stdout, templateWritten } = await build({ copy: "README.md", libraryExitCode: 0, maybeBuildTarget: Option.none() });
    expect({ exitCode, stdout, templateWritten }).toEqual({ exitCode: 0, stdout: "jive-library cicd build\n", templateWritten: true });
    expect(readFileSync(join(abstract, BUILT_TEMPLATE), "utf8")).toBe("a <%= kind %>\n");
    const schemaText = readFileSync(join(abstract, "package.schema.json"), "utf8");
    expect(schemaText).toContain('"abstract"');
  });

  test("writes no template when jive-abstract-library's fails", async () => {
    const { exitCode, templateWritten } = await build({ copy: "README.md", libraryExitCode: 2, maybeBuildTarget: Option.none() });
    expect({ exitCode, templateWritten }).toEqual({ exitCode: 1, templateWritten: false });
  });

  test("runs nothing when jive.library.copy names what the template step writes", async () => {
    const { exitCode, stdout, stderr } = await build({ copy: "template", libraryExitCode: 0, maybeBuildTarget: Option.none() });
    expect({ exitCode, stdout }).toEqual({ exitCode: 1, stdout: "" });
    expect(stderr).toContain('"template" is reserved');
  });

  test.each(["darwin-arm64", "linux-x64", "windows-x64"])("skips template build cleanly on platform JIVE_BUILD_TARGET=%s", async (target) => {
    const { exitCode, stdout, stderr, templateWritten } = await build({
      copy: "README.md",
      libraryExitCode: 0,
      maybeBuildTarget: Option.some(target),
    });
    expect({ exitCode, stdout, templateWritten }).toEqual({ exitCode: 0, stdout: "jive-library cicd build\n", templateWritten: false });
    expect(stderr).toContain(`Skipping template build for platform target ${target}`);
  });

  test.each([
    { name: "unset", maybeTarget: Option.none<string>() },
    { name: "base", maybeTarget: Option.some("base") },
  ])("builds template when JIVE_BUILD_TARGET is $name", async ({ maybeTarget }) => {
    const { exitCode, stdout, templateWritten } = await build({
      copy: "README.md",
      libraryExitCode: 0,
      maybeBuildTarget: maybeTarget,
    });
    expect({ exitCode, stdout, templateWritten }).toEqual({ exitCode: 0, stdout: "jive-library cicd build\n", templateWritten: true });
  });
});

describe("audit", () => {
  test("fails when package.schema.json is missing or stale, and passes once build writes it", async () => {
    await Bun.write(join(abstract, "package.json"), manifestCopying("README.md"));
    rmSync(join(abstract, "package.schema.json"), { force: true });

    const missing = await runHook("audit", { cli: withLibrary, cwd: abstract, libraryExitCode: 0, maybeBuildTarget: Option.none() });
    expect({ exitCode: missing.exitCode, stdout: missing.stdout }).toEqual({ exitCode: 1, stdout: "" });
    expect(missing.stderr).toContain("package.schema.json is missing");

    await Bun.write(join(abstract, "package.schema.json"), "{}\n");
    const stale = await runHook("audit", { cli: withLibrary, cwd: abstract, libraryExitCode: 0, maybeBuildTarget: Option.none() });
    expect({ exitCode: stale.exitCode, stdout: stale.stdout }).toEqual({ exitCode: 1, stdout: "" });
    expect(stale.stderr).toContain("package.schema.json is out of date");

    const built = await runHook("build", { cli: withLibrary, cwd: abstract, libraryExitCode: 0, maybeBuildTarget: Option.none() });
    expect(built.exitCode).toBe(0);

    const passed = await runHook("audit", { cli: withLibrary, cwd: abstract, libraryExitCode: 0, maybeBuildTarget: Option.none() });
    expect({ exitCode: passed.exitCode, stdout: passed.stdout }).toEqual({ exitCode: 0, stdout: "jive-library cicd audit\n" });
  });

  test("forwards --all as JIVE_AUDIT_FULL=1 to the delegated jive-library audit hook", async () => {
    await Bun.write(join(abstract, "package.json"), manifestCopying("README.md"));
    const built = await runHook("build", { cli: withLibrary, cwd: abstract, libraryExitCode: 0, maybeBuildTarget: Option.none() });
    expect(built.exitCode).toBe(0);

    const ran = await runCli(["cicd", "audit", "--all"], { cli: withLibrary, cwd: abstract, libraryExitCode: 0, maybeBuildTarget: Option.none() });
    expect({ exitCode: ran.exitCode, stdout: ran.stdout }).toEqual({ exitCode: 0, stdout: "jive-library cicd audit\n" });
    expect(ran.stderr).toContain("JIVE_AUDIT_FULL=1");
  });

  test("fails during audit when a jive.abstract.replacements literal never appears in src/template/", async () => {
    await Bun.write(join(abstract, "package.json"), manifestCopying("README.md"));
    const built = await runHook("build", { cli: withLibrary, cwd: abstract, libraryExitCode: 0, maybeBuildTarget: Option.none() });
    expect(built.exitCode).toBe(0);

    rmSync(join(abstract, "src/template/widget.md"), { force: true });
    await Bun.write(join(abstract, "src/template/plain.md"), "no matching word here\n");
    try {
      const broken = await runHook("audit", { cli: withLibrary, cwd: abstract, libraryExitCode: 0, maybeBuildTarget: Option.none() });
      expect(broken.exitCode).toBe(1);
      expect(broken.stderr).toContain("appears nowhere in src/template/");
    } finally {
      rmSync(join(abstract, "src/template/plain.md"), { force: true });
      await Bun.write(join(abstract, "src/template/widget.md"), "a widget\n");
    }
  });
});

describe("build-template command", () => {
  test.each(["darwin-arm64", "linux-x64", "windows-x64"])("skips cleanly and returns 0 on platform JIVE_BUILD_TARGET=%s without dist/base/", async (target) => {
    rmSync(join(abstract, "dist"), { recursive: true, force: true });
    await Bun.write(join(abstract, "package.json"), manifestCopying("README.md"));
    const { exitCode, stdout, stderr } = await runCli(["build-template"], {
      cli: withLibrary,
      cwd: abstract,
      libraryExitCode: 0,
      maybeBuildTarget: Option.some(target),
    });
    expect({ exitCode, stdout }).toEqual({ exitCode: 0, stdout: "" });
    expect(stderr).toContain(`Skipping template build for platform target ${target}`);
    expect(existsSync(join(abstract, BUILT_TEMPLATE))).toBe(false);
  });

  test.each([
    { name: "unset", maybeTarget: Option.none<string>() },
    { name: "base", maybeTarget: Option.some("base") },
  ])("builds dist/base/template/ when JIVE_BUILD_TARGET is $name", async ({ maybeTarget }) => {
    rmSync(join(abstract, "dist"), { recursive: true, force: true });
    await Bun.write(join(abstract, "package.json"), manifestCopying("README.md"));
    await Bun.write(join(abstract, BUILT_MANIFEST), '{"files":["dist"]}');
    const { exitCode, stdout } = await runCli(["build-template"], {
      cli: withLibrary,
      cwd: abstract,
      libraryExitCode: 0,
      maybeBuildTarget: maybeTarget,
    });
    expect({ exitCode, stdout }).toEqual({ exitCode: 0, stdout: "" });
    expect(readFileSync(join(abstract, BUILT_TEMPLATE), "utf8")).toBe("a <%= kind %>\n");
  });
});

describe("plan-mode hooks against the real jive-abstract-library", () => {
  const decodeBuildPlan = Schema.decodeUnknownSync(Schema.fromJsonString(BuildPlan), { onExcessProperty: "error" });
  const decodeUnifiedDeployPlan = Schema.decodeUnknownSync(Schema.fromJsonString(UnifiedDeployPlan), { onExcessProperty: "error" });

  async function runSourceHook(hook: string, extraEnv: Record<string, string>) {
    const cleaned = Record.remove(Record.remove(currentEnvironment(), "JIVE_DEPLOY_ENVIRONMENT"), "JIVE_PIPELINE_CONTEXT");
    const child = Bun.spawn([process.execPath, sourceCli, "cicd", hook], {
      cwd: packageRoot,
      env: { ...cleaned, ...extraEnv },
      stdout: "pipe",
      stderr: "pipe",
    });
    const [exitCode, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
    return { exitCode, stdout, stderr };
  }

  test("build-plan prints a valid 5-target parallel BuildPlan on COMMIT", async () => {
    const context = JSON.stringify({
      provider: "Github",
      repository: { owner: "jive-sh", name: "jive-abstract-abstraction" },
      sourceBranch: "verify/build-plan-aot",
      sourceCommitSha: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
      event: { type: "COMMIT" },
    });
    const { exitCode, stdout, stderr } = await runSourceHook("build-plan", { JIVE_PIPELINE_CONTEXT: context });
    expect({ exitCode, stderr: exitCode === 0 ? "" : stderr }).toEqual({ exitCode: 0, stderr: "" });
    const plan = decodeBuildPlan(stdout);
    expect(plan.tasks.map((task) => task.id)).toEqual(["base", "darwin-arm64", "darwin-x64", "linux-arm64", "linux-x64", "windows-x64"]);
    expect(plan.ordering).toBe("parallel");
  });

  test("build-plan prints a valid base + linux-x64 BuildPlan on PULL_REQUEST", async () => {
    const context = JSON.stringify({
      provider: "Github",
      repository: { owner: "jive-sh", name: "jive-abstract-abstraction" },
      sourceBranch: "feature/test",
      sourceCommitSha: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
      event: { type: "PULL_REQUEST", id: "42", destinationBranch: "main" },
    });
    const { exitCode, stdout, stderr } = await runSourceHook("build-plan", { JIVE_PIPELINE_CONTEXT: context });
    expect({ exitCode, stderr: exitCode === 0 ? "" : stderr }).toEqual({ exitCode: 0, stderr: "" });
    const plan = decodeBuildPlan(stdout);
    expect(plan.tasks.map((task) => task.id)).toEqual(["base", "linux-x64"]);
    expect(plan.ordering).toBe("parallel");
  });

  test("deploy-plan prints a valid empty UnifiedDeployPlan on a non-main branch", async () => {
    const context = JSON.stringify({
      provider: "Github",
      repository: { owner: "jive-sh", name: "jive-abstract-abstraction" },
      sourceBranch: "verify/build-plan-aot",
      sourceCommitSha: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
      event: { type: "COMMIT" },
    });
    const { exitCode, stdout, stderr } = await runSourceHook("deploy-plan", { JIVE_PIPELINE_CONTEXT: context });
    expect({ exitCode, stderr: exitCode === 0 ? "" : stderr }).toEqual({ exitCode: 0, stderr: "" });
    expect(decodeUnifiedDeployPlan(stdout)).toEqual({ tasks: [], ordering: "sequential" });
  });
});
