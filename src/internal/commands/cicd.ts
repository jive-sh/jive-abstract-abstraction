import { BunFileSystem } from "@effect/platform-bun";
import { Effect, Option, Record, pipe } from "effect";
import {
  AuditBuildTargetMode,
  BaseAuditMode,
  PACKAGE_SCHEMA_FILE,
  buildPackageManifest,
  currentEnvironment,
  defineAuditCommand,
  loadPackageJson,
  makeCicdCommandFactory,
  packageRootDir,
  resolveCopyEntries,
  runLibraryHook,
  withCiStepTiming,
  writePackageSchema,
  type LibraryHook,
} from "jive-abstract-library";
import { name as PACKAGE_NAME } from "../../../package.json";
import { PackageJsonSchema, TEMPLATE_STEP_OUTPUTS, genPackageJsonSchema, type PackageJson } from "../public/manifest";
import { templateAuditPhase } from "../public/template-audit";
import { BUILD_TARGET_ENV_VAR_NAME, buildTemplate, isCrossCompileOnlyTarget } from "../public/template-build";

/**
 * The hooks of an abstract built with this one. An abstract is a library with a template, so each hook is
 * jive-abstract-library's, and the build adds the template step plus this abstract's own manifest and
 * `package.schema.json` validation. `runLibraryHook` runs the version of that library this package depends on,
 * whichever one the abstract itself installs, so every abstract is checked by the same rules.
 */

const { makeCicdCommand } = makeCicdCommandFactory(BunFileSystem.layer, { abstraction: PACKAGE_NAME });

function readBuildTarget(): Option.Option<string> {
  return pipe(
    Record.get(currentEnvironment(), BUILD_TARGET_ENV_VAR_NAME),
    Option.map((value) => value.trim()),
    Option.filter((value) => value.length > 0),
  );
}

/** Checks package.json against this abstract's schema, the `jive.abstract` block included, and returns it. */
function* loadManifest() {
  return yield* loadPackageJson(PackageJsonSchema);
}

function manifestCheckInput(rootDir: string) {
  return {
    rootDir,
    schema: PackageJsonSchema,
    maybeJsonSchema: Option.some(genPackageJsonSchema),
  };
}

function validateCopy(rootDir: string) {
  return (manifest: PackageJson) => Effect.asVoid(resolveCopyEntries({ rootDir, copy: manifest.jive.library.copy, extraReservedPaths: TEMPLATE_STEP_OUTPUTS }));
}

/**
 * Fails when `jive.library.copy` names a path the template step writes. jive-abstract-library's build, run as its CLI,
 * checks the rest of copy against its own reserved paths but cannot know this abstract's.
 */
function* checkCopy(rootDir: string) {
  const { jive } = yield* loadManifest();
  yield* resolveCopyEntries({ rootDir, copy: jive.library.copy, extraReservedPaths: TEMPLATE_STEP_OUTPUTS });
}

function* templateStep() {
  const rootDir = yield* packageRootDir;
  const { jive } = yield* loadManifest();
  return yield* withCiStepTiming("build:template", buildTemplate({ rootDir, abstract: jive.abstract }));
}

function delegatingHook(hook: LibraryHook, description: string) {
  return makeCicdCommand(hook, description, function* () {
    yield* runLibraryHook(hook);
  });
}

export const buildTemplateCommand = makeCicdCommand(
  "build-template",
  "after jive-abstract-library's build: write dist/base/template/ from the sample package at src/template/, and record jive.abstract in dist/base/package.json (skips cleanly on cross-compile-only JIVE_BUILD_TARGET legs)",
  function* () {
    yield* templateStep();
  },
);

/** The hooks Jive's reusable pipeline calls, by the names `CICD_API.md` gives them. */
export const cicd = {
  "build-plan": makeCicdCommand(
    "build-plan",
    "check package.json, jive.abstract included, then print the CI/CD build plan as jive-abstract-library does",
    function* () {
      yield* loadManifest();
      yield* runLibraryHook("build-plan");
    },
  ),
  "get-config": makeCicdCommand(
    "get-config",
    "legacy fallback: check package.json, jive.abstract included, then print the validated jive config as jive-abstract-library does",
    function* () {
      yield* loadManifest();
      yield* runLibraryHook("get-config");
    },
  ),
  build: makeCicdCommand(
    "build",
    "validate package.json, build the abstract with jive-abstract-library, write its template from src/template/ into dist/base/template/, and write package.schema.json (skipping template and schema writes on cross-compile-only JIVE_BUILD_TARGET legs)",
    function* () {
      const rootDir = yield* packageRootDir;
      const isCrossCompileLeg = Option.exists(readBuildTarget(), isCrossCompileOnlyTarget);
      if (isCrossCompileLeg) {
        yield* checkCopy(rootDir);
      } else {
        yield* buildPackageManifest(manifestCheckInput(rootDir), validateCopy(rootDir));
      }
      const result = yield* pipe(
        Effect.gen(function* () {
          yield* runLibraryHook("build");
          return yield* templateStep();
        }),
        Effect.onError(() => (isCrossCompileLeg ? Effect.void : Effect.ignore(writePackageSchema({ rootDir, schema: genPackageJsonSchema })))),
      );
      if (!result.skipped) {
        // jive-library cicd build rewrites package.schema.json with its library-only schema; restore this
        // abstract's full schema (including jive.abstract and excluding template from copy) so editors see it.
        if (yield* writePackageSchema({ rootDir, schema: genPackageJsonSchema })) {
          yield* Effect.logInfo(`Updated ${PACKAGE_SCHEMA_FILE}`);
        }
      }
    },
  ),
  audit: defineAuditCommand({
    abstraction: PACKAGE_NAME,
    description:
      "validate package.json, package.schema.json, and src/template/ replacements, then run jive-abstract-library's audit: type-check, affected tests, lint and format-check the abstract, its sample package included",
    layer: BunFileSystem.layer,
    maybeManifest: Option.some({
      schema: PackageJsonSchema,
      maybeJsonSchema: Option.some(genPackageJsonSchema),
      validate: (manifest: PackageJson) =>
        Effect.gen(function* () {
          const rootDir = yield* packageRootDir;
          yield* resolveCopyEntries({ rootDir, copy: manifest.jive.library.copy, extraReservedPaths: TEMPLATE_STEP_OUTPUTS });
        }),
    }),
    globalInputMatchers: [],
    lintExtensions: [],
    phases: [templateAuditPhase],
    buildTargetMode: AuditBuildTargetMode.LibraryDefault(),
    baseAuditMode: BaseAuditMode.DelegateToLibraryCli(),
  }),
  "deploy-plan": delegatingHook(
    "deploy-plan",
    "print the unified deploy plan (or legacy per-environment deploy decision when JIVE_DEPLOY_ENVIRONMENT is set), as jive-abstract-library decides it",
  ),
  "upload-artifacts": delegatingHook("upload-artifacts", "jive-abstract-library's upload-artifacts"),
  deploy: delegatingHook("deploy", "publish the built abstract, its template included, with jive-abstract-library"),
};
