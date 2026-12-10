# Evaluator demo walkthrough

This walkthrough uses only the synthetic records from `data/db.example.json`. It has not been recorded as a screenshot or executed as a browser session in the current hardening environment; runtime dependencies were unavailable here. The steps below describe a reproducible evaluator run, not captured evidence.

## Setup

Follow the README setup, use a throwaway `ADMIN_KEY`, and copy the synthetic database fixture to the ignored local database path. Keep the app bound to its default loopback address. Open the app in one browser tab.

## Suggested 3-minute flow

1. **Retail checkout and tax** — In New Order, add 2 Sample Rice and 1 Sample Tea, choose the `WELCOME` promo, and place a cash order. Enter the test admin key when prompted. Explain the live subtotal, proportional coupon allocation, item HSN GST, and stock deduction. The server validates the same integer quantities before checking and reserving stock.
2. **Invoice and order history** — Open Order History, show the new order, and open its printable invoice. Compare the displayed totals with Inventory & GST Audit. The synthetic fixture has no prior orders, so this comparison starts with the order just created.
3. **Khata and settlement** — Create a separate order using `Sample Khata Account` and `Khata` payment mode. Show the customer balance increase, then record a partial settlement and show the balance decrease.
4. **Cancellation and inventory** — Cancel a completed sample order and show its stock restoration and cancelled status. A second cancellation should be rejected and must not restore stock twice.
5. **Engineering proof** — Run `npm test` from a fresh clone and point evaluators to the test-first regressions for duplicate-line stock limits, invalid quantities/prices, unauthenticated write rejection, UI text rendering, date validation, exact-cent coupon allocation, and atomic file replacement.

For a clean rerun, use a fresh disposable clone and a new local fixture copy. Never include the resulting local database or admin key in screenshots or repository artifacts.
