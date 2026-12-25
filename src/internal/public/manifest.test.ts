import { describe, expect, test } from "bun:test";
import { Schema } from "effect";
import { AbstractSchema } from "./manifest";

const decode = Schema.decodeUnknownSync(AbstractSchema);

describe("jive.abstract.replacements", () => {
  test("accepts literals that sit within one file or folder name, and none at all", () => {
    const abstract = { replacements: { "example-widget": "packageName", "Widget Inc.": "title" } };
    expect(decode(abstract)).toEqual(abstract);
    expect(decode({ replacements: {} })).toEqual({ replacements: {} });
  });

  test("refuses literals that are empty or hold a slash, naming each", () => {
    expect(() => decode({ replacements: { "": "empty", widget: "kind", "src/widget": "path" } })).toThrow(
      'replacement literals must be non-empty and contain no "/" (a literal is matched within one file or folder name): "", "src/widget"',
    );
  });

  test("refuses an input name that can't be a --<input> flag", () => {
    expect(() => decode({ replacements: { widget: "widget-kind" } })).toThrow();
  });
});
