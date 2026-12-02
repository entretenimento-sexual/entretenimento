# B2.2 — Locked SDK transport attribution

B2.1 passed on Playwright 1.56.1/WebKit 26.0 and 1.65.1/WebKit 27.2 in run 46986957323. The original integrated WebKit failure remains unresolved. Do not interpret zero native XHR events as proof of no requests or proof of Fetch use.

Use the existing real Firebase fixture with the locked application SDK and the calibrated observer. Compare only abrupt document replacement and acknowledged write drain followed by disableNetwork, on canonical WebKit. Record independent Playwright resource types, Resource Timing initiator types, and native XHR events. No Fetch wrapping, URL/query/UID/credential serialization, error suppression, modified quota, production dependency change, or relaxation of the integrated gate.

If abrupt replacement reproduces the issue while ordered teardown passes, evaluate only explicit application-controlled departures; this does not justify asynchronous pagehide termination or claim to fix browser-controlled reload. If controls fail, transport attribution is inconclusive. If both cases fail or neither reproduces the issue, stop and retain WebKit as unresolved rather than cycling through the full matrix. This diagnostic only covers the Firestore channels, not callable attribution or production deployment.
