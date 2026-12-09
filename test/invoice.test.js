const test = require('node:test');
const assert = require('node:assert/strict');
const invoice = require('../lib/invoice');
const pricing = require('../lib/pricing');

test('invoice uses each line HSN GST slab and matches POS GST without a coupon', function () {
  const order = {
    coupon: '',
    items: [
      { name: 'Rice', sku: 'RICE', hsn: '1006', price: 100, qty: 1 },
      { name: 'Tea', sku: 'TEA', hsn: '0902', price: 100, qty: 1 }
    ]
  };

  const figures = invoice.computeInvoiceFigures(order);
  assert.deepEqual(figures, {
    subtotal: 200,
    discount: 0,
    tax: 23,
    cgst: 11.5,
    sgst: 11.5,
    total: 223,
    rows: [
      { name: 'Rice', sku: 'RICE', hsn: '1006', qty: 1, price: 100, gstPercent: 5, line: 100, lineTax: 5 },
      { name: 'Tea', sku: 'TEA', hsn: '0902', qty: 1, price: 100, gstPercent: 18, line: 100, lineTax: 18 }
    ]
  });
  const pos = pricing.computeTotals(order.items, order.coupon);
  assert.equal(figures.tax, pos.tax);
  assert.equal(figures.total, pos.total);
});

test('invoice applies coupon to subtotal and calculates GST on discounted taxable value', function () {
  const order = {
    coupon: 'SAVE10',
    items: [{ name: 'Rice', hsn: '1006', price: 1000, qty: 1 }]
  };
  const figures = invoice.computeInvoiceFigures(order);
  const pos = pricing.computeTotals(order.items, order.coupon);

  assert.equal(figures.discount, 100);
  assert.equal(figures.tax, 45);
  assert.equal(figures.total, 945);
  assert.equal(figures.tax, pos.tax);
  assert.equal(figures.total, pos.total);
});

test('invoice figures match pricing and stored figures for seed orders', function () {
  const db = require('../data/db.json');
  db.orders.forEach(function (order) {
    const figures = invoice.computeInvoiceFigures(order);
    const pos = pricing.computeTotals(order.items, order.coupon);
    assert.equal(figures.subtotal, pos.subtotal, 'subtotal for order ' + order.id);
    assert.equal(figures.discount, pos.discount, 'discount for order ' + order.id);
    assert.equal(figures.tax, pos.tax, 'GST for order ' + order.id);
    assert.equal(figures.total, pos.total, 'total for order ' + order.id);
    assert.equal(figures.total, order.total, 'stored total for order ' + order.id);
  });
});
