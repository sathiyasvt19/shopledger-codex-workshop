# Test results

The rebuilt, committed project passed all 19 tests:

| Suite | Result |
| --- | ---: |
| Invoice | 3 passed, 0 failed |
| Inventory | 5 passed, 0 failed |
| Orders and ledger | 11 passed, 0 failed |
| **Total** | **19 passed, 0 failed** |

The invoice and inventory suites ran with a temporary test `ADMIN_KEY`. The orders and ledger suite ran from a temporary location containing the synthetic test version committed in `HEAD`; the checkout's separate local copy remained modified and was not staged or committed.

The runtime check installed the existing `package.json` dependencies without a lockfile, started the Express app with a temporary key, and received HTTP 200 from the local homepage. No secret value or response data is recorded here.
