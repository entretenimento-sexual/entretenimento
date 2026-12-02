# B3 — Native WPE build preservation

The hosted run 46897263552 completed native compilation but failed strict browser acceptance at newPage. Its 148620-byte hosted-build artifact is evidence, not a reusable native binary package. The checkpoint implementation at dcea7163 has not demonstrated a practical cache restore. Do not claim the original native build can be recovered.

This candidate requires an exact SDK/runner/build fingerprint and a successful cache lookup. A miss does not authorize compilation: only explicit workflow_dispatch allow_compile=true permits a new build. Cache lookup failure is distinct from a miss. A new build must create its checkpoint manifest; an exact restore must verify its original manifest and links. The full WPE Release tree and checkpoint metadata are independently archived (tar+zstd preserves modes and symlinks) before strict acceptance, with SHA-256, exact SDK refs/commits, runner identity, artifact ID and digest. Artifact retention follows repository policy. Cache remains a convenience, not the only preservation medium.

Conservative free-space check may block packaging even if compression could have fit. No automatic cleanup, reduced runtime subset or silent fallback is permitted. Neither successful upload nor archive listing proves cross-run restoration: download, check archive SHA-256 and identity, extract in a disposable compatible SDK, verify all file hashes, links and executable modes, then execute the unchanged strict acceptance. No new compilation, branch creation, application change, V2 activation or release approval is performed by this candidate.

The v1 checkpoint fingerprint normalizes only the exact change to the compile admission condition; the native build commands, SDK preparation, patches, and runner identity remain byte-identical inputs. This prevents an authorization-only change from invalidating existing exact cache keys. The independent legacy self-hosted job stays disabled until it meets the same mandatory preservation contract. No existing build cache has been verified.

## B3.4 — Main-only operation

The candidate is maintained on `main` and runs only via manual workflow dispatch on that ref. No native build runs on push; a new compilation still requires `allow_compile=true`. Candidate outputs remain isolated in Actions artifacts and do not replace production dependencies or official browser certification. Branch-scoped caches from the old experiment may not be accessible on `main`; a cache miss is not authorization to compile.
