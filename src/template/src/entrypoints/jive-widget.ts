import { Effect, Layer, Option, Runtime, pipe } from "effect";
import { BunFileSystem, BunRuntime, BunServices } from "@effect/platform-bun";
import {
  AuditBuildTargetMode,
  BaseAuditMode,
  Cli,
  buildPackageManifest,
  defineAuditCommand,
  loadPackageJson,
  makeCicdCommandFactory,
  packageRootDir,
  runDevServer,
} from "jive-abstract-library";
import { name as PACKAGE_NAME, version } from "../../package.json";
import { PackageJsonSchema } from "../index";

const { makeCicdCommand, makeBuildPlanCommand, makePipelineCommand, makeDeployCommand, makeUnifiedDeployPlanCommand } = makeCicdCommandFactory(
  BunFileSystem.layer,
  { abstraction: PACKAGE_NAME },
);

/** The six hooks Jive's reusable pipeline calls on a widget package, by the names `CICD_API.md` gives them. */
const cicd = {
  "build-plan": makeBuildPlanCommand("build-plan", "validate package.json and print this package's CI/CD build plan as JSON", function* () {
    yield* loadPackageJson(PackageJsonSchema);
    return {
      tasks: [{ id: "base", runsOn: "ubuntu-latest", requiredSecrets: [] }],
      ordering: "parallel",
    } as const;
  }),
  build: makeCicdCommand("build", "validate package.json and write package.schema.json", function* () {
    yield* buildPackageManifest({
      rootDir: yield* packageRootDir,
      schema: PackageJsonSchema,
      maybeJsonSchema: Option.none(),
    });
  }),
  audit: defineAuditCommand({
    abstraction: PACKAGE_NAME,
    description: "validate package.json and package.schema.json, then run jive-abstract-library's audit",
    layer: Layer.empty,
    maybeManifest: Option.some({
      schema: PackageJsonSchema,
      maybeJsonSchema: Option.none(),
      validate: () => Effect.void,
    }),
    globalInputMatchers: [],
    lintExtensions: [],
    phases: [],
    buildTargetMode: AuditBuildTargetMode.LibraryDefault(),
    baseAuditMode: BaseAuditMode.DelegateToLibraryCli(),
  }),
  "deploy-plan": makeUnifiedDeployPlanCommand("deploy-plan", "print this package's unified deploy plan as JSON (nothing yet)", function* () {
    return { tasks: [], ordering: "sequential" } as const;
  }),
  "upload-artifacts": makePipelineCommand("upload-artifacts", "upload the build's artifacts (nothing yet)", function* (context) {
    yield* Effect.logInfo(`Nothing to upload for ${context.repository.owner}/${context.repository.name}`);
  }),
  deploy: makeDeployCommand("deploy", "deploy the package (nothing yet)", function* ({ environment }) {
    yield* Effect.logInfo(`Nothing to deploy to ${environment}`);
  }),
};

const cli = Cli.make("jive-widget", {
  cicd,
  dev: Cli.command({
    description: "watch this package and keep its generated package.schema.json current while you work",
    flags: {},
    *run() {
      yield* Effect.promise(() => runDevServer({ genPackageJsonSchema: Effect.succeed(PackageJsonSchema), maybeWatchPaths: Option.none() }));
    },
  }),
});

BunRuntime.runMain(pipe(Cli.run(cli, { version }), Effect.provide(Cli.terminalLogger), Effect.provide(BunServices.layer)), {
  teardown: (exit, onExit) =>
    Runtime.defaultTeardown(exit, (code) => {
      onExit(code);
      process.exit(code);
    }),
});
