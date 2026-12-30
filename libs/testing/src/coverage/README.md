# coverage

The coverage side of a run: lcov reports merged per file, the threshold gate, the per-file table, and the completeness check for source files no test loaded.

## Overview

Node's test runner can write an lcov report, and this entry turns one or more of those reports into a verdict.

```mermaid
---
config:
  theme: base
  themeVariables:
    fontSize: 12px
---
flowchart LR
    reports["lcov.&lt;environment&gt;.info<br/>one per run"] --> merge["mergeLcov()"]
    merge --> files["FileCoverage per path"]
    files --> gate["findThresholdShortfalls()"]
    files --> table["renderCoverageTable()"]
    files --> complete["findUnmeasuredFiles()"]
    files --> render["renderLcov()"]
    render --> merged["lcov.info"]
```

[`mergeLcov`](https://www.hyperfrontend.dev/docs/libraries/testing/coverage/#api-mergeLcov) returns one [`FileCoverage`](https://www.hyperfrontend.dev/docs/libraries/testing/coverage/#api-FileCoverage) per path, with execution counts per line, function and branch. Everything else in the entry judges, totals or renders those records.

## Why reports are merged

Node measures each evaluation of a module as a script of its own. After [`jest.resetModules`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-JestApi), a later import runs the module body again, and the report carries one record per evaluation. Read as separate files, those records count every line once per evaluation but credit only the evaluation that ran it, so the more a suite resets, the lower its figures. Merging per file is what Jest did implicitly. Reports from different environments merge the same way, so a file is judged on everything every environment ran.

The merge keys hold still between runs and environments, where Node's own numbering of anonymous functions and branch blocks does not. Anything a `node:coverage ignore` comment covers is dropped, its branches and functions included, which is what `istanbul ignore` meant.

## What the gate judges

[`findThresholdShortfalls`](https://www.hyperfrontend.dev/docs/libraries/testing/coverage/#api-findThresholdShortfalls) compares the project's merged totals against its [`CoverageThresholds`](https://www.hyperfrontend.dev/docs/libraries/testing/runner/#api-CoverageThresholds) for lines, branches and functions, like a Jest `global` threshold, and returns one message per miss. A metric with nothing to measure counts as complete.

[`findUnmeasuredFiles`](https://www.hyperfrontend.dev/docs/libraries/testing/coverage/#api-findUnmeasuredFiles) closes the gap a full-coverage threshold leaves on Node. Node's report names only the files a run loaded, so a source file no test imports would vanish instead of scoring zero. Comparing the report against the include and exclude globs names every file that should have been measured and was not.

[`renderCoverageTable`](https://www.hyperfrontend.dev/docs/libraries/testing/coverage/#api-renderCoverageTable) writes one row per file with its percentages and uncovered line ranges, then the totals. It is a padded Markdown table, so it reads the same in a terminal, a pull-request comment or a CI job summary.

## Usage

The runner calls all of this for you. Use the entry directly to judge reports another tool wrote, or to read a merged report off disk:

```typescript
import { mergeLcov, overallTotals, percentOf, renderCoverageTable } from '@hyperfrontend/testing/coverage'

const reports = ['coverage/lcov.node.info', 'coverage/lcov.browser.info']
const files = [...mergeLcov(reports).values()]

for (const row of renderCoverageTable(files)) console.log(row)
console.log(`${percentOf(overallTotals(files).lines).toFixed(2)}% of lines ran`)
```
