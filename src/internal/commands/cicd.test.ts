import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

/**
 * The hooks as a pipeline step runs them: this package's CLI, bundled into an installed copy of this package and run as a
 * process of its own. A script stands in for the `jive-library` of the jive-abstract-library installed beside it: it prints
 * its arguments, writes the manifest the real build would, and exits with the code STAND_IN_EXIT_CODE holds.
 */

const packageRoot = resolve(import.meta.dir, "..", "..", "..");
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
      entrypoints: [join(packageRoot, "src", "entrypoints", "jive-abstraction.ts")],
      target: "bun",
      outdir: resolve(cli, ".."),
    });
    if (!success) throw new Error(logs.join("\n"));
  }
  const library = join(scratch, "with-library", "node_modules", "jive-abstract-library");
  await Bun.write(join(library, "package.json"), "{}");
  await writeScript(
    join(library, "bin", "jive-library"),
    `echo "jive-library $*"\nif [ "$2" = build ]; then mkdir -p dist/base && echo '{"files":["dist"]}' > ${BUILT_MANIFEST}; fi\nexit "$STAND_IN_EXIT_CODE"\n`,
  );
  await writeScript(join(onPath, "jive-library"), 'echo "the jive-library on PATH"\n');
  await Bun.write(join(abstractWithoutBlock, "package.json"), '{"name":"jive-abstract-widget"}');
  await Bun.write(join(abstract, "README.md"), "");
  await Bun.write(join(abstract, "tsconfig.json"), "{}");
  await Bun.write(join(abstract, "src/template/widget.md"), "a widget\n");
});
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

async function runHook(hook: string, input: { readonly cli: string; readonly cwd: string; readonly libraryExitCode: number }) {
  const child = Bun.spawn([process.execPath, input.cli, "cicd", hook], {
    cwd: input.cwd,
    env: { PATH: `${onPath}:/usr/bin:/bin`, HOME: scratch, STAND_IN_EXIT_CODE: String(input.libraryExitCode) },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [exitCode, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
  return { exitCode, stdout, stderr };
}

describe("a hook jive-abstract-library runs", () => {
  test.each(["get-config", "audit", "deploy-plan", "upload-artifacts", "deploy"])(
    "%s is that of the library this package depends on, not of one on PATH, with stdout holding only what it prints",
    async (hook) => {
      const { exitCode, stdout } = await runHook(hook, { cli: withLibrary, cwd: packageRoot, libraryExitCode: 0 });
      expect({ exitCode, stdout }).toEqual({ exitCode: 0, stdout: `jive-library cicd ${hook}\n` });
    },
  );

  test("fails, naming the exit code, when jive-library fails", async () => {
    const { exitCode, stderr } = await runHook("audit", { cli: withLibrary, cwd: packageRoot, libraryExitCode: 3 });
    expect(exitCode).toBe(1);
    expect(stderr).toEndWith("✗ jive-library cicd audit exited 3\n");
  });

  test("fails, saying what is missing, when jive-abstract-library is not installed, whatever PATH holds", async () => {
    const { exitCode, stdout, stderr } = await runHook("audit", { cli: withoutLibrary, cwd: abstractWithoutBlock, libraryExitCode: 0 });
    expect({ exitCode, stdout }).toEqual({ exitCode: 1, stdout: "" });
    expect(stderr).toStartWith("✗ jive-abstract-library is not installed for ");
  });

  test("get-config runs nothing for a package.json outside this abstract's schema", async () => {
    const { exitCode, stdout } = await runHook("get-config", { cli: withLibrary, cwd: abstractWithoutBlock, libraryExitCode: 0 });
    expect({ exitCode, stdout }).toEqual({ exitCode: 1, stdout: "" });
  });
});

describe("build", () => {
  const build = async (input: { readonly copy: string; readonly libraryExitCode: number }) => {
    rmSync(join(abstract, "dist"), { recursive: true, force: true });
    await Bun.write(join(abstract, "package.json"), manifestCopying(input.copy));
    const { exitCode, stdout, stderr } = await runHook("build", { cli: withLibrary, cwd: abstract, libraryExitCode: input.libraryExitCode });
    return { exitCode, stdout, stderr, templateWritten: existsSync(join(abstract, BUILT_TEMPLATE)) };
  };

  test("runs jive-abstract-library's, then writes the template into what it built", async () => {
    const { exitCode, stdout, templateWritten } = await build({ copy: "README.md", libraryExitCode: 0 });
    expect({ exitCode, stdout, templateWritten }).toEqual({ exitCode: 0, stdout: "jive-library cicd build\n", templateWritten: true });
    expect(readFileSync(join(abstract, BUILT_TEMPLATE), "utf8")).toBe("a <%= kind %>\n");
  });

  test("writes no template when jive-abstract-library's fails", async () => {
    const { exitCode, templateWritten } = await build({ copy: "README.md", libraryExitCode: 2 });
    expect({ exitCode, templateWritten }).toEqual({ exitCode: 1, templateWritten: false });
  });

  test("runs nothing when jive.library.copy names what the template step writes", async () => {
    const { exitCode, stdout, stderr } = await build({ copy: "template", libraryExitCode: 0 });
    expect({ exitCode, stdout }).toEqual({ exitCode: 1, stdout: "" });
    expect(stderr).toContain('"template" is reserved');
  });
});
