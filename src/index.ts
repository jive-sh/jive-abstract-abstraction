/**
 * The public surface of jive-abstract-abstraction, the abstract that abstracts extend.
 *
 * Inheritance chain: `jive-abstract-library` -> `jive-abstract-abstraction` -> `jive-abstract-*` -> implementations.
 *
 * What lives here:
 * - Abstract-specific surface: the shape of an abstract's package.json (`jive.abstract` beside jive-abstract-library's
 *   blocks), the template build and read-only template audit (`buildTemplate`, `verifyTemplateSource`,
 *   `templateAuditPhase`), the template format in both directions (`encodeTemplate`, `renderTemplate`,
 *   `templateInputNames`), the published manifest create reads (`PublishedAbstractManifest`), and the code an abstract
 *   supplies for `jive create` (`AbstractCreate`, `CreateInput`, `JiveAccount`, `createInputs`, `readAbstractCreate`).
 * - Inherited platform mechanics re-exported from `jive-abstract-library`: the extensible audit phase runner
 *   (`defineAuditCommand`, `runAuditSuite`, `resolveAuditContext`, `AuditContext`, `AuditPhase`, `AuditPhaseTrigger`,
 *   `AuditLintExtension`, `AuditBuildTargetMode`, `BaseAuditMode`), local + CI change-detection and affected-test
 *   selection (`findChangedFiles`, `TestSelection`, `TestSelector`, `AffectedFiles`, `ChangeImpact`, `Git`,
 *   `PipelineHistory`, `AUDIT_FULL_ENV`, `AUDIT_BASE_ENV`), manifest/schema validation (`buildPackageManifest`,
 *   `auditPackageManifest`, `writePackageSchema`, `verifyPackageSchema`), CI/CD CLI factories (`makeCicdCommandFactory`,
 *   `runLibraryHook`, `Cli`), step timing (`withCiStepTiming`), and platform utilities (`OSPlatform`).
 */

export {
  ABSTRACT_CREATE_EXPORT,
  CreateInput,
  JiveAccount,
  createInputs,
  readAbstractCreate,
  type AbstractCreate,
  type AfterTemplateInput,
  type IJiveAccount,
  type NamedCreateInput,
  type OrganizationHosting,
} from "./internal/public/create";

export {
  AbstractSchema,
  PackageJsonSchema,
  PublishedAbstractManifest,
  TEMPLATE_DIRECTORY,
  TEMPLATE_FILE_SUFFIX,
  TEMPLATE_SOURCE_DIRECTORY,
  genPackageJsonSchema,
  type AbstractConfig,
  type PackageJson,
} from "./internal/public/manifest";

export { templateAuditPhase, verifyTemplateSource } from "./internal/public/template-audit";

export { BUILD_TARGET_ENV_VAR_NAME, CROSS_COMPILE_ONLY_TARGETS, buildTemplate, isCrossCompileOnlyTarget } from "./internal/public/template-build";

export { encodeTemplate, renderTemplate, templateInputNames, type EncodedTemplate, type TemplateFile } from "./internal/public/template-format";

export {
  AUDIT_BASE_ENV,
  AUDIT_FULL_ENV,
  AffectedFiles,
  AuditBuildTargetMode,
  AuditPhaseTrigger,
  BaseAuditMode,
  CI_STEP_TIMINGS_ENV,
  ChangeImpact,
  ChangedFiles,
  ChangesSince,
  Cli,
  DELEGATED_AUDIT_ENV,
  DependencyDiffResult,
  EVERY_TEST_INPUT,
  GLOBAL_TOOLCHAIN_PACKAGES,
  Git,
  GitHubActionsPipelineHistoryImpl,
  GitImpl,
  LastPassedRun,
  LocalBaseCommit,
  OSPlatform,
  OSPlatformImpl,
  PACKAGE_JSON_DEPENDENCY_FIELDS,
  PACKAGE_JSON_METADATA_FIELDS,
  PACKAGE_SCHEMA_FILE,
  PACKAGE_SCHEMA_REF,
  PipelineHistory,
  SPAWN_PROCESS_DEFAULTS,
  TEST_FILE,
  TestSelection,
  TestSelectionImpl,
  TestSelector,
  auditPackageManifest,
  barePackageName,
  buildPackageManifest,
  currentEnvironment,
  defineAuditCommand,
  diffBunLock,
  diffPackageJson,
  expandTypePackageNames,
  findChangedFiles,
  isFullAuditRequested,
  isGlobalToolchainPackage,
  isPlatformTarget,
  loadPackageJson,
  loadPackageJsonIn,
  makeCicdCommandFactory,
  makeJivePackageJsonSchema,
  packageRootDir,
  recordCiStepTiming,
  renderPackageSchema,
  resolveAuditContext,
  runAuditSuite,
  runDevServer,
  runLibraryHook,
  runLibraryHookWithEnv,
  verifyPackageSchema,
  verifyPlatformArtifact,
  withCiStepTiming,
  writePackageSchema,
  type AuditCommand,
  type AuditCommandFlags,
  type AuditContext,
  type AuditLintExtension,
  type AuditManifestConfig,
  type AuditPhase,
  type CiStepOutcome,
  type CiStepTiming,
  type CicdCommand,
  type CicdCommandFactory,
  type CicdCommandFactoryOptions,
  type DefineAuditCommandInput,
  type DevServerConfig,
  type IGit,
  type IOSPlatform,
  type IPipelineHistory,
  type ITestSelection,
  type LibraryHook,
  type LoadPackageJsonInput,
  type PackageJsonSchemaGenerator,
  type PackageJsonSchemaInput,
  type PackageJsonSchemaSource,
  type PackageManifestCheckInput,
  type PackageManifestValidator,
  type PipelineContext,
  type ProcessResult,
  type ProcessStdio,
  type Remote,
  type RunAuditInput,
  type SpawnProcessInput,
  type SpawnProcessSettings,
} from "jive-abstract-library";
