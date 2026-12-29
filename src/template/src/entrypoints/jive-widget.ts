import { Effect, Runtime, pipe } from "effect";
import { BunFileSystem, BunRuntime, BunServices } from "@effect/platform-bun";
import { Cli, loadPackageJson, makeCicdCommandFactory, runLibraryHook } from "jive-abstract-library";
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
      assemble: { runsOn: "ubuntu-latest", requiredSecrets: [] },
    } as const;
  }),
  build: makeCicdCommand("build", "build the package (nothing yet)", function* () {
    yield* Effect.logInfo("Nothing to build yet");
  }),
  audit: makeCicdCommand("audit", "type-check, test, lint and format-check the package, as jive-abstract-library does", function* () {
    yield* runLibraryHook("audit");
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

const cli = Cli.make("jive-widget", { cicd });

BunRuntime.runMain(pipe(Cli.run(cli, { version }), Effect.provide(Cli.terminalLogger), Effect.provide(BunServices.layer)), {
  teardown: (exit, onExit) =>
    Runtime.defaultTeardown(exit, (code) => {
      onExit(code);
      process.exit(code);
    }),
});
