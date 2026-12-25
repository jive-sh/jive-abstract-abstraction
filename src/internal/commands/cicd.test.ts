import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { chmodSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

/**
 * The hooks as a pipeline step runs them: this package's CLI in a process of its own, with a stand-in `jive-library`
 * on PATH that prints its arguments and exits with the code STAND_IN_EXIT_CODE holds.
 */

const packageRoot = resolve(import.meta.dir, "..", "..", "..");
const cli = join(packageRoot, "src", "entrypoints", "jive-abstraction.ts");
const scratch = join(packageRoot, ".scratch", `cicd-test-${crypto.randomUUID()}`);
const withLibrary = join(scratch, "with-library");
const withoutLibrary = join(scratch, "without-library");
const abstractWithoutBlock = join(scratch, "abstract-without-block");

// Each hook starts Bun, which takes seconds on a busy machine.
setDefaultTimeout(30_000);

beforeAll(async () => {
  const standIn = join(withLibrary, "jive-library");
  await Bun.write(standIn, '#!/bin/sh\necho "jive-library $*"\nexit "$STAND_IN_EXIT_CODE"\n');
  chmodSync(standIn, 0o755);
  await Bun.write(join(withoutLibrary, "README.md"), "no jive-library here\n");
  await Bun.write(join(abstractWithoutBlock, "package.json"), '{"name":"jive-abstract-widget"}');
});
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

async function runHook(hook: string, input: { readonly cwd: string; readonly path: string; readonly libraryExitCode: number }) {
  const child = Bun.spawn([process.execPath, cli, "cicd", hook], {
    cwd: input.cwd,
    env: { PATH: input.path, HOME: scratch, STAND_IN_EXIT_CODE: String(input.libraryExitCode) },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [exitCode, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
  return { exitCode, stdout, stderr };
}

describe("a hook jive-abstract-library runs", () => {
  test.each(["get-config", "audit", "deploy-plan", "upload-artifacts", "deploy"])("%s is jive-library's, with stdout holding only what it prints", async (hook) => {
    const { exitCode, stdout } = await runHook(hook, { cwd: packageRoot, path: withLibrary, libraryExitCode: 0 });
    expect({ exitCode, stdout }).toEqual({ exitCode: 0, stdout: `jive-library cicd ${hook}\n` });
  });

  test("fails, naming the exit code, when jive-library fails", async () => {
    const { exitCode, stderr } = await runHook("audit", { cwd: packageRoot, path: withLibrary, libraryExitCode: 3 });
    expect(exitCode).toBe(1);
    expect(stderr).toEndWith("✗ jive-library cicd audit exited with code 3\n");
  });

  test("fails, saying how to run it, when jive-library is not on PATH", async () => {
    const { exitCode, stdout, stderr } = await runHook("audit", { cwd: packageRoot, path: withoutLibrary, libraryExitCode: 0 });
    expect({ exitCode, stdout }).toEqual({ exitCode: 1, stdout: "" });
    expect(stderr).toStartWith("✗ jive-library is not on PATH: ");
  });

  test("get-config runs nothing for a package.json outside this abstract's schema", async () => {
    const { exitCode, stdout } = await runHook("get-config", { cwd: abstractWithoutBlock, path: withLibrary, libraryExitCode: 0 });
    expect({ exitCode, stdout }).toEqual({ exitCode: 1, stdout: "" });
  });
});
