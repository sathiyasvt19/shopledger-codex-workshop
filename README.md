# ShopLedger

ShopLedger is a small Express application for inventory, billing, and a customer ledger.

## Setup

1. Install Node.js and npm, then run `npm install`.
2. Copy `.env.example` to `.env` and replace `ADMIN_KEY` with a long, random secret. Keep `.env` private; it is ignored by Git. `PORT` is optional and defaults to `3000`. Node does not load `.env` files by itself, so export the values into your shell before starting:

   ```sh
   set -a
   . ./.env
   set +a
   ```
3. Initialize a local database with the committed empty template:

   ```sh
   mkdir -p data
   cp data/db.example.json data/db.json
   ```

   `data/db.json` is ignored by Git. The application reads it at request time and writes changes directly to it, so keep backups private and never commit it. The template contains no customer or transaction records. Add your own products and records through the application.
4. Review and replace the clearly labelled demo shop profile in `config.js` before producing invoices or operating the application.
5. In the same shell where you loaded `.env`, start the server with `npm start`, then open `http://localhost:3000` (or the port you configured).

The admin export and reset endpoints use `ADMIN_KEY`. Keep that credential private and set it in the runtime environment wherever the app is deployed.

## Local tests

Set `ADMIN_KEY` in the environment before running the Node test files. The current invoice tests read `data/db.json`, so initialize it first; those checks use whatever local database is present. Keep any real local data private. The available suites are `node --test test/invoice.test.js`, `node --test test/inventory.test.js`, and `node --test tests/test/orders-ledger.test.js`.
