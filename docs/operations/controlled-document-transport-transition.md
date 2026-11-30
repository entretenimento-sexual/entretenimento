# B.4.3.88.4.2C.6A — Controlled document transport preparation

Baseline 36e6f877: Quality Gate passed, 3619 Angular tests and 395 Rules tests. WebKit integrated 17 pageerrors, migration 10. Native Fetch unique matches were active and visible in 19 cases; eight were unresolved, none confirmed after pagehide. The independent SDK probe (runs 46197257749, 46197257753) observed zero pageerrors when writes were drained before disableNetwork and during disable/resume controls.

This candidate introduces an isolated, observable preparation coordinator and unit specifications, not a wired production admission gate. There is no automatic pagehide suspension, interception of Fetch, change to Firebase configuration, or alteration to existing browser gates. The port is intentionally not bound to the SDK yet. Existing consumers must eventually bind admission to the canonical operational generation and account for Cloud Functions separately.

Separate 3000ms default deadlines bound the caller's wait for drain, suspend and resume. A timed-out drain never starts suspension. A timed-out suspension keeps exclusive admission closed, waits for actual SDK settlement and then compensates; a timed-out restoration keeps exclusive ownership until it settles. No retry or new attempt can race an unresolved SDK state change. A rejected restoration requires explicit recovery. A permanently pending SDK promise therefore leaves admission closed: recovery UX and canonical integration are still required. These deadlines cannot cancel SDK promises and do not prove a transport is stopped.

The emergency pending-logout reload must remain available even during network failure. Do not use this coordinator to replace or weaken native reload certification. No V2 activation or deployment.
