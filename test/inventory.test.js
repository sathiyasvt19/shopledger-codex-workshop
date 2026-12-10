'use strict';

var assert = require('node:assert/strict');
var test = require('node:test');

var inventory = require('../lib/inventory');
var orders = require('../lib/orders');

function fixture(stock, reserved, qty) {
  var product = {
    id: 1,
    name: 'Test product',
    stock: stock,
    reserved: reserved
  };
  var items = [{ id: product.id, name: product.name, qty: qty }];

  return {
    db: {
      products: [product],
      orders: [],
      customers: [],
      nextOrderId: 1001
    },
    items: items,
    product: product
  };
}

function reserveOrder(data) {
  var stockCheck = inventory.check(data.db.products, data.items);
  assert.equal(stockCheck.ok, true, stockCheck.msg);
  inventory.reserve(data.db.products, data.items);
  return orders.add(data.db, {
    customer: 'Test customer',
    paymentMode: 'cash',
    status: 'completed',
    items: data.items,
    subtotal: 0,
    discount: 0,
    tax: 0,
    total: 0
  });
}

test('inventory check accepts quantity equal to stock minus reserved', function () {
  var data = fixture(10, 3, 7);

  assert.deepEqual(inventory.check(data.db.products, data.items), { ok: true });
});

test('inventory check rejects quantity greater than stock minus reserved', function () {
  var data = fixture(10, 3, 8);

  var result = inventory.check(data.db.products, data.items);
  assert.equal(result.ok, false);
  assert.match(result.msg, /sellable available/);
});

test('cancelling a reserved order restores its deducted stock', function () {
  var data = fixture(10, 2, 3);
  var order = reserveOrder(data);

  assert.equal(data.product.stock, 7);
  var result = orders.cancel(data.db, order.id, 'Test cancellation');

  assert.equal(result.ok, true);
  assert.equal(data.product.stock, 10);
});

test('repeated cancellation fails and does not restore stock again', function () {
  var data = fixture(10, 2, 3);
  var order = reserveOrder(data);

  var firstResult = orders.cancel(data.db, order.id, 'First cancellation');
  assert.equal(firstResult.ok, true);
  var stockAfterFirstCancellation = data.product.stock;

  var secondResult = orders.cancel(data.db, order.id, 'Repeated cancellation');
  assert.equal(secondResult.ok, false);
  assert.equal(data.product.stock, stockAfterFirstCancellation);
});

test('cancellation leaves unrelated reserved stock unchanged', function () {
  var data = fixture(10, 4, 3);
  var order = reserveOrder(data);

  assert.equal(data.product.reserved, 4);
  var result = orders.cancel(data.db, order.id, 'Test cancellation');

  assert.equal(result.ok, true);
  assert.equal(data.product.reserved, 4);
});

test('cancellation rejects corrupt inventory without changing stock or order state', function () {
  var data = fixture(10, 0, 3);
  var order = reserveOrder(data);
  data.product.stock = NaN;
  var statusBefore = order.status;
  var auditBefore = data.db.auditLog && structuredClone(data.db.auditLog);

  var result = orders.cancel(data.db, order.id, 'Cancellation with corrupt stock');

  assert.equal(result.ok, false);
  assert.ok(Number.isNaN(data.product.stock));
  assert.equal(order.status, statusBefore);
  assert.deepEqual(data.db.auditLog, auditBefore);
});

var invalidInventoryValues = [
  ['NaN', NaN],
  ['infinity', Infinity],
  ['negative infinity', -Infinity],
  ['fractional', 1.5],
  ['negative', -1],
  ['unsafe integer', Number.MAX_SAFE_INTEGER + 1],
  ['nonnumeric', 'bad']
];

invalidInventoryValues.forEach(function (entry) {
  test('check, reserve and release reject invalid physical stock (' + entry[0] + ') without mutations', function () {
    var product = { id: 1, name: 'Corrupt stock', stock: entry[1], reserved: 0 };
    var products = [product];
    var items = [{ id: 1, qty: 1 }];
    var before = structuredClone(products);

    var checked = inventory.check(products, items);
    var reserved = inventory.reserve(products, items);
    var released = inventory.release(products, items);

    assert.equal(checked.ok, false);
    assert.equal(checked.invalid, true);
    assert.equal(reserved && reserved.ok, false);
    assert.equal(released && released.ok, false);
    assert.deepEqual(products, before);
  });

  test('check, reserve and release reject invalid reserved stock (' + entry[0] + ') without mutations', function () {
    var product = { id: 1, name: 'Corrupt reserved stock', stock: 5, reserved: entry[1] };
    var products = [product];
    var items = [{ id: 1, qty: 1 }];
    var before = structuredClone(products);

    var checked = inventory.check(products, items);
    var reserved = inventory.reserve(products, items);
    var released = inventory.release(products, items);

    assert.equal(checked.ok, false);
    assert.equal(checked.invalid, true);
    assert.equal(reserved && reserved.ok, false);
    assert.equal(released && released.ok, false);
    assert.deepEqual(products, before);
  });
});

test('rejects reserved stock greater than physical stock without mutation', function () {
  var products = [{ id: 1, name: 'Over-reserved', stock: 3, reserved: 4 }];
  var before = structuredClone(products);

  assert.equal(inventory.check(products, [{ id: 1, qty: 1 }]).ok, false);
  var reserved = inventory.reserve(products, [{ id: 1, qty: 1 }]);
  var released = inventory.release(products, [{ id: 1, qty: 1 }]);
  assert.equal(reserved && reserved.ok, false);
  assert.equal(released && released.ok, false);
  assert.deepEqual(products, before);
});
