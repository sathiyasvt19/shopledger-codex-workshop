'use strict';

process.env.ADMIN_KEY = 'security-test-admin-key';

var assert = require('node:assert/strict');
var Module = require('node:module');
var test = require('node:test');
var store = require('../lib/store');

function expressStub() {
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

var originalLoad = Module._load;
var savedExpressStub = expressStub();
Module._load = function (request, parent, isMain) {
  if (request === 'express') return savedExpressStub;
  return originalLoad.call(this, request, parent, isMain);
};
var orderRoutes = require('../routes/orders');
var customerRoutes = require('../routes/customers');
var reportRoutes = require('../routes/reports');
Module._load = originalLoad;

var database;
var writeCount;
var auditCount;

store.read = function () { return database; };
store.write = function () { writeCount++; };
store.appendAudit = function (db, action, details) {
  auditCount++;
  db.auditLog.unshift({ action: action, details: details });
};

function resetDatabase() {
  database = {
    products: [{ id: 1, sku: 'P1', name: 'Test Product', hsn: '1006', price: 10, stock: 5, reserved: 0 }],
    customers: [{ id: 7, name: 'Test Customer', creditLimit: 1000, openingBalance: 0, totalBilled: 0, totalSettled: 0, balance: 0 }],
    orders: [{ id: 10, date: '01/01/2022', customer: 'Test Customer', customerId: 7, paymentMode: 'cash', status: 'completed', items: [{ id: 1, name: 'Test Product', sku: 'P1', hsn: '1006', gstPercent: 5, price: 10, qty: 1 }], subtotal: 10, discount: 0, tax: 0.5, total: 10.5 }],
    settlements: [],
    auditLog: [],
    nextOrderId: 11,
    nextSettlementId: 1
  };
  writeCount = 0;
  auditCount = 0;
}

function findRoute(router, method, path) {
  return router.stack.filter(function (layer) {
    return layer.route && layer.route.path === path && layer.route.methods[method];
  })[0].route;
}

function invoke(route, options) {
  options = options || {};
  var response = {};
  var res = {
    status: function (code) { response.status = code; return this; },
    json: function (body) { response.body = body; return this; },
    sendStatus: function (code) { response.status = code; return this; }
  };
  var req = {
    body: options.body || {},
    params: options.params || {},
    query: options.query || {},
    headers: options.headers || {},
    get: function (name) { return this.headers[name.toLowerCase()]; }
  };

  function nextHandler(index) {
    if (index >= route.stack.length) return;
    route.stack[index].handle(req, res, function (error) {
      if (error) throw error;
      nextHandler(index + 1);
    });
  }

  nextHandler(0);
  return response;
}

function assertUnauthenticatedRequestDoesNotMutate(route, options) {
  resetDatabase();
  var before = JSON.parse(JSON.stringify(database));
  var response = invoke(route, options);

  assert.equal(response.status, 401);
  assert.deepEqual(database, before);
  assert.equal(writeCount, 0);
  assert.equal(auditCount, 0);
}

test('rejects unauthenticated order creation without state changes', function () {
  assertUnauthenticatedRequestDoesNotMutate(findRoute(orderRoutes, 'post', '/orders'), {
    body: { items: [{ id: 1, qty: 1 }] }
  });
});

test('rejects unauthenticated order cancellation without state changes', function () {
  assertUnauthenticatedRequestDoesNotMutate(findRoute(orderRoutes, 'post', '/orders/:id/cancel'), {
    params: { id: '10' }
  });
});

test('rejects unauthenticated settlements without state changes', function () {
  assertUnauthenticatedRequestDoesNotMutate(findRoute(customerRoutes, 'post', '/customers/:id/settle'), {
    params: { id: '7' },
    body: { amount: '10', mode: 'cash' }
  });
});

test('rejects admin export without credentials in a query string', function () {
  resetDatabase();
  var response = invoke(findRoute(reportRoutes, 'get', '/admin/export'), { query: {} });

  assert.equal(response.status, 401);
  assert.equal(response.body.error, 'Admin authorization required');
});

test('rejects an invalid admin key without allowing order creation', function () {
  assertUnauthenticatedRequestDoesNotMutate(findRoute(orderRoutes, 'post', '/orders'), {
    body: { items: [{ id: 1, qty: 1 }] },
    headers: { 'x-admin-key': 'wrong-key' }
  });
});

test('allows a valid admin key to create an order', function () {
  resetDatabase();
  var response = invoke(findRoute(orderRoutes, 'post', '/orders'), {
    body: { items: [{ id: 1, qty: 1 }] },
    headers: { 'x-admin-key': process.env.ADMIN_KEY }
  });

  assert.equal(response.status, 201);
  assert.equal(database.orders.length, 2);
  assert.equal(database.products[0].stock, 4);
  assert.equal(writeCount, 1);
  assert.equal(auditCount, 1);
});

test('allows a valid admin key to cancel an order', function () {
  resetDatabase();
  var response = invoke(findRoute(orderRoutes, 'post', '/orders/:id/cancel'), {
    params: { id: '10' },
    headers: { 'x-admin-key': process.env.ADMIN_KEY }
  });

  assert.equal(response.status || 200, 200);
  assert.equal(database.orders[0].status, 'cancelled');
  assert.equal(database.products[0].stock, 6);
  assert.equal(writeCount, 1);
  assert.equal(auditCount, 1);
});

test('allows a valid admin key to record a settlement', function () {
  resetDatabase();
  var response = invoke(findRoute(customerRoutes, 'post', '/customers/:id/settle'), {
    params: { id: '7' },
    body: { amount: '10', mode: 'cash' },
    headers: { 'x-admin-key': process.env.ADMIN_KEY }
  });

  assert.equal(response.status, 201);
  assert.equal(database.customers[0].totalSettled, 10);
  assert.equal(database.settlements.length, 1);
  assert.equal(writeCount, 1);
  assert.equal(auditCount, 1);
});

[
  ['unsupported method', { amount: '10', mode: 'cheque', note: 'x' }],
  ['non-text note', { amount: '10', mode: 'cash', note: {} }],
  ['oversized note', { amount: '10', mode: 'cash', note: 'x'.repeat(201) }]
].forEach(function (entry) {
  test('rejects settlement ' + entry[0] + ' before mutating state', function () {
    resetDatabase();
    var before = structuredClone(database);
    var response = invoke(findRoute(customerRoutes, 'post', '/customers/:id/settle'), {
      params: { id: '7' },
      body: entry[1],
      headers: { 'x-admin-key': process.env.ADMIN_KEY }
    });

    assert.equal(response.status, 400);
    assert.deepEqual(database, before);
    assert.equal(writeCount, 0);
    assert.equal(auditCount, 0);
  });
});

test('admin export accepts the key in a header and returns the database', function () {
  resetDatabase();
  var response = invoke(findRoute(reportRoutes, 'get', '/admin/export'), {
    headers: { 'x-admin-key': process.env.ADMIN_KEY }
  });

  assert.equal(response.status, undefined);
  assert.deepEqual(response.body, database);
});

[
  ['order list', orderRoutes, 'get', '/orders', { query: {} }],
  ['order detail', orderRoutes, 'get', '/orders/:id', { params: { id: '10' } }],
  ['customer directory', customerRoutes, 'get', '/customers', {}],
  ['dashboard', reportRoutes, 'get', '/reports/dashboard', {}],
  ['GST reconciliation', reportRoutes, 'get', '/reports/gst-reconciliation', {}]
].forEach(function (entry) {
  test('rejects unauthorized private read: ' + entry[0], function () {
    resetDatabase();
    var response = invoke(findRoute(entry[1], entry[2], entry[3]), entry[4]);

    assert.equal(response.status, 401);
    assert.equal(writeCount, 0);
    assert.equal(auditCount, 0);
  });
});

test('authorized private reads return the requested data', function () {
  resetDatabase();
  var headers = { 'x-admin-key': process.env.ADMIN_KEY };
  var paths = [
    [orderRoutes, 'get', '/orders', { query: {} }],
    [orderRoutes, 'get', '/orders/:id', { params: { id: '10' } }],
    [customerRoutes, 'get', '/customers', {}],
    [reportRoutes, 'get', '/reports/dashboard', {}],
    [reportRoutes, 'get', '/reports/gst-reconciliation', {}]
  ];

  paths.forEach(function (entry) {
    var options = Object.assign({}, entry[3], { headers: headers });
    var response = invoke(findRoute(entry[0], entry[1], entry[2]), options);
    assert.ok(response.body, entry[2]);
    assert.notEqual(response.status, 401, entry[2]);
  });
});
