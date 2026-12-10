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

test('invoice figures match pricing for synthetic orders', function () {
  const orders = [
    {
      coupon: '',
      items: [
        { name: 'Rice', hsn: '1006', price: 100, qty: 2 },
        { name: 'Tea', hsn: '0902', price: 50, qty: 1 }
      ]
    },
    {
      coupon: 'SAVE10',
      items: [{ name: 'Rice', hsn: '1006', price: 1000, qty: 1 }]
    }
  ];

  orders.forEach(function (order) {
    const figures = invoice.computeInvoiceFigures(order);
    const pos = pricing.computeTotals(order.items, order.coupon);
    assert.equal(figures.subtotal, pos.subtotal);
    assert.equal(figures.discount, pos.discount);
    assert.equal(figures.tax, pos.tax);
    assert.equal(figures.total, pos.total);
  });
});

test('invoice escapes untrusted order IDs and product names in rendered HTML', function () {
  const orderId = '<img src=x onerror=alert(1)>';
  const productName = '<svg onload=alert(2)>';
  const html = invoice.render({
    id: orderId,
    date: '01/01/2022',
    items: [{ name: productName, hsn: '1006', price: 10, qty: 1 }]
  });

  assert.equal(html.includes(orderId), false);
  assert.equal(html.includes(productName), false);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html, /&lt;svg onload=alert\(2\)&gt;/);
});
