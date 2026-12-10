# Development stages

1. **Understand the project.** The workshop supplied the ShopLedger starter codebase. Reviewed its Express entry point, route modules, configuration, file storage, and invoice, order, ledger, and inventory logic. The app reads a local database file at runtime.
2. **Establish a complete baseline.** The initialized `main` branch had two root commits and no complete application baseline. Rebuilt the history from the available ticket snapshots, keeping the database and lockfile out of the baseline. The earlier architecture and invoice work was recreated after the baseline.
3. **Document architecture and working rules.** Added `docs/architecture.svg` and `AGENTS.md` in a separate commit. The diagram maps the static browser UI, Express routes, business logic, configuration, and file-backed storage.
4. **Ticket 1 — Invoice and GST.** Corrected invoice discount allocation and GST calculations to align with POS pricing, and added invoice regression coverage.
5. **Ticket 2 — Order History and Khata.** Added numeric chronological date comparisons for Indian and date-picker formats, hardened settlement amount handling, and added ledger regression coverage using synthetic data.
6. **Ticket 3 — Inventory and Cancellation.** Corrected sellable-stock boundary handling and restoration of deducted stock on cancellation, with inventory regression tests.
7. **Public release preparation.** Replaced the hardcoded admin key with required `ADMIN_KEY` configuration, changed shop identity to demo placeholders, ignored `.env` and `data/db.json`, added `.env.example` and an empty synthetic database template, and documented clone setup.
8. **Verification and publication.** Ran all 19 tests successfully, installed only the dependencies already declared in `package.json`, and confirmed a loopback HTTP smoke check returned 200. Published the seven-commit `main` history to the public GitHub repository.

The public repository is [sathiyasvt19/shopledger-codex-workshop](https://github.com/sathiyasvt19/shopledger-codex-workshop). The evidence pack was published in commit `7bc9361e2d422c88eaa39e280fa1552d38700bb9`. Later audit improvements are maintained on the separate `competition-hardening` branch and are not part of the original submitted `main` history.
