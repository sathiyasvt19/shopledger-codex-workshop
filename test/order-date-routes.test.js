'use strict';

process.env.ADMIN_KEY = process.env.ADMIN_KEY || 'dates-test-key';

var assert = require('node:assert/strict');
var Module = require('node:module');
var test = require('node:test');
var store = require('../lib/store');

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
              route: { path: path, methods: methods, stack: handlers.map(function (handle) { return { handle: handle }; }) }
            });
          };
        });
        return router;
      }
    };
  }
  return originalLoad.call(this, request, parent, isMain);
};
var routes = require('../routes/orders');
Module._load = originalLoad;

store.read = function () {
  return { orders: [{ id: 1, date: '15/01/2024' }, { id: 2, date: '30/01/2024' }] };
};

var getOrdersRoute = routes.stack.filter(function (layer) {
  return layer.route && layer.route.path === '/orders' && layer.route.methods.get;
})[0].route;

function getOrders(query) {
  var response = {};
  var req = { query: query };
  req.headers = { 'x-admin-key': process.env.ADMIN_KEY };
  req.get = function (name) { return this.headers[name.toLowerCase()]; };
  var res = {
    status: function (code) { response.status = code; return this; },
    json: function (body) { response.body = body; return this; }
  };
  function next(index) {
    if (index >= getOrdersRoute.stack.length) return;
    getOrdersRoute.stack[index].handle(req, res, function (error) {
      if (error) throw error;
      next(index + 1);
    });
  }
  next(0);
  return response;
}

test('returns a client error for impossible order filter dates', function () {
  var response = getOrders({ from: '2024-02-30' });

  assert.equal(response.status, 400);
  assert.match(response.body.error, /date/i);
});

test('returns a client error when the order date range is reversed', function () {
  var response = getOrders({ from: '2024-02-01', to: '2024-01-01' });

  assert.equal(response.status, 400);
  assert.match(response.body.error, /range/i);
});

test('preserves valid date-picker filters', function () {
  var response = getOrders({ from: '2024-01-01', to: '2024-01-31' });

  assert.equal(response.status, undefined);
  assert.deepEqual(response.body.map(function (order) { return order.id; }), [2, 1]);
});
