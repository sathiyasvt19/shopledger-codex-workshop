'use strict';

process.env.ADMIN_KEY = process.env.ADMIN_KEY || 'inventory-test-key';

var assert = require('node:assert/strict');
var Module = require('node:module');
var test = require('node:test');
var store = require('../lib/store');
var inventory = require('../lib/inventory');
var orders = require('../lib/orders');
var reports = require('../lib/reports');

var database;
var writeCount;
var auditCount;
var originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'express') {
    return {
      Router: function () {
        var router = { stack: [] };
        ['get', 'post'].forEach(function (method) {
          router[method] = function (path) {
            var handlers = Array.prototype.slice.call(arguments, 1);
            var methods = {};
            methods[method] = true;
            router.stack.push({
              route: {
                path: path,
                methods: methods,
                stack: handlers.map(function (handle) { return { handle: handle }; })
              }
            });
          };
        });
        return router;
      }
    };
  }
  return originalLoad.call(this, request, parent, isMain);
};
var ordersRouter = require('../routes/orders');
Module._load = originalLoad;
var createOrderRoute = ordersRouter.stack.filter(function (layer) {
  return layer.route && layer.route.path === '/orders' && layer.route.methods.post;
})[0].route;

store.read = function () {
  return database;
};

store.write = function () {
  writeCount++;
};

store.appendAudit = function (db, action, details) {
  auditCount++;
  db.auditLog.unshift({ action: action, details: details });
};

function resetDatabase() {
  database = {
    products: [
      { id: 10, sku: 'P10', name: 'Product 10', hsn: '1006', price: 10, stock: 5, reserved: 0 },
      { id: 11, sku: 'P11', name: 'Product 11', hsn: '1006', price: 10, stock: 4, reserved: 0 }
    ],
    customers: [{
      id: 7,
      name: 'Test Customer',
      creditLimit: 10000,
      openingBalance: 0,
      totalBilled: 0,
      totalSettled: 0,
      balance: 0
    }],
    orders: [],
    settlements: [],
    auditLog: [],
    nextOrderId: 1001,
    nextSettlementId: 501
  };
  writeCount = 0;
  auditCount = 0;
}

function postOrder(items, extraBody) {
  var response = {};
  var res = {
    status: function (code) {
      response.status = code;
      return this;
    },
    json: function (body) {
      response.body = body;
      return this;
    }
  };
  var req = {
    body: Object.assign({ items: items, paymentMode: 'khata', customerId: 7 }, extraBody || {}),
    headers: { 'x-admin-key': process.env.ADMIN_KEY },
    get: function (name) { return this.headers[name.toLowerCase()]; }
  };

  function nextHandler(index) {
    if (index >= createOrderRoute.stack.length) return;
    createOrderRoute.stack[index].handle(req, res, function (error) {
      if (error) throw error;
      nextHandler(index + 1);
    });
  }

  nextHandler(0);

  return response;
}

test('rejects duplicate product lines whose combined quantity exceeds stock without mutations', function () {
  resetDatabase();
  var before = JSON.parse(JSON.stringify(database));

  var response = postOrder([
    { id: 10, qty: 3 },
    { id: 10, qty: 3 }
  ]);

  assert.equal(response.status, 409);
  assert.match(response.body.error, /out of stock/);
  assert.deepEqual(database, before);
  assert.equal(writeCount, 0);
  assert.equal(auditCount, 0);
});

test('accepts duplicate product lines whose combined quantity exactly equals stock', function () {
  resetDatabase();

  var response = postOrder([
    { id: 10, qty: '2' },
    { id: '10', qty: '3' }
  ]);

  assert.equal(response.status, 201);
  assert.equal(database.products[0].stock, 0);
  assert.equal(database.orders.length, 1);
  assert.equal(database.customers[0].totalBilled, 52.5);
  assert.equal(auditCount, 1);
  assert.equal(writeCount, 1);
});

test('accepts duplicate product lines whose combined quantity is below stock', function () {
  resetDatabase();

  var response = postOrder([
    { id: 10, qty: 1 },
    { id: 10, qty: 2 }
  ]);

  assert.equal(response.status, 201);
  assert.equal(database.products[0].stock, 2);
  assert.equal(database.orders.length, 1);
  assert.equal(auditCount, 1);
  assert.equal(writeCount, 1);
});

test('continues to accept quantities across different product IDs', function () {
  resetDatabase();

  var response = postOrder([
    { id: 10, qty: 3 },
    { id: 11, qty: 2 }
  ]);

  assert.equal(response.status, 201);
  assert.equal(database.products[0].stock, 2);
  assert.equal(database.products[1].stock, 2);
  assert.equal(database.orders.length, 1);
  assert.equal(auditCount, 1);
  assert.equal(writeCount, 1);
});

test('defaults an omitted quantity to one', function () {
  resetDatabase();

  var response = postOrder([{ id: 10 }]);

  assert.equal(response.status, 201);
  assert.equal(response.body.items[0].qty, 1);
  assert.equal(database.products[0].stock, 4);
});

test('rejects an explicitly undefined quantity without mutations', function () {
  assertRejectedQuantity(undefined);
});

[
  ['NaN', NaN],
  ['infinity', Infinity],
  ['negative infinity', -Infinity],
  ['unsafe integer', Number.MAX_SAFE_INTEGER + 1],
  ['zero', 0],
  ['negative', -1],
  ['decimal number', 1.5],
  ['empty string', ''],
  ['non-numeric text', 'not-a-number'],
  ['infinity string', 'Infinity'],
  ['decimal string', '1.5'],
  ['null', null]
].forEach(function (entry) {
  test('rejects explicit ' + entry[0] + ' quantity without mutations', function () {
    assertRejectedQuantity(entry[1]);
  });
});

function assertRejectedQuantity(quantity) {
  resetDatabase();
  var before = JSON.parse(JSON.stringify(database));

  var response = postOrder([{ id: 10, qty: quantity }]);

  assert.equal(response.status, 400);
  assert.match(response.body.error, /positive safe integer/);
  assert.deepEqual(database, before);
  assert.equal(writeCount, 0);
  assert.equal(auditCount, 0);
}

test('rejects duplicate quantities whose aggregate exceeds the safe-integer limit without mutations', function () {
  resetDatabase();
  database.products[0].stock = Number.MAX_SAFE_INTEGER;
  var before = JSON.parse(JSON.stringify(database));

  var response = postOrder([
    { id: 10, qty: Number.MAX_SAFE_INTEGER },
    { id: '10', qty: 1 }
  ]);

  assert.equal(response.status, 400);
  assert.match(response.body.error, /safe integer/);
  assert.deepEqual(database, before);
  assert.equal(writeCount, 0);
  assert.equal(auditCount, 0);
});

test('rejects a missing product before changing database state', function () {
  resetDatabase();
  var before = JSON.parse(JSON.stringify(database));

  var response = postOrder([{ id: 999, qty: 1 }]);

  assert.equal(response.status, 400);
  assert.match(response.body.error, /Unknown product ID/);
  assert.deepEqual(database, before);
  assert.equal(writeCount, 0);
  assert.equal(auditCount, 0);
});

test('stock validation and reservation receive identical validated quantities', function () {
  resetDatabase();
  var originalCheck = inventory.check;
  var originalReserve = inventory.reserve;
  var checkedItems;
  var reservedItems;

  inventory.check = function (products, items) {
    checkedItems = JSON.parse(JSON.stringify(items));
    return originalCheck(products, items);
  };
  inventory.reserve = function (products, items) {
    reservedItems = JSON.parse(JSON.stringify(items));
    return originalReserve(products, items);
  };

  var response;
  try {
    response = postOrder([
      { id: '10', qty: '2' },
      { id: 10, qty: 1 }
    ]);
  } finally {
    inventory.check = originalCheck;
    inventory.reserve = originalReserve;
  }

  assert.equal(response.status, 201);
  assert.deepEqual(checkedItems, reservedItems);
  assert.deepEqual(checkedItems.map(function (item) { return item.qty; }), [2, 1]);
  assert.equal(database.products[0].stock, 2);
});

test('rejects invalid product prices before mutating any order or ledger state', function () {
  [NaN, Infinity, -1, 1.001, 'not-money'].forEach(function (price) {
    resetDatabase();
    database.products[0].price = price;
    var before = structuredClone(database);

    var response = postOrder([{ id: 10, qty: 1 }]);

    assert.equal(response.status, 400, String(price));
    assert.deepEqual(database, before, String(price));
    assert.equal(writeCount, 0, String(price));
    assert.equal(auditCount, 0, String(price));
  });
});

[
  ['NaN stock', NaN, 0],
  ['infinite stock', Infinity, 0],
  ['fractional stock', 2.5, 0],
  ['negative stock', -1, 0],
  ['unsafe stock', Number.MAX_SAFE_INTEGER + 1, 0],
  ['NaN reserved', 5, NaN],
  ['fractional reserved', 5, 1.5],
  ['negative reserved', 5, -1],
  ['reserved beyond stock', 2, 3]
].forEach(function (entry) {
  test('rejects corrupt inventory ' + entry[0] + ' without an order mutation', function () {
    resetDatabase();
    database.products[0].stock = entry[1];
    database.products[0].reserved = entry[2];
    var before = structuredClone(database);

    var response = postOrder([{ id: 10, qty: 1 }]);

    assert.equal(response.status, 400);
    assert.deepEqual(database, before);
    assert.equal(writeCount, 0);
    assert.equal(auditCount, 0);
  });
});

test('normalizes a valid numeric-string catalog price to a number on the order', function () {
  resetDatabase();
  database.products[0].price = '10.25';

  var response = postOrder([{ id: 10, qty: 1 }]);

  assert.equal(response.status, 201);
  assert.equal(response.body.items[0].price, 10.25);
  assert.equal(typeof response.body.items[0].price, 'number');
});

test('sequential synchronous requests in a concurrency burst cannot oversell shared stock', async function () {
  resetDatabase();

  var responses = await Promise.all([
    Promise.resolve().then(function () { return postOrder([{ id: 10, qty: 3 }]); }),
    Promise.resolve().then(function () { return postOrder([{ id: 10, qty: 3 }]); })
  ]);

  assert.deepEqual(responses.map(function (response) { return response.status; }).sort(), [201, 409]);
  assert.equal(database.products[0].stock, 2);
  assert.equal(database.orders.length, 1);
  assert.equal(writeCount, 1);
});

test('persists normalized order status so reports and status filters agree', function () {
  [['PENDING', 'pending'], ['CoMpLeTeD', 'completed']].forEach(function (entry) {
    resetDatabase();
    var response = postOrder([{ id: 10, qty: 1 }], { status: entry[0] });

    assert.equal(response.status, 201);
    assert.equal(database.orders[0].status, entry[1]);
    assert.equal(orders.list(database, { status: entry[1] }).length, 1);
    assert.equal(reports.getDashboardSummary(database).pendingCount, entry[1] === 'pending' ? 1 : 0);
  });
});

[
  ['cancelled status', { status: 'cancelled' }],
  ['unknown status', { status: 'archived' }],
  ['non-string payment mode', { paymentMode: {} }],
  ['unknown payment mode', { paymentMode: 'wire' }],
  ['non-string customer name', { customer: {} }]
].forEach(function (entry) {
  test('rejects ' + entry[0] + ' without mutating state', function () {
    resetDatabase();
    var before = structuredClone(database);

    var response = postOrder([{ id: 10, qty: 1 }], entry[1]);

    assert.equal(response.status, 400);
    assert.deepEqual(database, before);
    assert.equal(writeCount, 0);
    assert.equal(auditCount, 0);
  });
});

test('inventory helper rejects invalid quantities and unsafe duplicate totals', function () {
  var products = [{ id: 10, name: 'Product 10', stock: Number.MAX_SAFE_INTEGER, reserved: 0 }];
  [NaN, undefined, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1, 0, -1, 1.5, '', 'not-a-number', null].forEach(function (qty) {
    var result = inventory.check(products, [{ id: 10, qty: qty }]);
    assert.equal(result.ok, false, String(qty));
    assert.equal(result.invalid, true, String(qty));
  });

  assert.deepEqual(inventory.check(products, [{ id: 10, qty: Number.MAX_SAFE_INTEGER }]), { ok: true });

  var overflow = inventory.check(products, [
    { id: 10, qty: Number.MAX_SAFE_INTEGER },
    { id: '10', qty: 1 }
  ]);
  assert.equal(overflow.ok, false);
  assert.equal(overflow.invalid, true);
});
