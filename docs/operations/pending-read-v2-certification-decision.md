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

## Final review — B.4.3.68

The six outstanding integrated jobs at application/test revision `260e02d4e88969fbc5a525350c861696ed8e0633` completed successfully. Final strict integrated matrix: 6/7 (three Chromium replicas, Chrome, Edge and Firefox passed; WebKit failed). Final strict migration matrix: 4/5; functional migration 5/5. The completed runs are linked above.

Across the six passing integrated jobs, the final pending-friendship accounting recorded 716 started attempts, 664 HTTP responses, zero HTTP failures, zero rate limits and zero unsettled attempts. There were 46 recognized pre-response cancellations, six other pre-response transport failures (the resilience scenario in each run), and one post-response transport failure (already counted in responses). These are client-observed attempts, not server-side billable reads. Each passing job reported zero pageerrors and zero native runtime failures.

The documentation revision `ddc31e88b82abe61ea7433a5d0c651f4127619b1` also passed [canonical Quality Gate 46245674909](https://github.com/entretenimento-sexual/entretenimento/actions/runs/46245674909), including the aggregate status, 3485 Angular tests, 2220 Functions tests and 392 additional tests. No new application revision has been certified by that documentation-only check.

**Final disposition: NO-GO for full V2 homologation or activation.** The functional and backend rehearsal evidence is accepted within its tested scope; it does not waive the unexplained WebKit errors. Retain the production V1 factory and all strict criteria. The attribution-probe sequence is closed with a recorded blocker, not a successful release. Do not manufacture progress by repeating identical tests or publishing further status-only commits. Reopen only for a materially different validated approach or an upstream fix; unrelated platform work may proceed independently, preserving the release boundary.

Progress remains 7/11 milestones. B.4.3.69 production activation is not authorized or eligible. This final review is a historical decision at the cited revisions, not an automatically inherited green status for a later commit.


## RECOVERY-R2.9.4 — Updated evidence and operational promotion protocol

This section supersedes the historical runner selection and certification disposition above only for the evidence explicitly listed here. Production activation remains NO-GO until the operational conditions below are independently verified and authorized.

### Evidence at application/test revision 05ac39b54643d41a0600376c65ef3b0dbfc1bae4

- [Quality Gate 51234245344](https://github.com/entretenimento-sexual/entretenimento/actions/runs/51234245344): success.
- [Browser migration 51234245309](https://github.com/entretenimento-sexual/entretenimento/actions/runs/51234245309): success.
- [Integrated browser 51234245312](https://github.com/entretenimento-sexual/entretenimento/actions/runs/51234245312): three observed successful matrices of eight jobs, including WebKit jobs 158254799624, 158268968049 and 158349928612. Playwright 1.66.1 is used by these certification workflows. The prior Discovery navigation timeout has not been causally resolved; diagnostic instrumentation and repeated passes establish observed repeatability only.
- [Cutover 51302445302](https://github.com/entretenimento-sexual/entretenimento/actions/runs/51302445302): compatibility, draining, cutover and rollback rehearsal passed on disposable emulators.
- WPE and the strict synthetic V1 shared-storage ledger remain outstanding. Do not represent these as passed.

### Operational gates (proposed, not deployment authorization)

1. Inventory the actual production project, serving revisions, traffic routes, callable configuration, deployed client versions and cache/service-worker behavior. Record the release SHA and exact evidence. Confirm the final release revision's mandatory certifications, including WPE. No production configuration is inferred from emulator results.
2. Prepare a V2-compatible client release and recovery artifact without changing the production factory prematurely. Preserve wait$, cancellation, centralized error handling, accessibility, backend quota key/cost/windows and existing authentication and App Check checks. Verify behavior of old clients receiving upgrade-required, and of new clients receiving draining, before rollout.
3. With separate operational approval and an agreed interruption window, establish a server fence: minimum admission version 2, no legacy-drained timestamp. Verify V1 rejection and V2 draining before quota consumption. Confirm all old serving revisions are retired and outstanding accepted work is drained. A configuration write or elapsed time alone is not evidence of retirement.
4. Record the actual verified drain timestamp in milliseconds. Maintain the conservative 735000 ms barrier. Never use the CI timestamp 1 in production. Independently establish that any legacy local snapshot used for import is stable: server rejection alone does not stop old browser tabs writing localStorage. If stability cannot be proven, do not import that snapshot or authorize a cutover until a separately certified safe strategy exists.
5. Only after the gates pass, authorize the V2 release and backend resumption in a coordinated rollout. Verify actual serving revisions, V2 wire version, quota continuity, cross-tab admission, cancellation, navigation, upgrade handling and error telemetry. Do not claim unlimited capacity or zero risk.
6. On unexplained errors, quota discontinuity, old revision traffic or inconsistent admission, stop rollout and follow [the canonical rollback runbook](pending-read-admission-rollback-runbook.md). Freeze with minimum 2 and no attestation; preserve the ledger and backend quota. Never fall back to V1 after cutover.
7. Remove V1 only after a separately reviewed evidence record confirms the migration, recovery compatibility and absence of required legacy consumers. Keep historical decisions in documentation, not dormant runtime paths.

Current disposition: operational preparation only. No production settings, factory, deployment or tests changed by this documentation update. Final release certification must be tied to its own revision; documentation does not inherit a green check.
