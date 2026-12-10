var config = require('../config');

function find(products, id) {
  for (var i = 0; i < products.length; i++) {
    if (products[i].id == id) return products[i];
  }
  return null;
}

exports.find = find;

function validateProductStock(product) {
  if (!Number.isSafeInteger(product.stock) || product.stock < 0) {
    return { ok: false, msg: 'Invalid physical stock for product ' + product.id };
  }

  var reserved = Object.prototype.hasOwnProperty.call(product, 'reserved') ? product.reserved : 0;
  if (!Number.isSafeInteger(reserved) || reserved < 0 || reserved > product.stock) {
    return { ok: false, msg: 'Invalid reserved stock for product ' + product.id };
  }

  return { ok: true, reserved: reserved };
}

function normalizeQuantity(value) {
  var quantity;

  if (typeof value === 'number') {
    quantity = value;
  } else if (typeof value === 'string' && /^\+?\d+$/.test(value.trim())) {
    quantity = Number(value.trim());
  } else {
    return null;
  }

  if (!Number.isSafeInteger(quantity) || quantity <= 0) return null;
  return quantity;
}

exports.normalizeQuantity = normalizeQuantity;

// Vikram (2021-06): sellable stock excludes units held for wholesale quotes
function getSellableStock(product) {
  if (!product) return 0;
  var valid = validateProductStock(product);
  if (!valid.ok) return 0;
  return product.stock - valid.reserved;
}

exports.getSellableStock = getSellableStock;

// returns {ok: true} or {ok: false, msg: '...'}
exports.check = function (products, items) {
  if (!Array.isArray(products) || !Array.isArray(items)) {
    return { ok: false, invalid: true, msg: 'Invalid inventory request' };
  }
  var requestedByProduct = [];

  for (var i = 0; i < items.length; i++) {
    if (!items[i] || typeof items[i] !== 'object') {
      return { ok: false, invalid: true, msg: 'Invalid order item' };
    }
    var p = find(products, items[i].id);
    if (!p) return { ok: false, invalid: true, msg: 'Unknown product ' + items[i].id };

    var productStock = validateProductStock(p);
    if (!productStock.ok) {
      productStock.invalid = true;
      return productStock;
    }

    var quantity = normalizeQuantity(items[i].qty);
    if (quantity === null) {
      return {
        ok: false,
        invalid: true,
        msg: 'Quantity for product ' + items[i].id + ' must be a positive safe integer'
      };
    }

    var request = null;
    for (var j = 0; j < requestedByProduct.length; j++) {
      if (requestedByProduct[j].product === p) {
        request = requestedByProduct[j];
        break;
      }
    }

    if (!request) {
      request = { product: p, quantity: 0 };
      requestedByProduct.push(request);
    }
    if (request.quantity > Number.MAX_SAFE_INTEGER - quantity) {
      return {
        ok: false,
        invalid: true,
        msg: 'Combined quantity for product ' + items[i].id + ' exceeds the safe integer limit'
      };
    }
    request.quantity += quantity;
  }

  for (var k = 0; k < requestedByProduct.length; k++) {
    var productRequest = requestedByProduct[k];
    var sellable = getSellableStock(productRequest.product);
    if (productRequest.quantity > sellable) {
      return {
        ok: false,
        msg: productRequest.product.name + ' is out of stock (' + sellable + ' sellable available)'
      };
    }
  }
  return { ok: true };
};

// Deducts committed order quantities from physical stock
exports.reserve = function (products, items) {
  var checked = exports.check(products, items);
  if (!checked.ok) return checked;

  for (var i = 0; i < items.length; i++) {
    var p = find(products, items[i].id);
    if (p) {
      p.stock -= Number(items[i].qty);
    }
  }
  return { ok: true };
};

// Restores physical stock deducted when an order was placed
exports.release = function (products, items) {
  if (!Array.isArray(products) || !Array.isArray(items)) {
    return { ok: false, invalid: true, msg: 'Invalid inventory release request' };
  }

  var releases = [];
  for (var i = 0; i < items.length; i++) {
    if (!items[i] || typeof items[i] !== 'object') {
      return { ok: false, invalid: true, msg: 'Invalid order item' };
    }
    var p = find(products, items[i].id);
    if (!p) return { ok: false, invalid: true, msg: 'Unknown product ' + items[i].id };

    var validStock = validateProductStock(p);
    if (!validStock.ok) {
      validStock.invalid = true;
      return validStock;
    }
    var quantity = normalizeQuantity(items[i].qty);
    if (quantity === null) {
      return { ok: false, invalid: true, msg: 'Invalid release quantity for product ' + items[i].id };
    }

    var release = null;
    for (var j = 0; j < releases.length; j++) {
      if (releases[j].product === p) {
        release = releases[j];
        break;
      }
    }
    if (!release) {
      release = { product: p, quantity: 0 };
      releases.push(release);
    }
    if (release.quantity > Number.MAX_SAFE_INTEGER - quantity) {
      return { ok: false, invalid: true, msg: 'Combined release quantity exceeds the safe integer limit' };
    }
    release.quantity += quantity;
  }

  for (var k = 0; k < releases.length; k++) {
    if (releases[k].quantity > Number.MAX_SAFE_INTEGER - releases[k].product.stock) {
      return { ok: false, invalid: true, msg: 'Released stock would exceed the safe integer limit' };
    }
  }
  for (var m = 0; m < releases.length; m++) {
    releases[m].product.stock += releases[m].quantity;
  }
  return { ok: true };
};

exports.summarize = function (products) {
  var totalSkus = products.length;
  var outOfStockCount = 0;
  var lowStockCount = 0;
  var totalValuation = 0;

  for (var i = 0; i < products.length; i++) {
    var p = products[i];
    var sellable = getSellableStock(p);
    var reorder = p.reorderLevel || config.inventory.defaultReorderLevel;

    totalValuation += Number(p.stock || 0) * Number(p.price || 0);
    if (sellable === 0) {
      outOfStockCount++;
    } else if (sellable <= reorder) {
      lowStockCount++;
    }
  }

  return {
    totalSkus: totalSkus,
    outOfStockCount: outOfStockCount,
    lowStockCount: lowStockCount,
    totalValuation: Math.round(totalValuation * 100) / 100
  };
};
