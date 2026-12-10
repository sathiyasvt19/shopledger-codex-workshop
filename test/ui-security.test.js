'use strict';

var assert = require('node:assert/strict');
var fs = require('node:fs');
var path = require('node:path');
var test = require('node:test');
var vm = require('node:vm');

var scriptPath = path.join(__dirname, '..', 'public', 'js', 'app.js');
var source = fs.readFileSync(scriptPath, 'utf8');

function createDom() {
  var elements = Object.create(null);
  var textValues = [];
  var htmlWrites = [];

  function Element(tagName) {
    this.tagName = tagName;
    this.children = [];
    this.style = {};
    this.listeners = {};
    this.value = '';
  }

  Object.defineProperty(Element.prototype, 'textContent', {
    get: function () {
      return (this._text || '') + this.children.map(function (child) { return child.textContent; }).join('');
    },
    set: function (value) {
      this.children = [];
      this._text = String(value);
      textValues.push(this._text);
    }
  });

  Object.defineProperty(Element.prototype, 'innerHTML', {
    set: function (value) {
      htmlWrites.push(String(value));
      this.children = [];
    }
  });

  Element.prototype.appendChild = function (child) {
    this.children.push(child);
    return child;
  };
  Element.prototype.replaceChildren = function () {
    this.children = Array.prototype.slice.call(arguments);
  };
  Element.prototype.addEventListener = function (name, handler) {
    this.listeners[name] = handler;
  };
  Element.prototype.setAttribute = function (name, value) {
    this[name] = String(value);
  };

  function getElement(key, tagName) {
    if (!elements[key]) elements[key] = new Element(tagName || 'div');
    return elements[key];
  }

  return {
    elements: elements,
    textValues: textValues,
    htmlWrites: htmlWrites,
    document: {
      getElementById: function (id) { return getElement('#' + id); },
      querySelector: function (selector) { return getElement(selector, 'tbody'); },
      querySelectorAll: function () { return []; },
      createElement: function (tagName) { return new Element(tagName); }
    }
  };
}

function loadApplication() {
  var dom = createDom();
  var requests = [];
  var openedWindows = [];
  var payloads = {
    product: '<img src=x onerror=alert(1)>PRODUCT',
    customer: '<svg onload=alert(2)>CUSTOMER',
    order: '<iframe srcdoc=alert(3)>ORDER',
    settlement: '<script>alert(4)</script>SETTLEMENT'
  };
  var product = { id: 10, sku: 'SKU10', name: payloads.product, category: 'General', unit: 'unit', hsn: '1006', gstPercent: 5, price: 10, stock: 5, reserved: 0, sellable: 5, reorderLevel: 1 };
  var customer = { id: 7, name: payloads.customer, phone: '555', type: 'Retail', gstin: '', creditLimit: 1000, openingBalance: 0, totalBilled: 0, totalSettled: 0, balance: 0 };
  var responses = {
    '/api/products': [product],
    '/api/customers': {
      customers: [customer],
      settlements: [{ customerName: payloads.customer, date: '01/01/2022', mode: 'cash', amount: 1, note: payloads.settlement }]
    },
    '/api/reports/dashboard': { summary: { inventory: {} } },
    '/api/reports/gst-reconciliation': {
      mismatchCount: 0,
      totalChecked: 1,
      rows: [{ orderId: 1, date: '01/01/2022', customer: payloads.customer, coupon: '', matched: true }]
    },
    '/api/orders': [{
      id: 1, date: '01/01/2022', customer: payloads.customer, items: [{ name: payloads.order, qty: 1 }],
      paymentMode: 'cash', status: 'completed', subtotal: 10, discount: 0, tax: 0.5, total: 10.5
    }],
    '/api/pricing/preview': { totals: { subtotal: 10, discount: 0, tax: 0.5, total: 10.5 }, couponStatus: { valid: true } }
  };

  function FakeXHR() { this.headers = {}; requests.push(this); }
  FakeXHR.prototype.open = function (method, url) { this.method = method; this.url = url.split('?')[0]; };
  FakeXHR.prototype.setRequestHeader = function (name, value) { this.headers[name.toLowerCase()] = value; };
  FakeXHR.prototype.send = function () {
    this.status = 200;
    this.responseText = JSON.stringify(responses[this.url] || {});
    this.response = { html: '<html>invoice</html>' };
    this.onload();
  };

  var context = {
    document: dom.document,
    XMLHttpRequest: FakeXHR,
    encodeURIComponent: encodeURIComponent,
    console: console,
    sessionStorage: {
      value: '',
      getItem: function () { return this.value; },
      setItem: function (key, value) { this.value = value; }
    },
    prompt: function () { return 'test-admin-key'; }
  };
  context.open = function (url) {
    var opened = { url: url, location: {}, close: function () { this.closed = true; }, document: { body: { textContent: '' } } };
    openedWindows.push(opened);
    return opened;
  };
  context.URL = { createObjectURL: function () { return 'blob:invoice'; } };
  context.window = context;
  vm.runInNewContext(source, context, { filename: scriptPath });
  context.loadOrders();
  context.cartQuantities[10] = 1;
  context.updateCartPreview();

  return { dom: dom, payloads: payloads, context: context, requests: requests, openedWindows: openedWindows };
}

test('application rendering does not use HTML parsing sinks or inline event handlers', function () {
  assert.doesNotMatch(source, /\.innerHTML\s*=|insertAdjacentHTML|outerHTML\s*=|document\.write\s*\(/);
  assert.doesNotMatch(source, /<[^>]+\son(?:click|change|error)\s*=/i);
});

test('product, customer, order, and settlement payloads are rendered as text', function () {
  var result = loadApplication();

  Object.keys(result.payloads).forEach(function (key) {
    assert.ok(result.dom.textValues.some(function (value) {
      return value.indexOf(result.payloads[key]) !== -1;
    }), key + ' payload was not assigned as text');
  });
  assert.deepEqual(result.dom.htmlWrites, []);
});

test('state-changing browser requests send the admin key in a header, not a URL', function () {
  var result = loadApplication();
  result.context.post('/api/orders', { items: [] }, function () {});
  var request = result.requests[result.requests.length - 1];

  assert.equal(request.headers['x-admin-key'], 'test-admin-key');
  assert.equal(request.url, '/api/orders');
  assert.equal(result.context.sessionStorage.value, 'test-admin-key');
});

test('protected read requests send the admin key in a header, not a URL', function () {
  var result = loadApplication();
  result.context.get('/api/customers', function () {}, true);
  var request = result.requests[result.requests.length - 1];

  assert.equal(request.headers['x-admin-key'], 'test-admin-key');
  assert.equal(request.url, '/api/customers');
});

test('invoice links use an authenticated request without putting credentials in the URL', function () {
  var result = loadApplication();
  result.context.openInvoice(123);
  var request = result.requests[result.requests.length - 1];

  assert.equal(request.method, 'GET');
  assert.equal(request.headers['x-admin-key'], 'test-admin-key');
  assert.equal(request.url, '/orders/123/invoice');
  assert.equal(result.openedWindows[0].url, 'about:blank');
  assert.equal(result.openedWindows[0].location.href, 'blob:invoice');
});
