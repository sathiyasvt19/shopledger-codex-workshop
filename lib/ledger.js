var dates = require('./dates');

function round2(n) {
  return Math.round((Number(n) + 1e-9) * 100) / 100;
}

function findCustomer(db, id) {
  if (!id || !db.customers) return null;
  for (var i = 0; i < db.customers.length; i++) {
    if (db.customers[i].id == id) return db.customers[i];
  }
  return null;
}

function parseMoneyCents(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  var text = String(value).trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return null;

  var parts = text.split('.');
  var whole = Number(parts[0]);
  var fractional = parts[1] || '';
  var cents = whole * 100 + Number((fractional + '00').slice(0, 2));
  return Number.isSafeInteger(cents) ? cents : null;
}

function parseStoredMoneyCents(value, allowNegative) {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  var text = String(value).trim();
  var pattern = allowNegative ? /^-?\d+(?:\.\d{1,2})?$/ : /^\d+(?:\.\d{1,2})?$/;
  if (!pattern.test(text)) return null;

  var negative = text.charAt(0) === '-';
  var unsigned = negative ? text.slice(1) : text;
  var parts = unsigned.split('.');
  var cents = BigInt(parts[0]) * 100n + BigInt(((parts[1] || '') + '00').slice(0, 2));
  if (negative) cents = -cents;
  if (cents > BigInt(Number.MAX_SAFE_INTEGER) || cents < BigInt(Number.MIN_SAFE_INTEGER)) return null;
  return Number(cents);
}

function inSafeIntegerRange(value) {
  return value <= BigInt(Number.MAX_SAFE_INTEGER) && value >= BigInt(Number.MIN_SAFE_INTEGER);
}

exports.findCustomer = findCustomer;

exports.listCustomers = function (db) {
  return (db.customers || []).map(function (c) {
    return {
      id: c.id,
      name: c.name,
      phone: c.phone,
      type: c.type || 'Retail',
      gstin: c.gstin || '',
      creditLimit: c.creditLimit || 5000,
      openingBalance: c.openingBalance || 0,
      totalBilled: c.totalBilled || 0,
      totalSettled: c.totalSettled || 0,
      balance: round2((c.openingBalance || 0) + (c.totalBilled || 0) - (c.totalSettled || 0))
    };
  });
};

// Called when an order is placed with paymentMode === 'khata'
exports.chargeOrderToKhata = function (db, customerId, orderTotal) {
  var c = findCustomer(db, customerId);
  if (!c) return { ok: false, error: 'Customer account not found for Khata billing' };

  var openingCents = parseStoredMoneyCents(c.openingBalance === undefined ? 0 : c.openingBalance, true);
  var billedCents = parseMoneyCents(c.totalBilled === undefined ? 0 : c.totalBilled);
  var settledCents = parseMoneyCents(c.totalSettled === undefined ? 0 : c.totalSettled);
  var orderCents = parseMoneyCents(orderTotal);
  if (openingCents === null || billedCents === null || settledCents === null || orderCents === null) {
    return { ok: false, error: 'Khata account contains an unsupported currency amount' };
  }

  var currentCents = BigInt(openingCents) + BigInt(billedCents) - BigInt(settledCents);
  var projectedCents = currentCents + BigInt(orderCents);
  if (!inSafeIntegerRange(currentCents) || !inSafeIntegerRange(projectedCents) ||
      billedCents > Number.MAX_SAFE_INTEGER - orderCents) {
    return { ok: false, error: 'Khata account would exceed the supported currency range' };
  }
  var projected = Number(projectedCents) / 100;

  if (c.creditLimit && projected > c.creditLimit) {
    return {
      ok: false,
      error: 'Khata credit limit exceeded for ' + c.name + ' (Limit: ₹' + c.creditLimit + ', Projected: ₹' + projected.toFixed(2) + ')'
    };
  }

  c.totalBilled = (billedCents + orderCents) / 100;
  c.balance = Number(projectedCents) / 100;
  return { ok: true, customer: c };
};

exports.reverseOrderDebit = function (db, customerId, orderTotal) {
  var c = findCustomer(db, customerId);
  if (!c) return;
  c.totalBilled = Math.max(0, round2((c.totalBilled || 0) - Number(orderTotal)));
  c.balance = round2((c.openingBalance || 0) + c.totalBilled - (c.totalSettled || 0));
};

// Records a customer payment settling their outstanding Khata balance
exports.recordSettlement = function (db, customerId, amount, mode, note) {
  mode = mode === undefined ? 'upi' : mode;
  note = note === undefined ? '' : note;
  if (typeof mode !== 'string' || ['cash', 'upi', 'neft'].indexOf(mode.toLowerCase()) === -1) {
    return { ok: false, error: 'Settlement method must be cash, upi, or neft' };
  }
  mode = mode.toLowerCase();
  if (typeof note !== 'string' || note.length > 200) {
    return { ok: false, error: 'Settlement note must be text of at most 200 characters' };
  }

  var c = findCustomer(db, customerId);
  if (!c) return { ok: false, error: 'Customer not found' };

  var amountCents = parseMoneyCents(amount);
  if (amountCents === null || amountCents <= 0) {
    return { ok: false, error: 'Settlement amount must be positive and no more than two decimal places' };
  }

  var settledCents = parseMoneyCents(c.totalSettled === undefined ? 0 : c.totalSettled);
  var openingCents = parseStoredMoneyCents(c.openingBalance === undefined ? 0 : c.openingBalance, true);
  var billedCents = parseMoneyCents(c.totalBilled === undefined ? 0 : c.totalBilled);
  if (settledCents === null || openingCents === null || billedCents === null ||
      settledCents > Number.MAX_SAFE_INTEGER - amountCents) {
    return { ok: false, error: 'Settlement would exceed the supported ledger amount range' };
  }

  var newSettledCents = BigInt(settledCents) + BigInt(amountCents);
  var newBalanceCents = BigInt(openingCents) + BigInt(billedCents) - newSettledCents;
  if (!inSafeIntegerRange(newSettledCents) || !inSafeIntegerRange(newBalanceCents)) {
    return { ok: false, error: 'Settlement would exceed the supported ledger amount range' };
  }

  var numericAmount = amountCents / 100;
  c.totalSettled = Number(newSettledCents) / 100;
  c.balance = Number(newBalanceCents) / 100;

  var entry = {
    id: db.nextSettlementId++,
    customerId: c.id,
    customerName: c.name,
    date: dates.today(),
    amount: numericAmount,
    mode: mode,
    note: note || 'Khata settlement'
  };

  if (!db.settlements) db.settlements = [];
  db.settlements.unshift(entry);

  return {
    ok: true,
    settlement: entry,
    customer: c
  };
};
