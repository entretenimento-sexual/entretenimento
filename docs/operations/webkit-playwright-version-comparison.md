# B.4.3.58 — WebKit toolchain comparison

The canonical browser runner remains Playwright 1.56.1. The independent comparison installs exact versions 1.56.1 and 1.65.1 without changing the application dependency lockfile. Both execute the same 32-case Firebase WebChannel probe on disposable local emulators.

The observer calibration runs in separate browser contexts: a clean document, a deliberate uncaught error, and a deliberate unhandled promise rejection. Each deliberate error must be observed by both Playwright and the native DOM listener. Calibration does not exempt any error from the existing strict SDK or application gate.

Record the actual WebKit browser version, controls, per-case pageerrors, native errors, transport and authorization controls. A failed strict run remains failed; artifacts are uploaded even on failure. A toolchain upgrade requires evidence of improvement and a subsequent full integrated browser matrix, not merely a newer release.

Related upstream reports: https://github.com/microsoft/playwright/issues/43120 and https://bugs.webkit.org/show_bug.cgi?id=329152. These explain a plausible engine mechanism, not the provenance of every local error. No production changes or V2 activation are authorized here.
