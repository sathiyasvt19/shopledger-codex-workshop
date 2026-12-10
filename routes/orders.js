var express = require('express');
var store = require('../lib/store');
var inventory = require('../lib/inventory');
var pricing = require('../lib/pricing');
var coupons = require('../lib/coupons');
var orders = require('../lib/orders');
var ledger = require('../lib/ledger');
var adminAuth = require('../lib/admin-auth');
var dates = require('../lib/dates');

var router = express.Router();

router.get('/orders', adminAuth.requireAdmin, function (req, res) {
  var filters = {
    status: req.query.status || 'all',
    search: req.query.search || '',
    from: req.query.from || '',
    to: req.query.to || ''
  };

  var fromKey = filters.from ? dates.toDateNumber(filters.from) : null;
  var toKey = filters.to ? dates.toDateNumber(filters.to) : null;
  if (filters.from && Number.isNaN(fromKey)) {
    return res.status(400).json({ error: 'Invalid from date' });
  }
  if (filters.to && Number.isNaN(toKey)) {
    return res.status(400).json({ error: 'Invalid to date' });
  }
  if (fromKey != null && toKey != null && fromKey > toKey) {
    return res.status(400).json({ error: 'Invalid date range: from date is after to date' });
  }

  var db = store.read();
  res.json(orders.list(db, filters));
});

router.get('/orders/:id', adminAuth.requireAdmin, function (req, res) {
  var db = store.read();
  var o = orders.get(db, req.params.id);
  if (!o) return res.status(404).json({ error: 'Order not found' });
  res.json(o);
});

router.post('/orders', adminAuth.requireAdmin, function (req, res) {
  var db = store.read();
  var body = req.body || {};
  var items = [];

  if (!Array.isArray(body.items) || !body.items.length) {
    return res.status(400).json({ error: 'Pick at least one item to place an order' });
  }

  var paymentMode = Object.prototype.hasOwnProperty.call(body, 'paymentMode') ? body.paymentMode : 'cash';
  if (typeof paymentMode !== 'string' || ['cash', 'upi', 'khata'].indexOf(paymentMode.toLowerCase()) === -1) {
    return res.status(400).json({ error: 'Payment mode must be cash, upi, or khata' });
  }
  paymentMode = paymentMode.toLowerCase();

  var status = Object.prototype.hasOwnProperty.call(body, 'status') ? body.status : 'completed';
  if (typeof status !== 'string' || ['completed', 'pending'].indexOf(status.toLowerCase()) === -1) {
    return res.status(400).json({ error: 'Order status must be completed or pending' });
  }
  status = status.toLowerCase();

  if (Object.prototype.hasOwnProperty.call(body, 'customer') && typeof body.customer !== 'string') {
    return res.status(400).json({ error: 'Customer name must be text' });
  }

  var customerId = null;
  if (body.customerId != null && body.customerId !== '') {
    var idText = String(body.customerId);
    var parsedCustomerId = Number(body.customerId);
    if (!/^\d+$/.test(idText) || !Number.isSafeInteger(parsedCustomerId) || parsedCustomerId <= 0) {
      return res.status(400).json({ error: 'Customer ID must be a positive integer' });
    }
    customerId = parsedCustomerId;
    if (!ledger.findCustomer(db, customerId)) {
      return res.status(400).json({ error: 'Customer account not found' });
    }
  }

  for (var i = 0; i < body.items.length; i++) {
    if (!body.items[i] || typeof body.items[i] !== 'object' || Array.isArray(body.items[i])) {
      return res.status(400).json({ error: 'Each order item must be an object with a product ID' });
    }
    var p = inventory.find(db.products, body.items[i].id);
    if (!p) {
      return res.status(400).json({ error: 'Unknown product ID ' + body.items[i].id });
    }

    var quantityIsProvided = Object.prototype.hasOwnProperty.call(body.items[i], 'qty');
    var q = quantityIsProvided ? inventory.normalizeQuantity(body.items[i].qty) : 1;
    if (q === null) {
      return res.status(400).json({ error: 'Quantity must be a positive safe integer' });
    }

    // Note: hsn is stored on line items; tax slab is resolved via lib/tax.js
    items.push({
      id: p.id,
      sku: p.sku,
      name: p.name,
      hsn: p.hsn,
      price: p.price,
      qty: q
    });
  }

  var stock = inventory.check(db.products, items);
  if (!stock.ok) {
    return res.status(stock.invalid ? 400 : 409).json({ error: stock.msg });
  }

  if (!pricing.validateItems(items)) {
    return res.status(400).json({ error: 'Product prices or order total are outside the supported currency range' });
  }
  items.forEach(function (item) { item.price = Number(item.price); });

  var sub = pricing.subtotal(items);
  var rawCoupon = coupons.normalizeCode(body.coupon);
  if (rawCoupon) {
    var checkCoupon = coupons.validate(rawCoupon, sub);
    if (!checkCoupon.valid) {
      return res.status(400).json({ error: checkCoupon.error });
    }
  }

  var totals = pricing.computeTotals(items, rawCoupon);
  var customerName = (body.customer || '').trim() || 'Walk-in';

  if (customerId) {
    var custObj = ledger.findCustomer(db, customerId);
    if (custObj) {
      customerName = custObj.name;
    }
  }

  if (paymentMode === 'khata') {
    if (!customerId) {
      return res.status(400).json({ error: 'Select a registered Khata customer account for credit billing' });
    }
    var khataRes = ledger.chargeOrderToKhata(db, customerId, totals.total);
    if (!khataRes.ok) {
      return res.status(409).json({ error: khataRes.error });
    }
  }

  var reservation = inventory.reserve(db.products, items);
  if (!reservation.ok) {
    return res.status(409).json({ error: reservation.msg });
  }

  var order = orders.add(db, {
    customer: customerName,
    customerId: customerId,
    paymentMode: paymentMode,
    status: status,
    items: items,
    coupon: rawCoupon,
    subtotal: totals.subtotal,
    discount: totals.discount,
    tax: totals.tax,
    total: totals.total
  });

  store.appendAudit(db, 'ORDER_CREATED', 'Order #' + order.id + ' (' + customerName + ') ₹' + order.total.toFixed(2));
  store.write(db);

  res.status(201).json(order);
});

router.post('/orders/:id/cancel', adminAuth.requireAdmin, function (req, res) {
  var db = store.read();
  var reason = (req.body && req.body.reason) ? req.body.reason : 'Cancelled from order desk';
  var result = orders.cancel(db, req.params.id, reason);

  if (!result.ok) {
    return res.status(400).json({ error: result.error });
  }

  store.appendAudit(db, 'ORDER_CANCELLED', 'Order #' + result.order.id + ' cancelled');
  store.write(db);

  res.json(result.order);
});

module.exports = router;
