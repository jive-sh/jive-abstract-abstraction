import { BunFileSystem } from "@effect/platform-bun";
import {
  loadPackageJson,
  makeCicdCommandFactory,
  packageRootDir,
  resolveCopyEntries,
  runLibraryHook,
  withCiStepTiming,
  type LibraryHook,
} from "jive-abstract-library";
import { name as PACKAGE_NAME } from "../../../package.json";
import { PackageJsonSchema, TEMPLATE_STEP_OUTPUTS } from "../public/manifest";
import { buildTemplate } from "../public/template-build";

/**
 * The hooks of an abstract built with this one. An abstract is a library with a template, so each hook is
 * jive-abstract-library's, and the build adds the template step. `runLibraryHook` runs the version of that library this
 * package depends on, whichever one the abstract itself installs, so every abstract is checked by the same rules.
 */

const { makeCicdCommand } = makeCicdCommandFactory(BunFileSystem.layer, { abstraction: PACKAGE_NAME });

/** Checks package.json against this abstract's schema, the `jive.abstract` block included, and returns it. */
function* loadManifest() {
  return yield* loadPackageJson(PackageJsonSchema);
}

/**
 * Fails when `jive.library.copy` names a path the template step writes. jive-abstract-library's build, run as its CLI,
 * checks the rest of copy against its own reserved paths but cannot know this abstract's.
 */
function* checkCopy() {
  const { jive } = yield* loadManifest();
  yield* resolveCopyEntries({ rootDir: yield* packageRootDir, copy: jive.library.copy, extraReservedPaths: TEMPLATE_STEP_OUTPUTS });
}

function* templateStep() {
  const rootDir = yield* packageRootDir;
  const { jive } = yield* loadManifest();
  yield* withCiStepTiming("build:template", buildTemplate({ rootDir, abstract: jive.abstract }));
}

function delegatingHook(hook: LibraryHook, description: string) {
  return makeCicdCommand(hook, description, function* () {
    yield* runLibraryHook(hook);
  });
}

export const buildTemplateCommand = makeCicdCommand(
  "build-template",
  "after jive-abstract-library's build: write dist/base/template/ from the sample package at src/template/, and record jive.abstract in dist/base/package.json (skips cleanly on cross-compile-only JIVE_BUILD_TARGET legs)",
  templateStep,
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
    "build the abstract with jive-abstract-library, then write its template from src/template/ into dist/base/template/ (skipping the template step on cross-compile-only JIVE_BUILD_TARGET legs)",
    function* () {
      yield* checkCopy();
      yield* runLibraryHook("build");
      yield* templateStep();
    },
  ),
  audit: delegatingHook("audit", "jive-abstract-library's audit: type-check, test, lint and format-check the abstract, its sample package included"),
  "deploy-plan": delegatingHook(
    "deploy-plan",
    "print the unified deploy plan (or legacy per-environment deploy decision when JIVE_DEPLOY_ENVIRONMENT is set), as jive-abstract-library decides it",
  ),
  "upload-artifacts": delegatingHook("upload-artifacts", "jive-abstract-library's upload-artifacts"),
  deploy: delegatingHook("deploy", "publish the built abstract, its template included, with jive-abstract-library"),
};
