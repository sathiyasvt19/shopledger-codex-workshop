'use strict';

process.env.ADMIN_KEY = process.env.ADMIN_KEY || 'invoice-access-test-key';

var assert = require('node:assert/strict');
var Module = require('node:module');
var test = require('node:test');
var store = require('../lib/store');

function makeExpressStub() {
  function Router() {
    var router = { stack: [] };
    ['get', 'post'].forEach(function (method) {
      router[method] = function (path) {
        var handlers = Array.prototype.slice.call(arguments, 1);
        var methods = {};
        methods[method] = true;
        router.stack.push({ route: { path: path, methods: methods, stack: handlers.map(function (handle) { return { handle: handle }; }) } });
      };
    });
    return router;
  }
  function express() {
    return {
      routes: [],
      use: function () {},
      get: function (path) {
        this.routes.push({ path: path, stack: Array.prototype.slice.call(arguments, 1).map(function (handle) { return { handle: handle }; }) });
      }
    };
  }
  express.Router = Router;
  express.static = function () { return function () {}; };
  return express;
}

var originalLoad = Module._load;
var expressStub = makeExpressStub();
Module._load = function (request, parent, isMain) {
  if (request === 'express') return expressStub;
  if (request === 'body-parser') return { json: function () { return function () {}; } };
  return originalLoad.call(this, request, parent, isMain);
};
var app = require('../server');
Module._load = originalLoad;
var invoiceRoute = app.routes.filter(function (route) { return route.path === '/orders/:id/invoice'; })[0];

var database = {
  products: [],
  customers: [],
  orders: [{
    id: 10,
    date: '01/01/2024',
    customer: 'Sample Customer',
    paymentMode: 'cash',
    status: 'completed',
    items: [{ name: 'Sample Rice', sku: 'R1', hsn: '1006', price: 10, qty: 1 }],
    subtotal: 10,
    discount: 0,
    tax: 0.5,
    total: 10.5
  }]
};
var readCount = 0;
store.read = function () { readCount++; return database; };

function invoke(headers) {
  var response = {};
  var res = {
    status: function (code) { response.status = code; return this; },
    json: function (body) { response.body = body; return this; },
    send: function (body) { response.body = body; if (!response.status) response.status = 200; return this; }
  };
  var req = {
    params: { id: '10' },
    headers: headers || {},
    get: function (name) { return this.headers[name.toLowerCase()]; }
  };
  function next(index) {
    if (index >= invoiceRoute.stack.length) return;
    invoiceRoute.stack[index].handle(req, res, function (error) {
      if (error) throw error;
      next(index + 1);
    });
  }
  next(0);
  return response;
}

test('invoice route rejects missing and incorrect admin keys before reading order data', function () {
  readCount = 0;
  assert.equal(invoke({}).status, 401);
  assert.equal(invoke({ 'x-admin-key': 'wrong' }).status, 401);
  assert.equal(readCount, 0);
});

test('invoice route returns rendered invoice with a valid admin key', function () {
  readCount = 0;
  var response = invoke({ 'x-admin-key': process.env.ADMIN_KEY });

  assert.equal(response.status, 200);
  assert.match(response.body, /Sample Customer/);
  assert.equal(readCount, 1);
});
