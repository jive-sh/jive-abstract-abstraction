import { Context, Data, Effect, FileSystem, Option, Path, Result, Schema, SchemaIssue } from "effect";
import { INPUT_NAME_PATTERN } from "./manifest";
import { templateInputNames } from "./template-format";

/**
 * What an abstract adds to `jive create` beyond its template: inputs that are a choice rather than free text, inputs
 * the template doesn't use, and a hook that runs once the template is rendered. jive owns the command: it asks for
 * every input, checks every `--<input>` flag, renders the template and then calls the hook. An abstract supplies only
 * the values below, never a command of its own, as the export `ABSTRACT_CREATE_EXPORT` names of its package's
 * entrypoint, which `jive create` imports. What a hook does on Jive it asks jive to do (`JiveAccount`).
 */

const INPUT_NAME = new RegExp(`^${INPUT_NAME_PATTERN}$`);

/** The export of an abstract's package entrypoint (`"."`) that holds its `AbstractCreate`. */
export const ABSTRACT_CREATE_EXPORT = "abstractCreate";

/** How jive gets one input's value. */
export type CreateInput = Data.TaggedEnum<{
  /** Any text, typed when jive asks or given as `--<input> <value>`. */
  FreeText: {};
  /**
   * One of the options `options` returns. For a published version, jive-daemon computes them when it loads that version
   * and keeps them in its create cache until the next one; for a workspace build, `jive create` computes them each time.
   */
  Choice: { readonly options: () => Effect.fn.Return<ReadonlyArray<string>, string> };
}>;
export const CreateInput = Data.taggedEnum<CreateInput>();

/** What the post-template hook is given. */
export interface AfterTemplateInput {
  /** Every input's value, by input name, as jive collected them: each choice is one of the options its list offered. */
  readonly inputs: { readonly [inputName: string]: string };
  /** The absolute path of the new package's folder, which already holds the rendered template. */
  readonly packageDirectory: string;
}

/** Who runs an organization's Convex server: Jive, or the person creating it. */
export type OrganizationHosting = "managed" | "selfHosted";

/**
 * What a hook may do on Jive as the person running `jive create`. jive does it: a hook is never given the person's
 * session or any key.
 */
export interface IJiveAccount {
  /**
   * Creates the Jive organization `name` and its Convex server (`organizations:create` on `@jive-sh/server`), and
   * answers with the server's address. For `selfHosted`, jive reads the address and admin key of the server the person
   * runs from `CONVEX_SELF_HOSTED_URL` and `CONVEX_SELF_HOSTED_ADMIN_KEY`, the variables the `convex` CLI reads.
   */
  createOrganization(organization: { readonly name: string; readonly hosting: OrganizationHosting }): Effect.fn.Return<{ readonly url: string }, string>;
}

/** jive and an abstract's create code each have their own copy of this package; the key makes both copies name one service. */
export class JiveAccount extends Context.Service<JiveAccount, IJiveAccount>()("jive-abstract-abstraction/JiveAccount") {}

/** The code an abstract supplies for `jive create`. An abstract that supplies none gets free-text inputs and no hook. */
export interface AbstractCreate {
  /**
   * Inputs this code says how to get. An input named here and in `jive.abstract.replacements` is asked for this way;
   * one named only here is asked for too and reaches only the hook. A replacement's input not named here is free text.
   */
  readonly inputs: { readonly [inputName: string]: CreateInput };
  /**
   * Runs after jive has written the rendered template to `packageDirectory`, with the inputs it was rendered with, to
   * add or change files there or create what the package is for on Jive. A failure is shown to the person running
   * `jive create`.
   */
  afterTemplate(input: AfterTemplateInput): Effect.fn.Return<void, string, FileSystem.FileSystem | Path.Path | JiveAccount>;
}

/** One input `jive create` asks for, and how. */
export interface NamedCreateInput {
  readonly name: string;
  readonly input: CreateInput;
}

/**
 * Every input `jive create` asks for, in order: the replacements' inputs in the order they first name them, then the
 * ones only `declared` names, in its order. Each is free text unless `declared` says otherwise. Fails on a declared
 * name that can't be a `--<input>` flag.
 */
export function createInputs(input: {
  readonly replacements: { readonly [literal: string]: string };
  readonly declared: { readonly [inputName: string]: CreateInput };
}): Result.Result<ReadonlyArray<NamedCreateInput>, string> {
  const badNames = Object.keys(input.declared).filter((name) => !INPUT_NAME.test(name));
  if (badNames.length > 0) {
    return Result.fail(`${badNames.map((name) => JSON.stringify(name)).join(", ")}: an input name is letters, digits, _ and $, not starting with a digit`);
  }
  const names = [...new Set([...templateInputNames(input.replacements), ...Object.keys(input.declared)])];
  const declared = new Map(Object.entries(input.declared));
  return Result.succeed(names.map((name) => {
    // A Map, so an input named like an Object.prototype member (`toString`) is never read from the prototype.
    const maybeDeclared = declared.get(name);
    return { name, input: maybeDeclared === undefined ? CreateInput.FreeText() : maybeDeclared };
  }));
}

/** A function's parameters and what it returns can't be checked before it runs, so a schema checks only that it is one. */
function functionSchema<F>(expected: string) {
  return Schema.declare((value: unknown): value is F => typeof value === "function", { expected });
}

const AbstractCreateExport = Schema.Struct({
  inputs: Schema.Record(Schema.String, Schema.Union([
    Schema.TaggedStruct("FreeText", {}),
    Schema.TaggedStruct("Choice", { options: functionSchema<Extract<CreateInput, { readonly _tag: "Choice" }>["options"]>("a generator function returning the options") }),
  ])),
  afterTemplate: functionSchema<AbstractCreate["afterTemplate"]>("a generator function, the post-template hook"),
});
const isAbstractCreate = Schema.is(AbstractCreateExport);
const formatSchemaError = SchemaIssue.makeFormatterDefault();

/**
 * The create code an abstract's imported entrypoint exports as `ABSTRACT_CREATE_EXPORT`: none when it exports none,
 * and a failure saying what is wrong when the export is not an `AbstractCreate`.
 */
export function readAbstractCreate(entrypoint: { readonly [exportName: string]: unknown }): Result.Result<Option.Option<AbstractCreate>, string> {
  if (!Object.hasOwn(entrypoint, ABSTRACT_CREATE_EXPORT)) return Result.succeed(Option.none());
  const exported = entrypoint[ABSTRACT_CREATE_EXPORT];
  // The export itself, not a decoded copy, so its hook still reaches the rest of the object through `this`.
  if (isAbstractCreate(exported)) return Result.succeed(Option.some(exported));
  const decoded = Schema.decodeUnknownResult(AbstractCreateExport)(exported);
  const problems = Result.isFailure(decoded) ? `:\n${formatSchemaError(decoded.failure.issue)}` : "";
  return Result.fail(`its ${ABSTRACT_CREATE_EXPORT} export is not an AbstractCreate${problems}`);
}
