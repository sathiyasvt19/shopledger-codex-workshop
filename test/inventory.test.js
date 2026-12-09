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
