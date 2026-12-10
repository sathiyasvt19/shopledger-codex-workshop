'use strict';

// Config is imported by unit tests that do not exercise authentication. This
// synthetic value is scoped to the test process and is never a real secret.
process.env.ADMIN_KEY = process.env.ADMIN_KEY || 'shopledger-test-only-key';
