var tax = require('./tax');
var coupons = require('./coupons');
var allocateDiscount = require('./discount-allocation');

function round2(n) {
  return Math.round((Number(n) + 1e-9) * 100) / 100;
}

exports.round2 = round2;

exports.subtotal = function (items) {
  var s = 0;
  for (var i = 0; i < items.length; i++) {
    s += Number(items[i].price) * Number(items[i].qty);
  }
  return round2(s);
};

exports.discount = function (subtotal, code) {
  return coupons.calculateDiscount(subtotal, code);
};

exports.validateItems = function (items) {
  var totalCents = 0;
  for (var i = 0; i < items.length; i++) {
    var item = items[i];
    var priceText = String(item.price).trim();
    if (!/^(?:\d+)(?:\.\d{1,2})?$/.test(priceText) ||
        !Number.isSafeInteger(item.qty) || item.qty <= 0) return false;

    var priceCents = Math.round(Number(priceText) * 100);
    if (!Number.isSafeInteger(priceCents) || priceCents > Number.MAX_SAFE_INTEGER / item.qty) return false;
    var lineCents = priceCents * item.qty;
    if (totalCents > Number.MAX_SAFE_INTEGER - lineCents) return false;
    totalCents += lineCents;
  }
  return true;
};

// Updated Jul 2021 (Vikram):
// 1. Apportion cart-level coupon discount across line items proportionally
// 2. Apply item-specific HSN GST slab (5%, 12%, 18%) on post-discount taxable value
exports.computeTotals = function (items, code) {
  var sub = exports.subtotal(items);
  var disc = exports.discount(sub, code);
  var lineGrossAmounts = items.map(function (item) {
    return round2(Number(item.price) * Number(item.qty));
  });
  var lineDiscounts = allocateDiscount(lineGrossAmounts, disc);

  var totalTax = 0;
  var lineBreakdowns = [];

  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    var lineGross = lineGrossAmounts[i];
    var lineDiscount = lineDiscounts[i];
    var lineTaxable = round2(lineGross - lineDiscount);
    var rate = tax.getRateForItem(it);
    var lineTax = round2(lineTaxable * rate);

    totalTax = round2(totalTax + lineTax);
    lineBreakdowns.push({
      id: it.id,
      name: it.name,
      hsn: it.hsn || '',
      gstPercent: Math.round(rate * 100),
      gross: lineGross,
      discount: lineDiscount,
      taxable: lineTaxable,
      tax: lineTax,
      net: round2(lineTaxable + lineTax)
    });
  }

  var taxable = round2(sub - disc);
  var split = tax.splitCgstSgst(totalTax);

  return {
    subtotal: round2(sub),
    discount: round2(disc),
    taxable: taxable,
    tax: round2(totalTax),
    cgst: split.cgst,
    sgst: split.sgst,
    total: round2(taxable + totalTax),
    lines: lineBreakdowns
  };
};
