import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { flakySummary } from "./ui/flaky-reporter.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const quarantine: Array<{ spec: string; title: string; reason: string; since: string }> =
  JSON.parse(readFileSync(new URL("./ui/quarantine.json", import.meta.url), "utf8"));

type ListedSpec = { file: string; line: number; title: string; tests: Array<{ projectName: string }> };
type ListedSuite = { specs?: ListedSpec[]; suites?: ListedSuite[] };

// Discover the actual parameterized test titles and projects without running browsers.
function listTests(mode?: string) {
  const env = { ...process.env };
  delete env.CI;
  delete env.QUARANTINE;
  if (mode) env.QUARANTINE = mode;
  const output = execFileSync(process.execPath, ["node_modules/playwright/cli.js", "test", "--list", "--reporter=json", "--pass-with-no-tests"], {
    cwd: root, env, encoding: "utf8", maxBuffer: 20 * 1024 * 1024,
  });
  const report: { suites: ListedSuite[] } = JSON.parse(output);
  const specs: ListedSpec[] = [];
  function collect(suite: ListedSuite) {
    specs.push(...(suite.specs ?? []));
    suite.suites?.forEach(collect);
  }
  report.suites.forEach(collect);
  return specs.flatMap((spec) => spec.tests.map((run) => ({
    spec: `test/ui/${spec.file}`,
    line: spec.line,
    title: spec.title,
    project: run.projectName,
  })));
}

test("quarantine entries are valid and select only their real Playwright tests", () => {
  assert.ok(Array.isArray(quarantine));
  assert.ok(quarantine.length <= 15, "at most 15 quarantine entries");
  const all = listTests();
  const entries = new Set<string>();
  for (const entry of quarantine) {
    assert.match(entry.spec, /^test\/ui\/[^/]+\.spec\.ts$/);
    assert.ok(existsSync(new URL(`../${entry.spec}`, import.meta.url)), `${entry.spec} exists`);
    assert.ok(typeof entry.title === "string" && entry.title.trim(), `${entry.spec} needs a title`);
    assert.ok(typeof entry.reason === "string" && entry.reason.trim(), `${entry.spec} needs a reason`);
    assert.match(entry.since, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(new Date(entry.since).toISOString().slice(0, 10), entry.since);
    const matches = all.filter((run) => run.spec === entry.spec && run.title.includes(entry.title));
    assert.ok(matches.length, `no test matches ${entry.spec}: ${entry.title}`);
    assert.equal(new Set(matches.map((run) => run.line)).size, 1, `entry matches multiple declarations: ${entry.spec}: ${entry.title}`);
    const key = `${entry.spec}\0${entry.title}`;
    assert.ok(!entries.has(key), `duplicate quarantine entry: ${entry.spec}: ${entry.title}`);
    entries.add(key);
  }
  const key = (run: { spec: string; title: string; project: string }) => JSON.stringify(run);
  const expected = all.filter((run) => quarantine.some((entry) => run.spec === entry.spec && run.title.includes(entry.title)));
  const included = all.filter((run) => !expected.includes(run));
  assert.deepEqual(listTests("skip").map(key).sort(), included.map(key).sort());
  assert.deepEqual(listTests("only").map(key).sort(), expected.map(key).sort());
});

test("flaky summary lists retries that passed, not ordinary passes or failures", () => {
  const makeTest = (outcome: "flaky" | "expected" | "unexpected", title: string) => ({
    outcome: () => outcome,
    titlePath: () => ["", "phone", "example.spec.ts", title],
  });
  assert.equal(flakySummary([
    makeTest("expected", "passed"),
    makeTest("flaky", "retried"),
    makeTest("unexpected", "failed"),
  ]), "## Flaky Playwright tests\n\n- phone / example.spec.ts / retried\n\n");
  assert.equal(flakySummary([]), "## Flaky Playwright tests\n\nNone\n\n");
});
