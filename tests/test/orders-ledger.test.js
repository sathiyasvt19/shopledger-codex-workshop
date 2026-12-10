'use strict';

process.env.ADMIN_KEY = process.env.ADMIN_KEY || 'ledger-test-key';

var assert = require('node:assert/strict');
var test = require('node:test');

var orders = require('../../lib/orders');
var ledger = require('../../lib/ledger');

function ledgerFixture() {
  return {
    nextSettlementId: 900,
    customers: [{
      id: 7,
      name: 'Test Customer',
      openingBalance: 100,
      totalBilled: 250,
      totalSettled: 25,
      balance: 325
    }],
    settlements: [{
      id: 899,
      customerId: 7,
      customerName: 'Test Customer',
      date: '01/01/2022',
      amount: 25,
      mode: 'cash',
      note: 'Opening test settlement'
    }]
  };
}

function orderFixture() {
  return {
    orders: [
      { id: 1, date: '30/12/2021' },
      { id: 2, date: '31/12/2021' },
      { id: 3, date: '01/01/2022' },
      { id: 4, date: '15/01/2022' },
      { id: 5, date: '01/02/2022' },
      { id: 6, date: '02/02/2022' }
    ]
  };
}

test('orders are listed newest first across DD/MM/YYYY month and year boundaries', function () {
  var result = orders.list(orderFixture());

  assert.deepEqual(result.map(function (order) { return order.id; }), [6, 5, 4, 3, 2, 1]);
});

test('from and to filters include boundary dates across month and year boundaries', function () {
  var result = orders.list(orderFixture(), {
    from: '31/12/2021',
    to: '01/02/2022'
  });

  assert.deepEqual(result.map(function (order) { return order.id; }), [5, 4, 3, 2]);
});

test('positive numeric settlement amounts update totals and balance', function () {
  var db = ledgerFixture();
  var result = ledger.recordSettlement(db, 7, 50, 'cash', 'numeric amount');

  assert.equal(result.ok, true);
  assert.equal(result.customer.totalSettled, 75);
  assert.equal(result.customer.balance, 275);
  assert.equal(db.settlements.length, 2);
  assert.equal(db.settlements[0].amount, 50);
  assert.equal(db.nextSettlementId, 901);
});

test('positive numeric-string settlement amounts are converted without string concatenation', function () {
  var db = ledgerFixture();
  var result = ledger.recordSettlement(db, 7, '50', 'cash', 'numeric string amount');

  assert.equal(result.ok, true);
  assert.equal(typeof result.customer.totalSettled, 'number');
  assert.equal(result.customer.totalSettled, 75);
  assert.equal(typeof result.customer.balance, 'number');
  assert.equal(result.customer.balance, 275);
  assert.equal(typeof db.settlements[0].amount, 'number');
  assert.equal(db.settlements[0].amount, 50);
});

test('accepts exact-cent numeric strings and records a numeric currency amount', function () {
  var db = ledgerFixture();
  var result = ledger.recordSettlement(db, 7, '50.25', 'cash', 'cents');

  assert.equal(result.ok, true);
  assert.equal(result.customer.totalSettled, 75.25);
  assert.equal(result.customer.balance, 274.75);
  assert.equal(db.settlements[0].amount, 50.25);
  assert.equal(typeof db.settlements[0].amount, 'number');
});

[
  ['fractional cent string', '50.001'],
  ['fractional cent number', 50.001],
  ['unsafe cents', Number.MAX_SAFE_INTEGER]
].forEach(function (entry) {
  test('rejects ' + entry[0] + ' without mutating ledger data', function () {
    var db = ledgerFixture();
    var before = JSON.parse(JSON.stringify(db));
    var result = ledger.recordSettlement(db, 7, entry[1], 'cash', 'invalid precision');

    assert.equal(result.ok, false);
    assert.deepEqual(db, before);
  });
});

[
  ['zero', 0],
  ['negative', -1],
  ['empty', ''],
  ['nonnumeric', 'not-a-number'],
  ['NaN', NaN],
  ['infinite', Infinity]
].forEach(function (entry) {
  test('rejects ' + entry[0] + ' settlement amount without mutating ledger data', function () {
    var db = ledgerFixture();
    var before = JSON.parse(JSON.stringify(db));
    var result = ledger.recordSettlement(db, 7, entry[1], 'cash', 'invalid amount');

    assert.equal(result.ok, false);
    assert.deepEqual(db, before);
  });
});

test('accepts a numeric string settlement for a synthetic customer', function () {
  var db = ledgerFixture();
  var result = ledger.recordSettlement(db, 7, '50', 'cash', 'Synthetic test settlement');

  assert.equal(result.ok, true);
  assert.equal(typeof result.customer.balance, 'number');
  assert.equal(result.customer.balance, 275);
  assert.equal(result.customer.totalSettled, 75);
});

['cash', 'upi', 'neft'].forEach(function (mode) {
  test('accepts documented settlement method ' + mode, function () {
    var db = ledgerFixture();
    var result = ledger.recordSettlement(db, 7, '20.25', mode, 'test note');

    assert.equal(result.ok, true);
    assert.equal(result.settlement.mode, mode);
  });
});

[
  ['unsupported method', 'cheque', 'valid note'],
  ['object method', {}, 'valid note'],
  ['numeric note', 'cash', 7],
  ['oversized note', 'cash', 'x'.repeat(201)]
].forEach(function (entry) {
  test('rejects ' + entry[0] + ' without any ledger mutation', function () {
    var db = ledgerFixture();
    var before = structuredClone(db);
    var result = ledger.recordSettlement(db, 7, '20.25', entry[1], entry[2]);

    assert.equal(result.ok, false);
    assert.deepEqual(db, before);
  });
});

[
  ['opening balance', 'openingBalance', 10.001],
  ['opening balance overflow', 'openingBalance', Number.MAX_SAFE_INTEGER],
  ['billed total', 'totalBilled', Infinity],
  ['billed total fractional cents', 'totalBilled', 1.001],
  ['billed total negative', 'totalBilled', -1],
  ['explicit null opening balance', 'openingBalance', null],
  ['explicit null billed total', 'totalBilled', null],
  ['explicit null settled total', 'totalSettled', null]
].forEach(function (entry) {
  test('rejects corrupt stored ' + entry[0] + ' without any ledger mutation', function () {
    var db = ledgerFixture();
    db.customers[0][entry[1]] = entry[2];
    var before = structuredClone(db);
    var result = ledger.recordSettlement(db, 7, '20.25', 'cash', 'test note');

    assert.equal(result.ok, false);
    assert.deepEqual(db, before);
  });
});
