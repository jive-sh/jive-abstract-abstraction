import { describe, expect, test } from "bun:test";
import { Option, Schema } from "effect";
import { AbstractSchema, PackageJsonSchema } from "./manifest";

const decode = Schema.decodeUnknownSync(AbstractSchema);
const decodeManifest = Schema.decodeUnknownSync(PackageJsonSchema);

const commonScripts = {
  "jive:cicd:build": "jive-abstraction cicd build",
  "jive:cicd:audit": "jive-abstraction cicd audit",
  "jive:cicd:deploy:plan": "jive-abstraction cicd deploy-plan",
  "jive:cicd:upload-artifacts": "jive-abstraction cicd upload-artifacts",
  "jive:cicd:deploy": "jive-abstraction cicd deploy",
};

const baseManifest = {
  $schema: "./package.schema.json",
  name: "jive-abstract-widget",
  version: "0.1.0",
  license: "MIT",
  jive: {
    library: { daemons: [], copy: ["README.md"] },
    abstract: { replacements: { "example-widget": "packageName" } },
  },
};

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

describe("PackageJsonSchema", () => {
  test("accepts a plan-driven abstract manifest defining jive:cicd:build:plan without jive.cicd or jive:cicd:get-config", () => {
    const decoded = decodeManifest({
      ...baseManifest,
      scripts: {
        "jive:cicd:build:plan": "jive-abstraction cicd build-plan",
        ...commonScripts,
      },
    });
    expect(Option.isNone(decoded.jive.cicd)).toBe(true);
    expect(decoded.jive.abstract).toEqual({ replacements: { "example-widget": "packageName" } });
  });

  test("accepts a legacy abstract manifest defining jive:cicd:get-config and jive.cicd during transition", () => {
    const decoded = decodeManifest({
      ...baseManifest,
      scripts: {
        "jive:cicd:get-config": "jive-abstraction cicd get-config",
        ...commonScripts,
      },
      jive: {
        ...baseManifest.jive,
        cicd: {
          deploy: { verb: "Publish Tag", branches: { main: ["latest"] }, previews: false, sequentially: true },
          runsOnPullRequests: true,
          runsOn: "ubuntu-latest",
          requiredSecrets: ["NPM_TOKEN"],
        },
      },
    });
    expect(Option.isSome(decoded.jive.cicd)).toBe(true);
  });

  test("rejects a manifest omitting both jive:cicd:build:plan and jive.cicd", () => {
    expect(() =>
      decodeManifest({
        ...baseManifest,
        scripts: {
          "jive:cicd:get-config": "jive-abstraction cicd get-config",
          ...commonScripts,
        },
      }),
    ).toThrow('jive.cicd is required when scripts does not define "jive:cicd:build:plan"');
  });
});
