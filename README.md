# ShopLedger

ShopLedger is a workshop starter application for retail billing, inventory, GST invoices, customer khata, settlements, and reporting. The workshop supplied the original application. This repository's documented contribution is analysis and repair of workshop tickets, regression coverage, release preparation, and documentation; it does not claim original authorship of the starter application.

## Requirements

- Node.js 18 or later and npm.
- Network access to install the two existing dependencies (`express` and `body-parser`).

The repository has no lockfile, so `npm install` resolves versions permitted by the ranges in `package.json`; installs are not pinned to an exact dependency graph.

## Run a local demo

1. Clone the repository and install dependencies:

   ```sh
   git clone https://github.com/sathiyasvt19/shopledger-codex-workshop.git
   cd shopledger-codex-workshop
   npm install
   ```

2. Set an administrator key in the shell. Node does not load `.env` files by itself:

   ```sh
   export ADMIN_KEY='replace-with-a-long-random-secret'
   ```

   Alternatively, copy `.env.example` to `.env`, edit it locally, and export its values into the current shell. Never commit `.env`.

3. Create the ignored local database from the committed synthetic fixture and start the server:

   ```sh
   ( set -C; cat data/db.example.json > data/db.json ) || { echo 'Database path exists; refusing to overwrite it'; exit 1; }
   npm start
   ```

4. Open <http://127.0.0.1:3000>. The fixture contains sample-only products and a sample khata account; its orders, settlements, and audit log start empty. Replace the sample shop profile in `config.js` before producing real invoices. Local database changes are private and are not included in Git.

The server binds to `127.0.0.1` by default. Set `HOST` only when you intend to expose it on another interface and have separately configured HTTPS, network access controls, and secret handling. This small application is intended for a trusted local demo, not direct public internet deployment.

## Security model

Order creation, cancellation, customer-directory reads, settlements, order-history reads, dashboard and GST-reconciliation reports, printable invoices, and `/api/admin/export` require the `X-Admin-Key` header. The browser prompts when protected data or an administrative action is needed and keeps the key in tab-scoped session storage. It sends the key only in a request header, never in a URL. Product catalog, coupon, and pricing-preview routes remain public so the POS can show products and calculate a cart before an order is submitted. Keep the server loopback-only unless you have separately configured HTTPS, network access controls, and secret handling.

There is no reset endpoint. The server writes the local JSON database synchronously; keep private backups before operating on valuable data.

## Tests

Run the deterministic synthetic-data test suite with:

```sh
npm test
```

Tests use in-memory fixtures or the committed synthetic `data/db.example.json`; they do not require `data/db.json` or `.env`. Route tests stub Express and the storage layer, so they exercise handlers but are not a full HTTP integration test. Runtime startup still requires installing the declared dependencies and setting `ADMIN_KEY`.

For disposable lockfile generation, dependency audit commands, real HTTP smoke checks, and a manual browser walkthrough, see [the release verification checklist](evidence/release-verification.md). Those runtime checks must be performed against a fresh copy initialized from the synthetic database fixture.
