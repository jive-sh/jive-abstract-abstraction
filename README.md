# jive-abstract-abstraction

The [Jive](https://github.com/jive-sh/jive) abstract that abstracts extend. An abstract (`jive-abstract-<kind>`) is
a library that implements the six CI/CD hooks for one kind of package; what this abstract adds to a library is its
**template**, the files `jive create <kind>` makes a new package of that kind from. Its CLI is `jive-abstraction`.

## What an abstract built with it has

- **A sample package at `src/template/`.** It is a real, working package of the abstract's kind, kept in the
  abstract's repository and checked with it (the abstract's audit covers it). The name is fixed, never
  configurable.
- **`jive.abstract.replacements` in its package.json.** This maps literal text in the sample to the input that takes
  its place: `{"example-library": "packageName"}` makes `jive create library` ask for `packageName` (or take
  `--packageName <value>`) and put the answer wherever the sample says `example-library`.
- **Its six plan-driven scripts pointing at this CLI** (`jive:cicd:build:plan`, `jive:cicd:build`, `jive:cicd:audit`,
  `jive:cicd:deploy:plan`, `jive:cicd:upload-artifacts`, `jive:cicd:deploy`), e.g.
  `"jive:cicd:build:plan": "jive-abstraction cicd build-plan"`, plus `"dev": "jive-abstraction dev"`. Migrated
  abstracts omit `jive.cicd` and `jive:cicd:get-config` from `package.json`; `jive-abstraction cicd get-config`
  remains available during transition for unmigrated abstracts.
- **`jive-abstract-library` in its `dependencies`**, since its own CLI is built from that library's exports, and a
  `tsconfig.json` that extends `jive-abstract-library/tsconfig.json`. An abstract without that dependency extends
  `jive-abstract-abstraction/tsconfig.json`, which this package publishes and which says the same.

## What the audit does

Jive's platform inheritance flows down four layers:

`jive-abstract-library` -> `jive-abstract-abstraction` -> `jive-abstract-*` -> consumer implementations.

`jive-abstraction cicd audit` is built on `jive-abstract-library`'s `defineAuditCommand` engine. It validates the
abstract's own `package.json` (including `jive.abstract`, `jive.library.copy` against reserved paths like `template`,
and `"$schema": "./package.schema.json"`) and verifies `package.schema.json` exists and matches this abstract's
generated schema (failing with an actionable error telling the user to run `bun run jive:cicd:build` or `bun run dev` if
missing or stale), delegates to
[jive-abstract-library's audit](https://github.com/jive-sh/jive-abstract-library#the-six-hooks) (type check, local + CI
affected-graph tests, the
[lint](https://github.com/jive-sh/jive-abstract-library#the-shared-lint-and-format-settings) that bans `null`,
`undefined` and every optional form, and format check, on `src/template/` too), and runs the abstract-specific
`template-integrity` phase (`audit:template`, scoped via `AuditPhaseTrigger.OnAffectedFiles` to `package.json` and
`src/template/`) to verify that `src/template/` exists, is non-empty, and matches every literal in
`jive.abstract.replacements` without mutating `dist/`. Pass `--all` (or set `JIVE_AUDIT_FULL=1`) to force a full audit;
`jive-abstraction` forwards it cleanly to the delegated `jive-library` audit. (On platform binary `JIVE_BUILD_TARGET`
legs, it delegates directly to `jive-library cicd audit`'s compiled-binary verification.) **An abstract gets it by
pointing its audit script here**, `"jive:cicd:audit": "jive-abstraction cicd audit"`: a script that runs `tsc` and
`bun test` itself lints nothing, whatever version of this package it installs.

The rules are those of the `jive-abstract-library` this package depends on, whichever version the abstract installs. All
six hooks run that version, found from this package's own folder, so `jive-library` need not be on `PATH`.

**An abstract gives its packages the same audit** by defining its `cicd.audit` command with `defineAuditCommand`
(re-exported directly from `jive-abstract-abstraction` as well as `jive-abstract-library`), registering any
domain-specific `lintExtensions` and `phases` on the shared `AuditContext`, and by publishing a `tsconfig.json` for them
to extend ([how](https://github.com/jive-sh/jive-abstract-library#for-abstracts-extending-this-one)). A new abstract
does both. Its template has to pass that audit as rendered, whatever the inputs: an input that makes a line longer than
160 characters fails the format check, so keep a replaced literal off long lines.

## What the build does

`jive-abstraction cicd build` validates `package.json` (and writes `package.schema.json`), runs jive-abstract-library's
build (`jive-library cicd build`), runs the **template step**, and refreshes `package.schema.json` with this abstract's
full schema (including `jive.abstract` and excluding `template` from `jive.library.copy`) so coding editors validate
abstract manifests in real time:

1. It reads every file under `src/template/`, skipping `node_modules`.
2. It replaces each literal with `<%= input %>` in every file's contents, and with `{input}` in every file and folder
   name, one name at a time. The longer of two literals that start at the same place wins, so `example` can never split
   `example-library`, and a replaced tag is never searched again. A `<%` the sample's contents hold becomes `<%%`, and a
   `{` its names hold becomes `{{`; each renders back unchanged. Names don't use EJS tags because GitHub's artifact
   upload refuses a file name holding `<`, `>` or `:`, and Windows can't unpack one.
3. It fails the build, writing nothing, when a literal appears nowhere, neither in a file nor in a name.
4. It writes each file as `dist/base/template/<path>.ejs`, adds `template` to `dist/base/package.json`'s `files`, and
   records the replacements there as `jive.abstract`, which is where `jive create` reads them. The rest of `jive` stays as
   jive-abstract-library wrote it: the daemons and the commands with Tab completion that an install sets up. The copies of the sample
   that jive-abstract-library's build put in `dist/base/src/template` and `dist/base/dist/template` are removed.

Because the template step writes `template`, `jive.library.copy` can't name it: the build fails, before
jive-abstract-library's build runs, on a `copy` entry at or under `template`, and the generated `package.schema.json`
leaves it out of the paths `copy` offers.

`jive create` renders each file's contents with EJS, escaping nothing because the output is source code, fills in each
name's `{input}` tags, and writes the package
at `packages/<its package.json name>` in the workspace.

The other hooks are jive-abstract-library's, run the same way: `build-plan` validates `package.json` (including
`jive.abstract`) and delegates to `jive-library cicd build-plan` for parallel AoT platform builds, `deploy-plan`
delegates to `jive-library cicd deploy-plan` (emitting a `UnifiedDeployPlan` in plan mode, or the legacy
per-environment `DeployPlan` when `JIVE_DEPLOY_ENVIRONMENT` is set), and `get-config` remains as a transitional
fallback for unmigrated abstracts.

`jive-abstraction build-template` runs only the template step, for an abstract whose own build runs first
(jive-abstract-library's does). Both `build-template` and `buildTemplate()` are target-aware via `JIVE_BUILD_TARGET`:

- When `JIVE_BUILD_TARGET` is a cross-compile-only platform leg (`darwin-arm64`, `darwin-x64`, `linux-arm64`,
  `windows-x64`), `dist/base/` is not built on that leg, so the template step logs a skip message and exits `0`
  without failing.
- When `JIVE_BUILD_TARGET` is unset, `base`, or `linux-x64`, the template step builds `dist/base/template/` and
  records `jive.abstract` in `dist/base/package.json` as normal.

When Jive's reusable pipeline sets `JIVE_CI_STEP_TIMINGS_FILE`, the template step records the `build:template`
sub-step duration via `jive-abstract-library`'s fail-open `withCiStepTiming` helper.

The exports in [`src/index.ts`](src/index.ts) include:

- Abstract-specific helpers: the manifest schema (`PackageJsonSchema`, `AbstractSchema`), the template step, read-only
  template audit, and target helpers (`buildTemplate`, `verifyTemplateSource`, `templateAuditPhase`,
  `BUILD_TARGET_ENV_VAR_NAME`, `CROSS_COMPILE_ONLY_TARGETS`, `isCrossCompileOnlyTarget`), the template format in both
  directions (`encodeTemplate`, `renderTemplate`, `templateInputNames`), and the create code contract below
  (`AbstractCreate`, `CreateInput`, `JiveAccount`, `createInputs`, `ABSTRACT_CREATE_EXPORT`, `readAbstractCreate`),
  which `@jive-sh/jive`'s `create` command imports.
- Inherited platform mechanics re-exported from `jive-abstract-library`: the extensible audit phase runner
  (`defineAuditCommand`, `runAuditSuite`, `resolveAuditContext`, `AuditContext`, `AuditPhase`, `AuditPhaseTrigger`,
  `AuditLintExtension`, `AuditBuildTargetMode`, `BaseAuditMode`), local + CI change detection and affected-test
  selection (`findChangedFiles`, `TestSelection`, `TestSelector`, `AffectedFiles`, `ChangeImpact`, `Git`,
  `PipelineHistory`, `AUDIT_FULL_ENV`, `AUDIT_BASE_ENV`), manifest/schema helpers (`buildPackageManifest`,
  `auditPackageManifest`, `writePackageSchema`, `verifyPackageSchema`), CI/CD CLI helpers (`makeCicdCommandFactory`,
  `runLibraryHook`, `runLibraryHookWithEnv`, `Cli`), step timing (`withCiStepTiming`, `recordCiStepTiming`), and
  platform utilities (`OSPlatform`).

## Create code

An abstract can supply code for `jive create` beyond its template, as an `AbstractCreate`
([`src/internal/public/create.ts`](src/internal/public/create.ts)) its package entrypoint (`src/index.ts`, the
package's `"."` export) exports as `abstractCreate` (`ABSTRACT_CREATE_EXPORT`). `jive create` stays jive's command:
jive asks for every input, checks every `--<input>` flag, renders the template and then calls the hook, so an abstract
gets no command of its own. The code holds two parts:

- **`inputs`**, each a `CreateInput.FreeText()` or a `CreateInput.Choice({ options })`. For a published version, a
  choice's `options` is computed when jive-daemon loads that version and kept in its create cache until the next;
  for a workspace build, `jive create` computes it each time. jive lists the
  options to pick from, and a `--<input>` flag must name one of them exactly. An input named both here and in
  `jive.abstract.replacements` is asked for this way. An input named only here is asked for too, and reaches only the
  hook. A replacement's input not named here is free text.
- **`afterTemplate({ inputs, packageDirectory })`**, the post-template hook. It runs once jive has written the rendered
  template to the new package's folder, with every input's value, and can add or change files there (a `LICENSE` from
  a license choice). jive shows its failure and leaves the written folder in place. It runs with Effect's `FileSystem`
  and `Path`, and with `JiveAccount`, whose one method, `createOrganization({ name, hosting })`, creates a Jive
  organization as the person running `jive create`, with a server Jive manages (`managed`) or one the person runs
  (`selfHosted`, whose address and admin key jive reads from `CONVEX_SELF_HOSTED_URL` and
  `CONVEX_SELF_HOSTED_ADMIN_KEY`). jive makes the call: it never hands the hook the person's session or that key.

```ts
// src/index.ts
export const abstractCreate = {
  inputs: { license: CreateInput.Choice({ *options() { return ["MIT", "Apache-2.0"]; } }) },
  *afterTemplate({ inputs, packageDirectory }) { /* write LICENSE from Record.get(inputs, "license") */ },
} satisfies AbstractCreate;
```

`jive create` imports the entrypoint from the same place it takes the template: the workspace's build in
`packages/<abstract>/dist/base`, whose imports resolve to the checkout's `node_modules`, or else npm's latest version,
unpacked into a folder of its own under `~/.jive/abstracts` with its dependencies installed (`bun install --production
--ignore-scripts`, so no install script runs) and removed when the command ends. The code runs in jive's process, with
the permissions of the person running jive. An abstract without `src/index.ts` exports no entrypoint, so it has no
create code and nothing is imported or installed. `readAbstractCreate` is how jive reads the export: none when there
is none, and a failure naming the field when it is not an `AbstractCreate` (only that each hook and `options` is a
function can be checked before it runs).

`createInputs` gives the inputs `jive create` asks for, in order: the replacements' inputs first, then those only the
create code names.

## This abstract's own template

`src/template/` is a sample abstract, `jive-abstract-widget`, with the CLI `jive-widget` and its own sample widget
package. The one replacement, `"widget": "kind"`, runs through all of it, so `jive create abstraction --kind gizmo`
writes `jive-abstract-gizmo` with the CLI `jive-gizmo`, whose own template makes `example-gizmo` packages. The sample's
`build` hook validates `package.json` and writes `package.schema.json` via `buildPackageManifest`, its `audit` hook
validates `package.json` and `package.schema.json` via `auditPackageManifest` before running jive-abstract-library's
audit, and its `dev` command runs `runDevServer` to keep `package.schema.json` updated while editing. Its `build-plan`
validates the package manifest and plans a single `base` task, its unified `deploy-plan` prints
`{"tasks":[],"ordering":"sequential"}`, and its other hooks do nothing yet, so a new abstract's pipeline runs green
until its author fills them in.

A new version of this package changes the sample's `package.json` too, which names this package's version and the
`jive-abstract-library` it depends on; a test compares them.

## The cycle with jive-abstract-library, and its lag

This package is a library built with `jive-abstract-library`, and `jive-abstract-library` extends this package
(Alex, 2026-11-18). Each repository's pipeline has only its own source, so each installs the other's last published
version:

- This package depends on `jive-abstract-library` (pinned) and runs that version's `jive-library` CLI for every hook.
- `jive-abstract-library` builds itself from source, then runs `jive-abstraction build-template` from its
  devDependency on this package.

Imports go one way only: this package's `jive-abstraction` binary bundles the `jive-abstract-library` it depends on,
and `jive-library` only runs `jive-abstraction` as a separate process, so `bun build --compile` sees no cycle. The cost
is one release of lag each way. A change to the template step reaches `jive-abstract-library`'s build only once this
package publishes and `jive-abstract-library` bumps its devDependency. A change to the library's build or a new lint rule
reaches abstracts built with this one only once this package bumps its `jive-abstract-library` dependency.

The first release had to go in this order: this package 0.1.0 is built with `jive-abstract-library` 0.14.5, which was
already on npm. `jive-abstract-library` cannot even install until this package is published.

## Known gaps

- **The library build's local install has no template.** jive-abstract-library 0.19.0's build ends by packing
  `dist/base` and installing it into the package's own `node_modules`, and that happens before the template step runs,
  so that local copy lacks `template/`. The published package, packed again at deploy, has it. Closing this needs
  jive-abstract-library to export its build so the template step can run before the pack.
- **Binary files in a sample** are read and written as UTF-8 text.

## Developing

```sh
bun install
bun run jive:cicd:build   # jive-abstract-library's build, template step into dist/base/template, and package.schema.json
bun run jive:cicd:audit   # manifest + package.schema.json check, type check, tests, lint and format check
```

Run tests and builds on a person's machine with `HOME` set to a scratch folder inside the package (`.scratch/` is
gitignored).

`src/internal/commands/created-abstract.test.ts` creates an abstract from `src/template/` and runs the real build and
audit in it and in a package of its kind.
