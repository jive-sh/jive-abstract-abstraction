import { afterAll, describe, expect, test } from "bun:test";
import { BunFileSystem } from "@effect/platform-bun";
import { Effect, Option, Result } from "effect";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { CROSS_COMPILE_ONLY_TARGETS, buildTemplate, isCrossCompileOnlyTarget } from "./template-build";

const scratchRoot = join(import.meta.dir, "..", "..", "..", ".scratch", `template-build-test-${crypto.randomUUID()}`);
afterAll(() => rmSync(scratchRoot, { recursive: true, force: true }));

const BUILT_MANIFEST = "dist/base/package.json";
const LIBRARY_BUILD_MANIFEST = '{"name":"jive-abstract-abstraction","version":"0.1.0-local","files":["dist","src"]}';

/** A sample abstract as jive-abstract-library's build leaves it: the base package, with the sample copied in twice. */
const builtAbstract: { readonly [path: string]: string } = {
  "src/template/package.json": '{ "name": "jive-abstract-widget" }\n',
  "src/template/src/entrypoints/jive-widget.ts": 'console.log("jive-widget");\n',
  "src/template/node_modules/dep/index.js": "jive-widget\n",
  [BUILT_MANIFEST]: LIBRARY_BUILD_MANIFEST,
  "dist/base/src/template/package.json": "{}",
  "dist/base/dist/template/src/entrypoints/jive-widget.js": "",
};

/** Runs the template step on `files`, written to a folder of their own. */
async function build(
  input: { readonly files: { readonly [path: string]: string }; readonly replacements: { readonly [literal: string]: string } },
  maybeTarget: Option.Option<string> = Option.none(),
) {
  const rootDir = join(scratchRoot, crypto.randomUUID());
  await Promise.all(Object.entries(input.files).map(([path, contents]) => Bun.write(join(rootDir, path), contents)));
  const result = await Effect.runPromise(
    Effect.result(Effect.provide(buildTemplate({ rootDir, abstract: { replacements: input.replacements } }, maybeTarget), BunFileSystem.layer)),
  );
  return {
    result,
    manifestPath: join(rootDir, BUILT_MANIFEST),
    read: (path: string) => readFileSync(join(rootDir, path), "utf8"),
    exists: (path: string) => existsSync(join(rootDir, path)),
  };
}

test("writes the sample as .ejs files under dist/base/template, records the replacements, and drops the library build's copies", async () => {
  const { result, read, exists } = await build({ files: builtAbstract, replacements: { widget: "kind", "jive-abstract-widget": "packageName" } });
  expect(result).toEqual(Result.succeed({ fileCount: 2, skipped: false }));

  expect(read("dist/base/template/package.json.ejs")).toBe('{ "name": "<%= packageName %>" }\n');
  expect(read("dist/base/template/src/entrypoints/jive-{kind}.ts.ejs")).toBe('console.log("jive-<%= kind %>");\n');
  expect(exists("dist/base/template/node_modules")).toBe(false);
  expect(exists("dist/base/src/template")).toBe(false);
  expect(exists("dist/base/dist/template")).toBe(false);
  expect(read(BUILT_MANIFEST)).toBe(`{
  "name": "jive-abstract-abstraction",
  "version": "0.1.0-local",
  "files": [
    "dist",
    "src",
    "template"
  ],
  "jive": {
    "abstract": {
      "replacements": {
        "widget": "kind",
        "jive-abstract-widget": "packageName"
      }
    }
  }
}
`);
});

test("keeps every other field of the built package.json where and as it was, the install's too, and lists template once", async () => {
  const { read } = await build({
    files: {
      ...builtAbstract,
      [BUILT_MANIFEST]:
        '{"zeta":{"value":null,"list":[1,{"files":[]}]},"jive":{"daemons":["keeper"],"abstract":{"replacements":{"old":"kind"}},"completionCommands":["jive-widget"]},"files":["template","dist"],"name":"widget","alpha":null}',
    },
    replacements: { widget: "kind" },
  });
  expect(read(BUILT_MANIFEST)).toBe(`{
  "zeta": {
    "value": null,
    "list": [
      1,
      {
        "files": []
      }
    ]
  },
  "jive": {
    "daemons": [
      "keeper"
    ],
    "abstract": {
      "replacements": {
        "widget": "kind"
      }
    },
    "completionCommands": [
      "jive-widget"
    ]
  },
  "files": [
    "template",
    "dist"
  ],
  "name": "widget",
  "alpha": null
}
`);
});

test("fails, writing nothing, when a literal appears nowhere in the sample", async () => {
  const { result, read, exists } = await build({ files: builtAbstract, replacements: { widget: "kind", gadget: "other" } });
  expect(Result.isFailure(result) && result.failure).toContain('names "gadget", which appears nowhere in src/template/');
  expect(exists("dist/base/template")).toBe(false);
  expect(read(BUILT_MANIFEST)).toBe(LIBRARY_BUILD_MANIFEST);
});

test("fails when the abstract has no sample at src/template", async () => {
  const { result } = await build({ files: { [BUILT_MANIFEST]: '{"files":[]}' }, replacements: { widget: "kind" } });
  expect(Result.isFailure(result) && result.failure).toContain("src/template/ is missing");
});

test("fails when jive-abstract-library's build has not run", async () => {
  const { result } = await build({ files: { "src/template/widget.md": "" }, replacements: { widget: "kind" } });
  expect(Result.isFailure(result) && result.failure).toBe("dist/base/package.json is missing: the template step runs after jive-abstract-library's build");
});

describe("a built package.json the template step can't read", () => {
  const NO_FILES = `has no "files" list; was it written by jive-abstract-library's build?`;
  test.each([
    { name: "is not JSON", manifest: '{"files":', problem: "is not JSON" },
    { name: "is empty", manifest: "", problem: "is not JSON" },
    { name: "is JSON null", manifest: "null", problem: NO_FILES },
    { name: "is a list", manifest: '["dist"]', problem: NO_FILES },
    { name: "has no files", manifest: '{"name":"widget"}', problem: NO_FILES },
    { name: "has files that are not a list of names", manifest: '{"files":[1]}', problem: NO_FILES },
    {
      name: "has a jive block that is no object",
      manifest: '{"files":[],"jive":[]}',
      problem: `has a "jive" that is no object; was it written by jive-abstract-library's build?`,
    },
  ])("fails, saying so, when it $name", async ({ manifest, problem }) => {
    const { result, manifestPath, read } = await build({ files: { ...builtAbstract, [BUILT_MANIFEST]: manifest }, replacements: { widget: "kind" } });
    expect(Result.isFailure(result) && result.failure).toBe(`${manifestPath} ${problem}`);
    expect(read(BUILT_MANIFEST)).toBe(manifest);
  });
});

describe("JIVE_BUILD_TARGET handling", () => {
  test.each([...CROSS_COMPILE_ONLY_TARGETS, " darwin-arm64 "])(
    "skips cleanly without requiring dist/base/ when target is cross-compile-only (%s)",
    async (target) => {
      expect(isCrossCompileOnlyTarget(target)).toBe(true);
      const { result, exists } = await build({ files: {}, replacements: { widget: "kind" } }, Option.some(target));
      expect(result).toEqual(Result.succeed({ fileCount: 0, skipped: true }));
      expect(exists("dist/base/template")).toBe(false);
    },
  );

  test.each([
    { name: "unset", maybeTarget: Option.none<string>() },
    { name: "base", maybeTarget: Option.some("base") },
    { name: "linux-x64", maybeTarget: Option.some("linux-x64") },
  ])("builds dist/base/template/ when target is $name", async ({ maybeTarget }) => {
    if (Option.isSome(maybeTarget)) {
      expect(isCrossCompileOnlyTarget(maybeTarget.value)).toBe(false);
    }
    const { result, exists } = await build({ files: builtAbstract, replacements: { widget: "kind", "jive-abstract-widget": "packageName" } }, maybeTarget);
    expect(result).toEqual(Result.succeed({ fileCount: 2, skipped: false }));
    expect(exists("dist/base/template/package.json.ejs")).toBe(true);
  });
});
