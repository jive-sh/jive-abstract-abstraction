import { describe, expect, test } from "bun:test";
import { Effect, Result } from "effect";
import { encodeTemplate, renderTemplate, templateInputNames } from "./template-format";

describe("encodeTemplate", () => {
  test("replaces the longer of two overlapping literals whole, so the shorter one never splits it", () => {
    const encoded = encodeTemplate({
      files: [{ path: "README.md", contents: "jive-abstract-widget ships jive-widget for widget packages" }],
      replacements: { widget: "kind", "jive-abstract-widget": "packageName" },
    });
    expect(encoded).toEqual({
      files: [{ path: "README.md.ejs", contents: "<%= packageName %> ships jive-<%= kind %> for <%= kind %> packages" }],
      literalsNeverFound: [],
    });
  });

  test("replaces the longer literal where two start at the same place", () => {
    const { files } = encodeTemplate({
      files: [{ path: "a.md", contents: "example-library is an example" }],
      replacements: { example: "word", "example-library": "packageName" },
    });
    expect(files).toEqual([{ path: "a.md.ejs", contents: "<%= packageName %> is an <%= word %>" }]);
  });

  test("never searches the tag a literal became for another literal", () => {
    const { files } = encodeTemplate({
      files: [{ path: "a.txt", contents: "my-lib" }],
      replacements: { "my-lib": "packageName", Name: "displayName", ckage: "other" },
    });
    expect(files).toEqual([{ path: "a.txt.ejs", contents: "<%= packageName %>" }]);
  });

  test("replaces literals in file and folder names with {input}, each name on its own, and names every file .ejs", () => {
    const { files } = encodeTemplate({
      files: [
        { path: "src/entrypoints/jive-widget.ts", contents: "" },
        { path: "widget/widget.md", contents: "" },
      ],
      replacements: { widget: "kind" },
    });
    expect(files.map((file) => file.path)).toEqual(["src/entrypoints/jive-{kind}.ts.ejs", "{kind}/{kind}.md.ejs"]);
  });

  test("writes no name GitHub's artifact upload or Windows refuses, whatever the sample's names hold", () => {
    const { files } = encodeTemplate({
      files: [{ path: "src/[slug]/{widget}-widget.ts", contents: "" }],
      replacements: { widget: "kind" },
    });
    const paths = files.map((file) => file.path);
    expect(paths).toEqual(["src/[slug]/{{{kind}}-{kind}.ts.ejs"]);
    expect(paths.join("\n")).not.toMatch(/[<>:"|*?]/);
  });

  test("escapes a { in the sample's names, so rendering gives it back unchanged", () => {
    const { files } = encodeTemplate({ files: [{ path: "{widget}/{{a}.ts", contents: "" }], replacements: { widget: "kind" } });
    expect(files.map((file) => file.path)).toEqual(["{{{kind}}/{{{{a}.ts.ejs"]);
    const rendered = Effect.runSync(renderTemplate({ files, inputs: { kind: "gizmo" } }));
    expect(rendered.map((file) => file.path)).toEqual(["{gizmo}/{{a}.ts"]);
  });

  test("replaces a literal that is itself an opening delimiter, instead of escaping it", () => {
    const encoded = encodeTemplate({
      files: [{ path: "{a.ts", contents: "{ <% %>" }],
      replacements: { "{": "brace", "<%": "open" },
    });
    expect(encoded).toEqual({ files: [{ path: "{brace}a.ts.ejs", contents: "<%= brace %> <%= open %> %>" }], literalsNeverFound: [] });
  });

  test("finds a literal that appears only in a name, and one that appears only in contents", () => {
    const { literalsNeverFound } = encodeTemplate({
      files: [{ path: "widget.md", contents: "gadget gadget" }],
      replacements: { widget: "kind", gadget: "other" },
    });
    expect(literalsNeverFound).toEqual([]);
  });

  test("reports each literal found in no contents and no name", () => {
    const { literalsNeverFound } = encodeTemplate({
      files: [{ path: "widget.md", contents: "nothing here" }],
      replacements: { widget: "kind", gadget: "other", sprocket: "third" },
    });
    expect(literalsNeverFound).toEqual(["sprocket", "gadget"]);
  });

  test("escapes the sample's own EJS delimiters, so rendering gives them back unchanged", () => {
    const contents = 'const t = "<%= keep %>"; // example-library';
    const { files } = encodeTemplate({ files: [{ path: "x.ts", contents }], replacements: { "example-library": "packageName" } });
    expect(files).toEqual([{ path: "x.ts.ejs", contents: 'const t = "<%%= keep %>"; // <%= packageName %>' }]);
    const rendered = Effect.runSync(renderTemplate({ files, inputs: { packageName: "my-lib" } }));
    expect(rendered).toEqual([{ path: "x.ts", contents: 'const t = "<%= keep %>"; // my-lib' }]);
  });
});

describe("renderTemplate", () => {
  const render = (input: { readonly path: string; readonly contents: string; readonly inputs: { readonly [name: string]: string } }) =>
    Effect.runSync(Effect.result(renderTemplate({ files: [{ path: input.path, contents: input.contents }], inputs: input.inputs })));

  test("renders names and contents with the inputs, escaping nothing", () => {
    const rendered = render({
      path: "src/{kind}.ts.ejs",
      contents: 'export const name = "<%= packageName %>";',
      inputs: { kind: "agentic-workflow", packageName: "@scope/it's & <here>" },
    });
    expect(rendered).toEqual(Result.succeed([{ path: "src/agentic-workflow.ts", contents: `export const name = "@scope/it's & <here>";` }]));
  });

  test("renders an input named like a built-in, and an empty one in contents, as the value given", () => {
    const rendered = render({ path: "{toString}.ts.ejs", contents: "<%= toString %><%= process %>|", inputs: { toString: "gizmo", process: "" } });
    expect(rendered).toEqual(Result.succeed([{ path: "gizmo.ts", contents: "gizmo|" }]));
  });

  const failures: ReadonlyArray<{
    readonly name: string;
    readonly path: string;
    readonly inputs: { readonly [name: string]: string };
    readonly message: string;
  }> = [
    { name: "a file without .ejs", path: "a.ts", inputs: {}, message: "a.ts is not a template file: every file of a built template ends in .ejs" },
    { name: "a missing input", path: "{kind}.ts.ejs", inputs: {}, message: "Cannot render the name {kind}.ts.ejs: the input kind is not given" },
    {
      name: "a missing input named like a built-in",
      path: "{toString}.ts.ejs",
      inputs: {},
      message: "Cannot render the name {toString}.ts.ejs: the input toString is not given",
    },
    {
      name: "a { that starts no tag",
      path: "{-a.ts.ejs",
      inputs: {},
      message: 'Cannot render the name {-a.ts.ejs: a "{" starts no {input} tag (a "{" in the name itself is written "{{")',
    },
    {
      name: "two problems in one name, naming both",
      path: "{-{kind}.ts.ejs",
      inputs: {},
      message: 'Cannot render the name {-{kind}.ts.ejs: a "{" starts no {input} tag (a "{" in the name itself is written "{{"); the input kind is not given',
    },
    {
      name: "a name that leaves the package",
      path: "{kind}/a.ts.ejs",
      inputs: { kind: ".." },
      message: '{kind}/a.ts.ejs renders to the name "..", which is not one file or folder name',
    },
    {
      name: "a name holding a slash",
      path: "{kind}.ts.ejs",
      inputs: { kind: "a/b" },
      message: '{kind}.ts.ejs renders to the name "a/b.ts", which is not one file or folder name',
    },
    {
      name: "an empty name",
      path: "{kind}/a.ts.ejs",
      inputs: { kind: "" },
      message: '{kind}/a.ts.ejs renders to the name "", which is not one file or folder name',
    },
  ];
  test.each(failures)("fails for $name", ({ path, inputs, message }) => {
    expect(render({ path, contents: "", inputs })).toEqual(Result.fail(message));
  });

  test("fails when an input its contents use is missing", () => {
    const rendered = render({ path: "a.ts.ejs", contents: "<%= kind %> and <%= kind %>", inputs: {} });
    expect(rendered).toEqual(Result.fail("Cannot render a.ts.ejs: the input kind is not given"));
  });

  test("fails when the missing input is named like a built-in, instead of rendering the built-in", () => {
    const rendered = render({ path: "a.ts.ejs", contents: "<%= toString %> <%= process %> <%= kind %> <%%= name %>", inputs: { kind: "gizmo" } });
    expect(rendered).toEqual(Result.fail("Cannot render a.ts.ejs: the input toString is not given; the input process is not given"));
  });
});

test("templateInputNames lists each input once, in the order the replacements first name it", () => {
  expect(templateInputNames({ "jive-abstract-widget": "packageName", widget: "kind", "Widget Inc": "packageName" })).toEqual(["packageName", "kind"]);
});
