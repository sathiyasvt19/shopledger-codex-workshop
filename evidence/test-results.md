# Test results

## Submitted commit

The published submission at `7bc9361e2d422c88eaa39e280fa1552d38700bb9` recorded 19 passing tests: invoice 3, inventory 5, and orders/ledger 11. This is the historical result recorded for that commit; it is not the result of the later uncommitted competition-hardening worktree.

## Competition-hardening worktree

On 2026-12-10, `npm test` ran the complete deterministic suite with **133 passed, 0 failed**. This count includes the added regressions for corrupt inventory, order quantities and status, settlements, HSN prefix matching, protected reads, invoice access, discount allocation, and persistence cleanup.

These tests use synthetic in-memory data or the committed synthetic `data/db.example.json`. The persistence test intercepts filesystem writes; it never reads or writes `data/db.json`. Route tests use an Express stub and are not full HTTP integration tests.

The current environment did not have the runtime dependencies installed, and package installation could not be completed because network access was unavailable. Therefore, no fresh-clone server startup or HTTP smoke test has been verified for this worktree. The earlier submitted-commit smoke check recorded in the workshop notes is historical evidence only.
