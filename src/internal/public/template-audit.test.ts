import { afterAll, describe, expect, test } from "bun:test";
import { BunFileSystem } from "@effect/platform-bun";
import { Effect, Result, pipe } from "effect";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as abstraction from "../../index";
import { verifyTemplateSource } from "./template-audit";

const tempDirs: Array<string> = [];
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

const runVerify = (input: { readonly rootDir: string; readonly replacements: Readonly<Record<string, string>> }) => {
  const effect = verifyTemplateSource({ rootDir: input.rootDir, abstract: { replacements: input.replacements } });
  return Effect.runPromise(pipe(effect, Effect.provide(BunFileSystem.layer), Effect.result));
};

describe("verifyTemplateSource", () => {
  test("passes on a valid src/template/ where every replacement literal appears and writes nothing to dist/", async () => {
    const dir = makeTempDir("template-audit-ok-");
    mkdirSync(join(dir, "src", "template"), { recursive: true });
    writeFileSync(join(dir, "src", "template", "widget.md"), "a widget sample\n");

    const result = await runVerify({ rootDir: dir, replacements: { widget: "kind" } });
    expect(result).toEqual(Result.succeed({ fileCount: 1 }));
  });

  test("fails when src/template/ is missing", async () => {
    const dir = makeTempDir("template-audit-missing-");
    const result = await runVerify({ rootDir: dir, replacements: { widget: "kind" } });
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toContain("src/template/ is missing");
    }
  });

  test("fails when src/template/ is empty", async () => {
    const dir = makeTempDir("template-audit-empty-");
    mkdirSync(join(dir, "src", "template"), { recursive: true });
    const result = await runVerify({ rootDir: dir, replacements: {} });
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toContain("src/template/ is empty");
    }
  });

  test("fails when a jive.abstract.replacements literal never appears in src/template/", async () => {
    const dir = makeTempDir("template-audit-unused-");
    mkdirSync(join(dir, "src", "template"), { recursive: true });
    writeFileSync(join(dir, "src", "template", "README.md"), "hello world\n");
    const result = await runVerify({ rootDir: dir, replacements: { "never-here": "packageName" } });
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toContain('"never-here"');
      expect(result.failure).toContain("appears nowhere in src/template/");
    }
  });
});

describe("inherited platform exports", () => {
  test("re-exports extensible audit runner, change-detection, test-selection, manifest, and timing mechanics from jive-abstract-library", () => {
    expect(typeof abstraction.defineAuditCommand).toBe("function");
    expect(typeof abstraction.runAuditSuite).toBe("function");
    expect(typeof abstraction.resolveAuditContext).toBe("function");
    expect(typeof abstraction.findChangedFiles).toBe("function");
    expect(typeof abstraction.auditPackageManifest).toBe("function");
    expect(typeof abstraction.buildPackageManifest).toBe("function");
    expect(typeof abstraction.withCiStepTiming).toBe("function");
    expect(typeof abstraction.verifyTemplateSource).toBe("function");
    expect(abstraction.templateAuditPhase.id).toBe("template-integrity");
    expect(abstraction.AUDIT_FULL_ENV).toBe("JIVE_AUDIT_FULL");
    expect(abstraction.AUDIT_BASE_ENV).toBe("JIVE_AUDIT_BASE");
    expect(abstraction.AuditPhaseTrigger.Always()).toEqual({ _tag: "Always" });
    expect(abstraction.BaseAuditMode.DelegateToLibraryCli()).toEqual({ _tag: "DelegateToLibraryCli" });
    expect(abstraction.AuditBuildTargetMode.LibraryDefault()).toEqual({ _tag: "LibraryDefault" });
  });
});
