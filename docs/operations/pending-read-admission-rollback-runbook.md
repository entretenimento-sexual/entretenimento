# Pending friendship reads — rollback after V2 cutover (B.4.3.55)

Status: rehearsal only; production V1 remains selected. No authorization to deploy.

## Invariants

- Keep the canonical backend quota key, cost and both windows unchanged. Never delete backend_rate_limits or the V2 IndexedDB ledger to recover service.
- After V2 cutover, do not lower the server minimum to 1 or redeploy a client which only speaks V1. V1 and V2 local stores cannot coordinate.
- A client rollback must preserve the V2 admission adapter and wire version. A previous V1-only build is not a rollback artifact.
- A freeze uses minimum 2 without the legacy-drained attestation. It rejects V1 with upgrade-required and V2 with draining before quota consumption.
- A freeze is effective only after old serving revisions are confirmed retired; configuration alone does not stop in-flight work.
- Resume only after reviewing revision inventory, outstanding work, the conservative 735s barrier where required, quota continuity, and all mandatory certifications. Do not use the synthetic timestamp from CI in production.
- An actual downgrade to V1 is outside this procedure. It requires a separately certified reverse migration, fencing V2 writers, draining requests and reconciling reservation uncertainty. No automated fallback.

## Disposable rehearsal

The dedicated rollback-rehearsal job invokes the real authenticated callable in three independently started emulator lifetimes. It exports/imports synthetic Auth and Firestore state, verifies the original quota document and window counters before each transition, then verifies exhaustion after resumption. Burst rollover is permitted only through the existing canonical window logic; the sustained window must remain intact. The explicit denied request is a negative test, not part of the normal browser zero-429 workload.

This is not proof of Cloud Run revision retirement, live deployment traffic routing, rollback of the client bundle, or production readiness. The browser migration and strict WebKit gate must be independently approved.
