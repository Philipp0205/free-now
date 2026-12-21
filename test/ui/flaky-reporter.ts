import { appendFileSync } from "node:fs";
import type { FullConfig, Reporter, Suite, TestCase } from "@playwright/test/reporter";

export function flakySummary(tests: Pick<TestCase, "outcome" | "titlePath">[]) {
  const lines = tests.filter((test) => test.outcome() === "flaky")
    .map((test) => `- ${test.titlePath().slice(1).join(" / ").replace(/[\r\n]/g, " ")}`);
  return `## Flaky Playwright tests\n\n${lines.length ? lines.join("\n") : "None"}\n\n`;
}

// Keep retries visible in the job summary even when the shard succeeds.
export default class FlakyReporter implements Reporter {
  private suite!: Suite;

  onBegin(_config: FullConfig, suite: Suite) {
    this.suite = suite;
  }

  onEnd() {
    const summary = process.env.GITHUB_STEP_SUMMARY;
    if (!summary) return;
    appendFileSync(summary, flakySummary(this.suite.allTests()));
  }
}
