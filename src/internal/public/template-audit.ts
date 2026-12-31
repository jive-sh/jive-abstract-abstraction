import { Effect, FileSystem } from "effect";
import { AuditPhaseTrigger, loadPackageJsonIn, type AuditPhase } from "jive-abstract-library";
import { relative, resolve, sep } from "node:path";
import { PackageJsonSchema, TEMPLATE_SOURCE_DIRECTORY, type AbstractConfig } from "./manifest";
import { encodeTemplate, type TemplateFile } from "./template-format";

const SKIPPED_DIRECTORIES = ["node_modules"];
const TEMPLATE_SOURCE_PREFIX = `${TEMPLATE_SOURCE_DIRECTORY}/`;

/**
 * Read-only audit check for an abstract's `src/template/` sample package: verifies `src/template/` exists,
 * contains at least one file, and matches every literal declared in `jive.abstract.replacements` without
 * writing to `dist/`.
 */
export function verifyTemplateSource(input: {
  readonly rootDir: string;
  readonly abstract: AbstractConfig;
}): Effect.Effect<{ readonly fileCount: number }, string, FileSystem.FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const sourceDir = resolve(input.rootDir, TEMPLATE_SOURCE_DIRECTORY);
    if (!(yield* fsOp(fs.exists(sourceDir)))) {
      return yield* Effect.fail(
        `${TEMPLATE_SOURCE_DIRECTORY}/ is missing: an abstract keeps a working sample package of its kind there, which its build turns into the template jive create renders`,
      );
    }

    const sourceFiles = yield* readTree(sourceDir);
    if (sourceFiles.length === 0) {
      return yield* Effect.fail(`${TEMPLATE_SOURCE_DIRECTORY}/ is empty: add the abstract's working sample package files there`);
    }

    const { files, literalsNeverFound } = encodeTemplate({
      files: sourceFiles,
      replacements: input.abstract.replacements,
    });
    if (literalsNeverFound.length > 0) {
      return yield* Effect.fail(
        `jive.abstract.replacements names ${literalsNeverFound.map((literal) => JSON.stringify(literal)).join(", ")},` +
          ` which ${literalsNeverFound.length === 1 ? "appears" : "appear"} nowhere in ${TEMPLATE_SOURCE_DIRECTORY}/,` +
          " neither in a file nor in a file or folder name; remove the replacement, or use the literal in the sample",
      );
    }

    yield* Effect.logInfo(`Verified ${files.length} template source file(s) in ${TEMPLATE_SOURCE_DIRECTORY}/`);
    return { fileCount: files.length };
  });
}

/**
 * Reusable `AuditPhase` that verifies `src/template/` against `jive.abstract.replacements` whenever
 * `package.json` or any file under `src/template/` is affected (or on a full audit).
 */
export const templateAuditPhase: AuditPhase<FileSystem.FileSystem> = {
  id: "template-integrity",
  timingStep: "audit:template",
  trigger: AuditPhaseTrigger.OnAffectedFiles({
    match: (path) => path === "package.json" || path.startsWith(TEMPLATE_SOURCE_PREFIX),
  }),
  run: ({ context }) =>
    Effect.gen(function* () {
      const manifest = yield* loadPackageJsonIn({ rootDir: context.rootDir, schema: PackageJsonSchema });
      yield* verifyTemplateSource({ rootDir: context.rootDir, abstract: manifest.jive.abstract });
    }),
};

function readTree(dir: string): Effect.Effect<ReadonlyArray<TemplateFile>, string, FileSystem.FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const files: Array<TemplateFile> = [];
    const walk = (current: string): Effect.Effect<void, string> =>
      Effect.gen(function* () {
        for (const child of [...(yield* fsOp(fs.readDirectory(current)))].sort()) {
          const path = resolve(current, child);
          if ((yield* fsOp(fs.stat(path))).type === "Directory") {
            if (!SKIPPED_DIRECTORIES.includes(child)) yield* walk(path);
          } else {
            files.push({ path: relative(dir, path).split(sep).join("/"), contents: yield* fsOp(fs.readFileString(path)) });
          }
        }
      });
    yield* walk(dir);
    return files;
  });
}

function fsOp<A>(effect: Effect.Effect<A, { readonly message: string }>): Effect.Effect<A, string> {
  return Effect.mapError(effect, (e) => e.message);
}
