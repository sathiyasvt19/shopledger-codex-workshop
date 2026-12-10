# Release verification checklist

Run these commands in a **disposable copy** with no `.env` or `data/db.json`. From the competition worktree, make a new, non-existing copy path to carry the current uncommitted tracked and untracked changes into verification:

```sh
SHOPLEDGER_VERIFY_DIR=/private/tmp/ShopLedger-release-check
test ! -e "$SHOPLEDGER_VERIFY_DIR" || { echo 'Verification directory already exists'; exit 1; }
mkdir "$SHOPLEDGER_VERIFY_DIR"
rsync -a \
  --exclude='/.git/' --exclude='/node_modules/' \
  --exclude='/.env' --exclude='/**/.env' \
  --include='/data/' --include='/data/db.example.json' --exclude='/data/**' \
  --exclude='**/.DS_Store' --exclude='**/node_modules/' \
  --exclude='**/.cache/' --exclude='**/coverage/' \
  ./ "$SHOPLEDGER_VERIFY_DIR/"
cd "$SHOPLEDGER_VERIFY_DIR"
```

Do not reuse a populated verification path. The database setup below copies only the synthetic fixture. Do not run the HTTP smoke script against a valuable local database.

## Clean install, lockfile, and audit

From a clean checkout with Node.js 18 or later and npm:

```sh
npm install --package-lock-only
npm ci
npm audit
npm test
```

`npm install --package-lock-only` resolves the declared semver ranges and creates `package-lock.json` without installing packages; inspect that file and the dependency tree. `npm ci` then performs a clean install from that lockfile. If the lockfile is approved for the competition branch, include it in the release. Do not claim a reproducible install or audit result until these commands complete successfully. Do not run `npm audit fix` or accept dependency-version changes without reviewing them.

## Synthetic HTTP smoke test

From the disposable verification copy after dependency installation, run:

```sh
node scripts/http-smoke.cjs
```

The script creates a uniquely named temporary source copy, excludes `.env`, Git metadata, dependency/cache/log/temp folders, and every `data/` file except `data/db.example.json`. It links only the installed dependencies and creates `data/db.json` exclusively from that synthetic fixture. It starts ShopLedger on a dynamically allocated loopback port with a generated throwaway admin key. On success, assertion failure, or handled SIGINT/SIGTERM, it stops the child server and removes only the temporary directory it created; it never deletes or overwrites a database in the verification copy or source worktree. As with any cleanup handler, an uncatchable process kill or machine shutdown prevents cleanup from running.

The script uses Node's built-in `fetch`. It checks the root page, public catalog/coupons/pricing preview, missing and incorrect credentials, unchanged state after rejected billing, accepted Khata billing and inventory deduction, oversell and invalid-quantity rejection, authenticated invoice access, settlement and balance changes, cancellation and stock restoration, and protected dashboard/GST reconciliation. The key is generated for this run, sent in the `X-Admin-Key` header, and never added to a URL or printed. The smoke run requires the synthetic fixture to include product SKU `SAMPLE-RICE` and customer ID `1` (`Sample Khata Account`).

## Browser walkthrough

In the disposable verification copy, create the database without clobbering an existing path, then start with a throwaway key:

```sh
( set -C; cat data/db.example.json > data/db.json ) || { echo 'Database path exists; refusing to overwrite it'; exit 1; }
export ADMIN_KEY='replace-with-a-throwaway-browser-test-key'
npm start
```

Open `http://127.0.0.1:3000` in one browser tab. The app requests the key when it first loads private customer/report data; the key should be retained for that tab in session storage and reused for protected reads, writes, and invoice requests. A rejected key should be cleared after a 401 response. Stop this separately started browser server with Ctrl-C after the walkthrough; its database remains only in the disposable copy. Never enter a production key in a verification browser.

1. Confirm Sample Rice, Sample Ghee, and Sample Tea render. Check the inventory/audit view and available stock.
2. Add 2 Sample Rice and 1 Sample Tea, apply `WELCOME`, choose the existing `Sample Khata Account`, and submit as Khata. Confirm order history shows the order and stock decreases.
3. Open the invoice from order history. Confirm the browser uses the admin prompt and displays the invoice in a new tab; try the print action, then cancel the dialog.
4. In Khata, record a partial settlement using UPI or NEFT. Confirm the customer balance decreases and the settlement appears in the feed.
5. Create a second order with a walk-in name and cash payment. Cancel that completed order. Confirm its status changes and stock is restored once. Confirm a repeated cancellation does not restore stock again.
6. Open the dashboard and GST reconciliation. Confirm the active invoice is matched and the cancelled order is excluded from reconciliation.

There is no customer-creation endpoint. Use the synthetic Khata account for the credit/settlement flow and a walk-in name for a separate cash order. Do not take screenshots containing the admin key, real customer data, or a local database path. Record the browser and date if this walkthrough is actually completed; these instructions alone are not evidence that it ran.

## Release checklist

- [ ] Dependency installation completes in a fresh disposable copy; review and retain the generated lockfile if approved.
- [ ] `npm ci`, `npm audit`, and `npm test` complete; record exact output and runtime versions.
- [ ] HTTP smoke script completes against the locally running synthetic app.
- [ ] Browser walkthrough completes; record browser/version and date.
- [ ] `git diff --check` and JavaScript syntax checks pass.
- [ ] Review intended release files for secrets and private data. Do not inspect or include local `.env` or `data/db.json`.
- [ ] Confirm the original submitted checkout and its history remain untouched.
