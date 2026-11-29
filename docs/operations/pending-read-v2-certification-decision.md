# Pending friendship reads V2 — certification decision (B.4.3.67)

Status: **functional migration certified in disposable emulators; strict cross-browser release certification BLOCKED; no production activation.**

## Scope and evidence baseline

This decision records observations for application/test revision `260e02d4e88969fbc5a525350c861696ed8e0633`. It is not a release attestation for a different revision, and it does not change any gate, dependency, production factory or deployment configuration.

| Evidence | Result |
| --- | --- |
| [Canonical Quality Gate 46244420445](https://github.com/entretenimento-sexual/entretenimento/actions/runs/46244420445) | success, including aggregate commit status; Angular 3485/3485 (547 files), Functions 2220/2220, additional 392/392, no blocking production orphans |
| [Media E2E 46244420443](https://github.com/entretenimento-sexual/entretenimento/actions/runs/46244420443) | photo and video jobs success |
| [Browser migration 46244420451](https://github.com/entretenimento-sexual/entretenimento/actions/runs/46244420451) | functional migration and cancellation 5/5; strict 4/5; WebKit failed |
| [Integrated browser 46244420548](https://github.com/entretenimento-sexual/entretenimento/actions/runs/46244420548) | WebKit failed; six other jobs still running at observation, final results not yet asserted |
| [Previous integrated browser 46202757449](https://github.com/entretenimento-sexual/entretenimento/actions/runs/46202757449) | six jobs passed, WebKit failed, revision a532280d |
| [Backend cutover and rollback 46195502193](https://github.com/entretenimento-sexual/entretenimento/actions/runs/46195502193) | compatibility, draining, cutover and rollback rehearsal passed at revision 03cc33b7; not evidence of a live cutover |
| [Standalone reproduction 46198323197](https://github.com/entretenimento-sexual/entretenimento/actions/runs/46198323197) | mechanism reproduced in WebKit 26.0 and 27.2; observer positive controls passed |
| [Version comparison 46197257753](https://github.com/entretenimento-sexual/entretenimento/actions/runs/46197257753) | both runners failed strict SDK probe; 74 pageerrors each, zero native exceptions, 32 scenarios per runner |

Migration evidence: each of the five browser runs imported 10 distinct V1 records, preserved reload and legacy state, propagated the canonical event across both tabs, used V2 wire admission, produced six successful HTTP responses and cancelled both waiting operations before transport. Across the matrix: 30/30 successful responses, zero unexpected HTTP 429, 10/10 cancellations. This verifies the functional scenarios only.

Latest WebKit findings:
- Integrated: 37 strict pageerrors, 37 network diagnostics within 500 ms of a document request, 4 exact URL candidates, zero native runtime failures.
- Migration: 5 strict pageerrors, 4 network diagnostics within 500 ms, zero exact URL candidates, zero native runtime failures.
- All 42 diagnostics were classified unsupported-signature. Native XHR instrumentation recorded zero events on both runs; it has not established observation coverage and cannot be used to infer absence of XHR transport. No error was individually attributed or exempted.
- All 53 accounting/provenance tests passed in both WebKit jobs. These are not substitutes for integrated runtime evidence.

## Decision and stop condition

Keep the strict integrated and migration gates unchanged, Playwright 1.56.1 as the canonical runner, and the V1 production factory unchanged. Do not treat temporal proximity, the independently reproduced engine defect, missing instrumentation or absence of native exceptions as sufficient proof of individual error provenance. No generic suppression, blanket browser exclusion, scope waiver or production deployment is approved.

End this series of incremental attribution probes. Reopen the WebKit investigation only for a materially different, testable approach: an upstream engine/runner correction, or a controlled independent browser/transport experiment with demonstrated observation coverage and exact per-event evidence. An actual product regression must still be fixed. Do not repeat identical runs merely to seek a green result.

## Release requirements

1. Consolidate the outstanding integrated jobs at the recorded revision. Preserve exact commit/run associations.
2. Resolve the strict WebKit blocker and certify the required integrated and migration matrices with no unexplained errors; preserve functional, security, reactivity and quota criteria.
3. Establish final release revision evidence, including the green canonical aggregate and applicable cutover/rollback validation. A documentation-only commit does not inherit a new green check automatically.
4. Separately authorize production activation. Verify serving revision retirement and the conservative 735-second barrier where required, preserve canonical quota and V2 ledger, verify rollback compatibility and monitoring. Follow [rollback runbook](pending-read-admission-rollback-runbook.md). A client-only downgrade to V1 is not a rollback option after cutover.

Milestones: seven of eleven completed under the established checklist; functional migration sub-evidence complete but strict migration and WebKit milestones remain blocked. Final V2 homologation and activation remain pending. This is a milestone count, not a time estimate.
