'use strict';

process.env.ADMIN_KEY = process.env.ADMIN_KEY || 'pricing-test-key';

var assert = require('node:assert/strict');
var test = require('node:test');
var invoice = require('../lib/invoice');
var pricing = require('../lib/pricing');
var config = require('../config');
var tax = require('../lib/tax');

test('proportional coupon line allocations add up exactly to the cart discount', function () {
  var items = [
    { name: 'First', hsn: '1006', price: 0.05, qty: 1 },
    { name: 'Second', hsn: '1006', price: 0.05, qty: 1 }
  ];
  var totals = pricing.computeTotals(items, 'WELCOME');
  var figures = invoice.computeInvoiceFigures({ items: items, coupon: 'WELCOME' });

  assert.equal(totals.discount, 0.01);
  assert.equal(totals.lines.reduce(function (sum, line) { return sum + line.discount; }, 0), totals.discount);
  assert.ok(totals.lines.every(function (line) { return line.discount <= line.gross; }));
  assert.equal(figures.discount, totals.discount);
  assert.equal(figures.tax, totals.tax);
  assert.equal(figures.total, totals.total);
});

test('pricing and invoice use all configured GST slabs and the fallback rate', function () {
  var items = [
    { name: 'Rice', hsn: '1006', price: 100, qty: 1 },
    { name: 'Ghee', hsn: '0405', price: 100, qty: 1 },
    { name: 'Tea', hsn: '0902', price: 100, qty: 1 },
    { name: 'Unmapped', hsn: '9999', price: 100, qty: 1 }
  ];
  var pos = pricing.computeTotals(items, '');
  var figures = invoice.computeInvoiceFigures({ items: items, coupon: '' });

  assert.equal(pos.tax, 53);
  assert.equal(figures.tax, 53);
  assert.equal(figures.total, pos.total);
});

test('configured HSN rates match exact and extended HSN values by longest prefix', function () {
  assert.equal(tax.getRateForItem({ hsn: '1006' }), 0.05);
  assert.equal(tax.getRateForItem({ hsn: '10063010' }), 0.05);

  var slabs = config.tax.hsnSlabs;
  var previous12 = slabs['12'];
  var previous1234 = slabs['1234'];
  try {
    slabs['12'] = 5;
    slabs['1234'] = 12;
    assert.equal(tax.getRateForItem({ hsn: '12345678' }), 0.12);
    assert.equal(tax.getRateForItem({ hsn: '12999999' }), 0.05);
  } finally {
    if (previous12 === undefined) delete slabs['12']; else slabs['12'] = previous12;
    if (previous1234 === undefined) delete slabs['1234']; else slabs['1234'] = previous1234;
  }

  assert.equal(tax.getRateForItem({ hsn: '99999999' }), config.tax.defaultRate);
});

test('discount allocation stays exact near the supported safe-cent range', function () {
  var lines = [62498057766817.33, 25870076729530.44];
  var discount = 53993050044817.37;
  var toCents = function (value) { return Math.round((Number(value) + 1e-9) * 100); };
  var grossCents = lines.map(function (line) { return BigInt(toCents(line)); });
  var target = BigInt(toCents(discount));
  var denominator = grossCents.reduce(function (sum, cents) { return sum + cents; }, 0n);
  var exactShares = grossCents.map(function (cents) {
    return { cents: target * cents / denominator, remainder: target * cents % denominator };
  });
  var assigned = exactShares.reduce(function (sum, share) { return sum + share.cents; }, 0n);
  var left = Number(target - assigned);
  exactShares.map(function (share, index) { return { share: share, index: index }; })
    .sort(function (a, b) {
      if (a.share.remainder === b.share.remainder) return a.index - b.index;
      return a.share.remainder > b.share.remainder ? -1 : 1;
    })
    .slice(0, left)
    .forEach(function (entry) { exactShares[entry.index].cents += 1n; });

  var expected = exactShares.map(function (share) { return Number(share.cents) / 100; });
  var actual = require('../lib/discount-allocation')(lines, discount);

  assert.equal(exactShares.reduce(function (sum, share) { return sum + share.cents; }, 0n), target);
  assert.deepEqual(actual, expected);
});
