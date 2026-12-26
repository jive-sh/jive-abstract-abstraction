import { describe, expect, test } from "bun:test";
import { Effect, FileSystem, Option, Path, Record, Result, Schema, pipe } from "effect";
import { ABSTRACT_CREATE_EXPORT, CreateInput, JiveAccount, createInputs, readAbstractCreate, type AbstractCreate } from "./create";

/** An abstract's create code as an author writes it: a license choice only the hook uses, and a hook writing LICENSE. */
const licensed = {
  inputs: {
    license: CreateInput.Choice({
      *options() {
        return ["MIT", "Apache-2.0"];
      },
    }),
    holder: CreateInput.FreeText(),
  },
  *afterTemplate() {},
} satisfies AbstractCreate;

describe("createInputs", () => {
  test("asks for the replacements' inputs as free text, in the order the replacements first name them", () => {
    expect(createInputs({ replacements: { "example-widget": "packageName", Widgets: "title", widget: "packageName" }, declared: {} })).toEqual(
      Result.succeed([
        { name: "packageName", input: CreateInput.FreeText() },
        { name: "title", input: CreateInput.FreeText() },
      ]),
    );
  });

  test("asks for a replacement's input the way the create code declares it, and the inputs only it declares after them", () => {
    const result = createInputs({ replacements: { "example-widget": "packageName", MIT: "license" }, declared: licensed.inputs });
    expect(Result.isSuccess(result) && result.success.map(({ name, input }) => ({ name, kind: input._tag }))).toEqual([
      { name: "packageName", kind: "FreeText" },
      { name: "license", kind: "Choice" },
      { name: "holder", kind: "FreeText" },
    ]);
  });

  test("hands back the choice's own options, computed when they are asked for", async () => {
    let computed = 0;
    const declared = {
      license: CreateInput.Choice({
        *options() {
          computed++;
          return ["MIT"];
        },
      }),
    };
    const result = createInputs({ replacements: {}, declared });
    expect(computed).toBe(0);
    const choices = Result.getOrThrow(result).flatMap(({ input }) => (input._tag === "Choice" ? [input] : []));
    expect(await Effect.runPromise(Effect.forEach(choices, (choice) => Effect.gen(() => choice.options())))).toEqual([["MIT"]]);
    expect(computed).toBe(1);
  });

  test("reads a replacement input named like an Object.prototype member as free text, not from the prototype", () => {
    expect(createInputs({ replacements: { "example-widget": "toString" }, declared: {} })).toEqual(
      Result.succeed([{ name: "toString", input: CreateInput.FreeText() }]),
    );
  });

  test("refuses a declared input name that can't be a --<input> flag", () => {
    expect(createInputs({ replacements: {}, declared: { "license-id": CreateInput.FreeText(), "2fa": CreateInput.FreeText() } })).toEqual(
      Result.fail('"license-id", "2fa": an input name is letters, digits, _ and $, not starting with a digit'),
    );
  });
});

describe("readAbstractCreate", () => {
  test("reads the create code an entrypoint exports as abstractCreate, as that same object", () => {
    const result = readAbstractCreate({ [ABSTRACT_CREATE_EXPORT]: licensed, buildTemplate: () => {} });
    expect(Result.isSuccess(result) && Option.isSome(result.success) && result.success.value).toBe(licensed);
  });

  test("reads none from an entrypoint that exports no create code", () => {
    expect(readAbstractCreate({ buildTemplate: () => {} })).toEqual(Result.succeed(Option.none()));
  });

  test("refuses an export that holds null, which is not the same as no export", () => {
    const exported = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Unknown))("null");
    expect(readAbstractCreate({ [ABSTRACT_CREATE_EXPORT]: exported })).toEqual(
      Result.fail("its abstractCreate export is not an AbstractCreate:\nExpected object"),
    );
  });

  const malformed = [
    { name: "a hook that is not a function", value: { inputs: {}, afterTemplate: "LICENSE" }, problem: "afterTemplate" },
    { name: "no hook", value: { inputs: {} }, problem: "afterTemplate" },
    {
      name: "a choice whose options are a list, not a function",
      value: { inputs: { license: { _tag: "Choice", options: ["MIT"] } }, *afterTemplate() {} },
      problem: "options",
    },
    { name: "an input of no known kind", value: { inputs: { license: { _tag: "Number" } }, *afterTemplate() {} }, problem: "license" },
    { name: "a value that is no object", value: "MIT", problem: "Expected object" },
  ];
  test.each(malformed)("refuses an abstractCreate export with $name, naming what is wrong", ({ value, problem }) => {
    const result = readAbstractCreate({ [ABSTRACT_CREATE_EXPORT]: value });
    expect(Result.isFailure(result) && result.failure).toStartWith("its abstractCreate export is not an AbstractCreate:\n");
    expect(Result.isFailure(result) && result.failure).toContain(problem);
  });
});

describe("JiveAccount", () => {
  /** An organization's create code as its abstract writes it: its hook creates the organization it was asked for. */
  const organizationCreate = {
    inputs: {
      hosting: CreateInput.Choice({
        *options() {
          return ["managed", "self-hosted"];
        },
      }),
    },
    *afterTemplate({ inputs }) {
      const account = yield* JiveAccount;
      const name = yield* Effect.fromOption(Record.get(inputs, "organization"), () => "organization is not given");
      yield* account.createOrganization({ name, hosting: Option.contains(Record.get(inputs, "hosting"), "managed") ? "managed" : "selfHosted" });
    },
  } satisfies AbstractCreate;

  test("a hook creates an organization through the account jive provides, with what it asked for", async () => {
    const asked: Array<{ readonly name: string; readonly hosting: "managed" | "selfHosted" }> = [];
    await Effect.runPromise(
      pipe(
        Effect.gen(() => organizationCreate.afterTemplate({ inputs: { organization: "acme", hosting: "self-hosted" }, packageDirectory: "/nowhere" })),
        Effect.provideService(JiveAccount, {
          *createOrganization(organization) {
            asked.push(organization);
            return { url: "http://127.0.0.1:3210" };
          },
        }),
        Effect.provide(Path.layer),
        Effect.provide(FileSystem.layerNoop({})),
      ),
    );
    expect(asked).toEqual([{ name: "acme", hosting: "selfHosted" }]);
  });

  test("is one service for every copy of this package, since jive and an abstract's create code each bundle their own", () => {
    expect(JiveAccount.key).toBe("jive-abstract-abstraction/JiveAccount");
  });
});
