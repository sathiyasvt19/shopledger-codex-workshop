'use strict';

var assert = require('node:assert/strict');
var fs = require('node:fs');
var path = require('node:path');
var test = require('node:test');

test('first-run database template contains synthetic products and a demo ledger customer', function () {
  var fixturePath = path.join(__dirname, '..', 'data', 'db.example.json');
  var fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));

  assert.ok(fixture.products.length > 0);
  assert.ok(fixture.customers.length > 0);
  assert.equal(fixture.orders.length, 0);
  assert.equal(fixture.settlements.length, 0);
  assert.equal(fixture.auditLog.length, 0);
  fixture.products.forEach(function (product) {
    assert.match(product.name, /^Sample /);
    assert.ok(Number.isFinite(product.price) && product.price > 0);
  });
  fixture.customers.forEach(function (customer) {
    assert.match(customer.name, /^Sample /);
    assert.equal(customer.phone || '', '');
  });
});
