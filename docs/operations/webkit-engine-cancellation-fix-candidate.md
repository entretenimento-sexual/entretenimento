# P3 — WebKit document-replacement cancellation correction candidate

## Boundary and evidence

Application revision `4bfe057e`: Quality Gate passed (3666 Angular tests, 396 Rules, 33 isolated Firestore cases, zero production Functions vulnerabilities), Media and Cutover passed; native integrated and migration WebKit jobs failed with 23 and 9 pageerrors. No independent native runtime failures were recorded. The existing 48-cell controlled transport proof is not a correction for native reload. In upstream Playwright issue [44015](https://github.com/microsoft/playwright/issues/44015), the triage reproduced the caught-Fetch variant on r2391 and still observed one pageerror with pagehide cancellation. [43120](https://github.com/microsoft/playwright/issues/43120) and [WebKit 329152](https://bugs.webkit.org/show_bug.cgi?id=329152) track the underlying engine problem. The latest stable Playwright release inspected was 1.65.1; a fixed browser has not been established.

## Source-level candidate

The repository's pinned Playwright 1.56.1 upstream config specifies WebKit base revision `db897909f7c31d9b38793374c66427b6a4cb3dd3`. The patch is scoped to the two known synchronous refusal branches (provisional frame or stopping active document loader), not the no-active-document, BFCache, CORS, CSP or other checks. The explicit refusal flag is reset at each load entry and initialized false. The original failBeforeStarting path, security checks and refusal remain. In CachedResourceLoader, only a null/cancellation resource error with that exact recorded provenance is returned as Cancellation; all other AccessControl mappings remain unchanged. ThreadableLoader already distinguishes Cancellation from AccessControl. This is a candidate engine correction, not a message filter, nor proof that every application error has this origin. It changes the engine's returned error classification and needs engine-level review and tests.

The patch hunks were constructed against the exact three public WebKit source blobs at the pinned revision. The Playwright bootstrap patch changes CachedResourceLoader at unrelated locations; the candidate requires an actual git apply check after the official Playwright patches. Source inspection is not compilation or runtime validation. Do not replace official browsers or alter the current strict gate on the basis of this candidate.

## Explicit build and acceptance requirements

Use the Playwright 1.56.1 source build environment and the exact WebKit base revision above with its official WebKit port patches. Review and apply the candidate only to that disposable browser source checkout:

```sh
git apply --check /path/to/entretenimento/scripts/patches/webkit/document-replacement-cancellation.patch
git apply /path/to/entretenimento/scripts/patches/webkit/document-replacement-cancellation.patch
```

Build the browser with the appropriate Playwright WebKit Linux port and launcher, not a stock system WebKitGTK or unrelated browser. Record the source revision, official patch provenance, candidate patch digest, actual binary/artifact digest, toolchain and build output. Build/packaging is not performed by this repository or the acceptance script. Do not fetch arbitrary executables or install an unverified browser.

Run the isolated acceptance against the resulting explicitly selected executable/launcher:

```sh
export CHAT_BROWSER_PLAYWRIGHT=/absolute/path/to/playwright/index.mjs
export WEBKIT_P3_EXECUTABLE=/absolute/path/to/reviewed/custom/webkit/launcher
node scripts/tests/webkit-cancellation-fix-acceptance.mjs
```

The acceptance script requires Playwright 1.56.1, uses disposable loopback origins, retains every pageerror, and never changes the canonical browser runner or existing workflows. Twelve controlled replacement cells (Fetch and XHR, same-origin and permitted cross-origin, three repetitions each) verify successful live and fresh-document controls, outgoing-document rejection, zero server ingress during replacement, completed navigation, and zero native/runtime pageerrors. Two real CORS denials must still reject and report access-control diagnostics. Deliberate uncaught throw and unhandled rejection must be detected. A successful fixture is necessary but insufficient: inspect full browser test suite, cancellation handling, real access-control regressions, native Safari support, then re-run the unchanged integrated and migration certifications using a reviewed supported browser. A private build is not a substitute for certified Safari or an official fixed release.

No application code, dependency, Firebase policy, mutation, release gate or main branch change. No V2 activation, deployment, browser binary installation or claimed test pass. Candidate only; retain the official strict failure.

## C.7C.28 — Pinned source verification and opt-in compilation driver

Baseline 2ed577ba: Quality Gate and Media E2E completed successfully; neither compiled the engine. The exact Playwright source commit is `54c711571a37de525377e6f3d3608c3e029b1829` and its checked upstream configuration points to `db897909f7c31d9b38793374c66427b6a4cb3dd3`. The official bootstrap patch and launcher Git blob identities are pinned. The independent source-check workflow fetches the three exact upstream blobs, verifies their Git object IDs, applies the official patch only to those paths with the real Git parser, applies and reverse-checks the candidate patch, and records SHA-256 and resulting blob IDs. It also checks Bash and JavaScript syntax. This is a source compatibility check, not a compiler or browser pass.

A separate experimental build job is opt-in via repository variable `WEBKIT_P3_BUILD_ENABLED=true` and a dedicated runner with labels `self-hosted, linux, x64, webkit-p3`. No such runner or variable has been verified; the connector cannot enumerate them. Before enabling, provision the pinned WPE SDK/dependencies, a trusted local WebKit repository containing the exact base object, dedicated storage (at least 60 GiB free precondition), and a pinned Playwright 1.56.1 Node installation, with host environment `WEBKIT_P3_SOURCE_REPOSITORY`, `WEBKIT_P3_BUILD_ROOT`, and `CHAT_BROWSER_PLAYWRIGHT`. Use the build script on that host with `WEBKIT_P3_BUILD_HOST_ACK=1` and argument `build`. The script creates a detached disposable worktree, verifies source, applies the full official bootstrap and candidate patches, runs the pinned WebKit WPE build command, checks the expected binary, records runtime file digests and invokes the 15-cell acceptance using the verified official launcher and explicit executable path. No implicit browser fallback, root privileges, automatic SDK provisioning, cache replacement, production deployment, or gate relaxation. The host must support the actual WPE runtime and launcher; the script is not proof of that compatibility. SDK provisioning, actual engine compilation, runtime acceptance and subsequent official integrated certification remain necessary. No custom browser is installed or certified by this change.
