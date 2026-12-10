var allProducts = [];
var cartQuantities = {}; // productId -> qty
var activeCategory = 'all';
var customersList = [];

function get(url, cb, requiresAdmin) {
  var x = new XMLHttpRequest();
  x.open('GET', url);
  if (requiresAdmin) {
    var adminKey = getAdminKey();
    if (adminKey) x.setRequestHeader('X-Admin-Key', adminKey);
  }
  x.onload = function () {
    if (x.status === 401) clearAdminKey();
    try {
      cb(JSON.parse(x.responseText), x.status);
    } catch (e) {
      cb(null, x.status);
    }
  };
  x.send();
}

function post(url, data, cb) {
  var x = new XMLHttpRequest();
  x.open('POST', url);
  x.setRequestHeader('Content-Type', 'application/json');
  if (url !== '/api/pricing/preview') {
    var adminKey = getAdminKey();
    if (adminKey) x.setRequestHeader('X-Admin-Key', adminKey);
  }
  x.onload = function () {
    if (x.status === 401) clearAdminKey();
    var parsed = {};
    try {
      parsed = JSON.parse(x.responseText);
    } catch (e) {
      parsed = { error: x.responseText || 'Request failed' };
    }
    cb(x.status, parsed);
  };
  x.send(JSON.stringify(data));
}

function getAdminKey() {
  try {
    var key = window.sessionStorage.getItem('shopledger.adminKey');
    if (!key) {
      key = window.prompt('Enter the ShopLedger ADMIN_KEY to continue') || '';
      if (key) window.sessionStorage.setItem('shopledger.adminKey', key);
    }
    return key;
  } catch (e) {
    return window.prompt('Enter the ShopLedger ADMIN_KEY to continue') || '';
  }
}

function clearAdminKey() {
  try { window.sessionStorage.removeItem('shopledger.adminKey'); } catch (e) {}
}

window.openInvoice = function (orderId) {
  var invoiceWindow = window.open('about:blank', '_blank');
  if (!invoiceWindow) return;
  invoiceWindow.opener = null;

  var x = new XMLHttpRequest();
  x.open('GET', '/orders/' + encodeURIComponent(String(orderId)) + '/invoice');
  var adminKey = getAdminKey();
  if (adminKey) x.setRequestHeader('X-Admin-Key', adminKey);
  x.responseType = 'blob';
  x.onload = function () {
    if (x.status === 200) {
      invoiceWindow.location.href = window.URL.createObjectURL(x.response);
      return;
    }
    if (x.status === 401) clearAdminKey();
    invoiceWindow.close();
    window.alert('Invoice could not be opened (HTTP ' + x.status + ').');
  };
  x.onerror = function () {
    invoiceWindow.close();
    window.alert('Invoice could not be opened. Check the connection and try again.');
  };
  x.send();
};

function createElement(tagName, className, text) {
  var element = document.createElement(tagName);
  if (className) element.className = className;
  if (text != null) element.textContent = String(text);
  return element;
}

function appendText(parent, tagName, className, text) {
  var child = createElement(tagName, className, text);
  parent.appendChild(child);
  return child;
}

function appendCell(row, text, className, tagName) {
  var cell = createElement('td', className || '', null);
  if (tagName) appendText(cell, tagName, '', text);
  else cell.textContent = text == null ? '' : String(text);
  row.appendChild(cell);
  return cell;
}

function replaceChildren(parent, children) {
  parent.textContent = '';
  for (var i = 0; i < children.length; i++) parent.appendChild(children[i]);
}

function fmtMoney(n) {
  var val = Number(n || 0);
  return '₹' + val.toFixed(2);
}

function loadDashboardSummary() {
  get('/api/reports/dashboard', function (data) {
    if (!data || !data.summary) return;
    var s = data.summary;

    document.getElementById('kpi-revenue').textContent = fmtMoney(s.grossRevenue);
    document.getElementById('kpi-tax').textContent =
      'GST Collected: ' + fmtMoney(s.totalTaxCollected) + ' · Discounts: ' + fmtMoney(s.totalDiscountGiven);

    document.getElementById('kpi-orders').textContent = s.totalOrders + ' Orders';
    document.getElementById('kpi-orders-sub').textContent =
      s.activeOrdersCount + ' active · ' + s.pendingCount + ' pending · ' + s.cancelledCount + ' cancelled';

    document.getElementById('kpi-khata').textContent = fmtMoney(s.totalKhataReceivable);

    var inv = s.inventory || {};
    document.getElementById('kpi-stock').textContent = (inv.totalSkus || 0) + ' SKUs';
    document.getElementById('kpi-stock-sub').textContent =
      (inv.outOfStockCount || 0) + ' out of stock · ' + (inv.lowStockCount || 0) + ' low stock';

    document.getElementById('badge-orders').textContent = s.totalOrders;

    var alertBtn = document.getElementById('recon-alert-btn');
    var alertText = document.getElementById('recon-alert-text');
    var badgeAudit = document.getElementById('badge-audit');

    if (s.reconciliationMismatchCount > 0) {
      alertBtn.className = 'alert-chip';
      alertText.textContent = s.reconciliationMismatchCount + ' Invoice GST Mismatches (Δ ' + fmtMoney(s.reconciliationTotalDelta) + ')';
      badgeAudit.className = 'tab-badge warn';
      badgeAudit.textContent = s.reconciliationMismatchCount;
    } else {
      alertBtn.className = 'alert-chip ok';
      alertText.textContent = 'Invoices & Ledger Balanced';
      badgeAudit.className = 'tab-badge ok';
      badgeAudit.textContent = 'OK';
    }
  }, true);
}

function renderCatalogTable() {
  var search = (document.getElementById('pos-search').value || '').toLowerCase().trim();
  var tbody = document.querySelector('#products tbody');
  var rows = [];

  for (var i = 0; i < allProducts.length; i++) {
    var p = allProducts[i];
    var name = String(p.name || '');
    var sku = String(p.sku || '');
    var category = String(p.category || 'General');
    var hsn = String(p.hsn || '');
    if (activeCategory !== 'all' && category !== activeCategory) continue;
    if (search) {
      var match = name.toLowerCase().indexOf(search) !== -1 ||
        sku.toLowerCase().indexOf(search) !== -1 ||
        hsn.indexOf(search) !== -1;
      if (!match) continue;
    }

    var sellable = p.sellable != null ? p.sellable : p.stock;
    var row = createElement('tr');
    var identityCell = createElement('td');
    var identity = createElement('div');
    appendText(identity, 'span', 'sku-code', sku);
    appendText(identity, 'span', 'prod-name', name);
    identityCell.appendChild(identity);
    appendText(identityCell, 'div', 'prod-cat', category + ' · per ' + String(p.unit || 'unit'));
    row.appendChild(identityCell);

    var taxCell = createElement('td');
    appendText(taxCell, 'span', 'hsn-badge', 'HSN ' + hsn);
    appendText(taxCell, 'span', 'gst-badge', String(p.gstPercent) + '% GST');
    row.appendChild(taxCell);
    appendCell(row, fmtMoney(p.price), 'r', 'strong');

    var stockCell = createElement('td', 'r');
    var stockBadge;
    if (sellable <= 0) {
      stockBadge = createElement('span', 'stock-pill out', 'Out of Stock (0)');
    } else if (sellable <= 2) {
      stockBadge = createElement('span', 'stock-pill low', sellable + ' Left (Low)');
    } else {
      stockBadge = createElement('span', 'stock-pill in', sellable + ' Available');
    }
    stockCell.appendChild(stockBadge);
    if (p.reserved) appendText(stockCell, 'div', 'prod-cat', 'Physical: ' + p.stock + ' · Reserved: ' + p.reserved);
    row.appendChild(stockCell);

    var curQty = cartQuantities[p.id] || 0;
    var qtyCell = createElement('td', 'c');
    var stepper = createElement('div', 'qty-stepper');
    var decrement = createElement('button', 'qty-btn', '-');
    decrement.type = 'button';
    decrement.addEventListener('click', function (productId) {
      return function () { window.stepQty(productId, -1); };
    }(p.id));
    var input = createElement('input');
    input.type = 'number';
    input.min = '0';
    input.value = curQty;
    input.id = 'qty-' + String(p.id);
    input.addEventListener('change', function (productId, field) {
      return function () { window.onQtyInput(productId, field.value); };
    }(p.id, input));
    var increment = createElement('button', 'qty-btn', '+');
    increment.type = 'button';
    increment.addEventListener('click', function (productId) {
      return function () { window.stepQty(productId, 1); };
    }(p.id));
    stepper.appendChild(decrement);
    stepper.appendChild(input);
    stepper.appendChild(increment);
    qtyCell.appendChild(stepper);
    row.appendChild(qtyCell);
    rows.push(row);
  }

  if (!rows.length) {
    var emptyRow = createElement('tr');
    var emptyCell = appendCell(emptyRow, 'No products match the current filter.', 'c');
    emptyCell.colSpan = 5;
    emptyCell.style.padding = '24px';
    emptyCell.style.color = '#64748b';
    rows.push(emptyRow);
  }

  replaceChildren(tbody, rows);
}

window.stepQty = function (productId, delta) {
  var current = parseInt(cartQuantities[productId] || 0, 10);
  var next = Math.max(0, current + delta);
  cartQuantities[productId] = next;
  var input = document.getElementById('qty-' + productId);
  if (input) input.value = next;
  updateCartPreview();
};

window.onQtyInput = function (productId, rawVal) {
  var val = parseInt(rawVal, 10);
  if (isNaN(val) || val < 0) val = 0;
  cartQuantities[productId] = val;
  updateCartPreview();
};

function getSelectedCartItems() {
  var items = [];
  for (var i = 0; i < allProducts.length; i++) {
    var p = allProducts[i];
    var q = parseInt(cartQuantities[p.id] || 0, 10);
    if (q > 0) {
      items.push({
        id: p.id,
        name: p.name,
        price: p.price,
        qty: q
      });
    }
  }
  return items;
}

function updateCartPreview() {
  var items = getSelectedCartItems();
  var countEl = document.getElementById('cart-count');
  var listEl = document.getElementById('cart-items-list');
  var feedbackEl = document.getElementById('coupon-feedback');
  var couponCode = document.getElementById('coupon').value;

  var totalUnits = 0;
  for (var i = 0; i < items.length; i++) {
    totalUnits += items[i].qty;
  }
  countEl.textContent = items.length + ' SKUs, ' + totalUnits + ' units';

  if (!items.length) {
    listEl.className = 'cart-items-empty';
    listEl.textContent = 'No items selected yet. Adjust quantities in the catalog table.';
    document.getElementById('preview-subtotal').textContent = '₹0.00';
    document.getElementById('preview-discount').textContent = '-₹0.00';
    document.getElementById('preview-tax').textContent = '₹0.00';
    document.getElementById('preview-total').textContent = '₹0.00';
    feedbackEl.textContent = '';
    return;
  }

  var miniItems = [];
  for (var j = 0; j < items.length; j++) {
    var it = items[j];
    var miniItem = createElement('div', 'cart-mini-item');
    appendText(miniItem, 'span', '', String(it.name) + ' × ' + it.qty);
    appendText(miniItem, 'strong', '', fmtMoney(it.price * it.qty));
    miniItems.push(miniItem);
  }
  listEl.className = '';
  replaceChildren(listEl, miniItems);

  post('/api/pricing/preview', { items: items, coupon: couponCode }, function (status, res) {
    if (!res || !res.totals) return;
    var t = res.totals;
    document.getElementById('preview-subtotal').textContent = fmtMoney(t.subtotal);
    document.getElementById('preview-discount').textContent = '-' + fmtMoney(t.discount);
    document.getElementById('preview-tax').textContent = fmtMoney(t.tax);
    document.getElementById('preview-total').textContent = fmtMoney(t.total);

    if (couponCode && res.couponStatus) {
      if (res.couponStatus.valid) {
        feedbackEl.className = 'field-hint ok';
        feedbackEl.textContent = 'Promo applied: saved ' + fmtMoney(t.discount);
      } else {
        feedbackEl.className = 'field-hint err';
        feedbackEl.textContent = res.couponStatus.error;
      }
    } else {
      feedbackEl.textContent = '';
    }
  });
}

function loadProducts() {
  get('/api/products', function (data) {
    if (!data) return;
    allProducts = data;
    renderCatalogTable();
    renderInventoryAuditTable();
  });
}

function loadCustomersDropdown() {
  get('/api/customers', function (data) {
    if (!data || !data.customers) return;
    customersList = data.customers;

    var posSelect = document.getElementById('customer-select');
    var settleSelect = document.getElementById('settle-customer');

    var posOptions = [createElement('option', '', '-- Walk-in / Custom Name --')];
    var settleOptions = [];

    for (var i = 0; i < customersList.length; i++) {
      var c = customersList[i];
      var posOption = createElement('option', '', c.name + ' (' + c.type + ' · Due: ' + fmtMoney(c.balance) + ')');
      posOption.value = String(c.id);
      posOptions.push(posOption);
      var settleOption = createElement('option', '', c.name + ' (Due: ' + fmtMoney(c.balance) + ')');
      settleOption.value = String(c.id);
      settleOptions.push(settleOption);
    }

    replaceChildren(posSelect, posOptions);
    replaceChildren(settleSelect, settleOptions);

    renderKhataTable(data.customers, data.settlements || []);
  }, true);
}

function loadOrders() {
  var search = document.getElementById('orders-search').value || '';
  var status = document.getElementById('orders-status').value || 'all';
  var from = document.getElementById('orders-from').value || '';
  var to = document.getElementById('orders-to').value || '';

  var qs = '?status=' + encodeURIComponent(status) +
    '&search=' + encodeURIComponent(search) +
    '&from=' + encodeURIComponent(from) +
    '&to=' + encodeURIComponent(to);

  get('/api/orders' + qs, function (data) {
    if (!data) return;
    var tbody = document.querySelector('#orders tbody');
    var rows = [];
    for (var i = 0; i < data.length; i++) {
      var o = data[i];
      var itemSummary = (o.items || []).map(function (it) {
        return String(it.name || '') + ' (' + it.qty + ')';
      }).join(', ');

      var st = o.status || 'completed';
      var safeStatus = ['completed', 'pending', 'cancelled'].indexOf(st) !== -1 ? st : 'unknown';
      var row = createElement('tr');
      appendCell(row, '#' + o.id, '', 'strong');
      appendCell(row, o.date);
      appendCell(row, o.customer || 'Walk-in', '', 'strong');
      var summaryCell = appendCell(row, itemSummary);
      summaryCell.style.maxWidth = '260px';
      summaryCell.style.fontSize = '12px';
      summaryCell.style.color = '#475569';
      appendText(appendCell(row, '', ''), 'span', 'sku-code', (o.paymentMode || 'cash').toUpperCase());

      var couponCell = createElement('td');
      if (o.coupon) appendText(couponCell, 'span', 'gst-badge', o.coupon);
      else appendText(couponCell, 'span', '', '-').style.color = '#94a3b8';
      row.appendChild(couponCell);

      appendCell(row, fmtMoney(o.subtotal), 'r');
      appendCell(row, o.discount ? '-' + fmtMoney(o.discount) : '₹0.00', 'r').style.color = '#15803d';
      appendCell(row, fmtMoney(o.tax), 'r');
      appendCell(row, fmtMoney(o.total), 'r', 'strong');
      appendText(appendCell(row, '', ''), 'span', 'status-pill ' + safeStatus, safeStatus);

      var actions = createElement('td', 'r');
      actions.style.whiteSpace = 'nowrap';
      var invoiceButton = createElement('button', 'btn-link', 'Invoice ↗');
      invoiceButton.type = 'button';
      invoiceButton.addEventListener('click', function (orderId) {
        return function () { window.openInvoice(orderId); };
      }(o.id));
      actions.appendChild(invoiceButton);
      if (safeStatus !== 'cancelled') {
        var cancelButton = createElement('button', 'btn btn-danger-outline', 'Cancel');
        cancelButton.type = 'button';
        cancelButton.addEventListener('click', function (orderId) {
          return function () { window.cancelOrder(orderId); };
        }(o.id));
        actions.appendChild(cancelButton);
      }
      row.appendChild(actions);
      rows.push(row);
    }

    if (!rows.length) {
      var emptyRow = createElement('tr');
      var emptyCell = appendCell(emptyRow, 'No orders match the selected criteria.', 'c');
      emptyCell.colSpan = 12;
      emptyCell.style.padding = '24px';
      emptyCell.style.color = '#64748b';
      rows.push(emptyRow);
    }

    replaceChildren(tbody, rows);
  }, true);
}

window.cancelOrder = function (orderId) {
  var msgEl = document.getElementById('orders-action-msg');
  post('/api/orders/' + orderId + '/cancel', { reason: 'Cancelled from Order Register' }, function (status, res) {
    if (status === 200) {
      msgEl.className = 'ok';
      msgEl.textContent = 'Order #' + orderId + ' has been marked as cancelled and inventory release was triggered.';
      loadOrders();
      loadProducts();
      loadCustomersDropdown();
      loadDashboardSummary();
    } else {
      msgEl.className = 'err';
      msgEl.textContent = (res && res.error) ? res.error : 'Failed to cancel order';
    }
  });
};

function renderKhataTable(customers, settlements) {
  var rows = [];
  for (var i = 0; i < customers.length; i++) {
    var c = customers[i];
    var balColor = c.balance > 0 ? '#b91c1c' : '#15803d';
    var row = createElement('tr');
    var account = createElement('td');
    appendText(account, 'strong', '', c.name);
    appendText(account, 'div', 'prod-cat', c.phone);
    row.appendChild(account);
    var kind = createElement('td');
    appendText(kind, 'span', 'sku-code', c.type);
    if (c.gstin) appendText(kind, 'div', 'prod-cat', c.gstin);
    row.appendChild(kind);
    appendCell(row, fmtMoney(c.creditLimit), 'r');
    appendCell(row, fmtMoney(c.openingBalance), 'r');
    appendCell(row, fmtMoney(c.totalBilled), 'r');
    appendCell(row, String(c.totalSettled), 'r');
    var balanceCell = appendCell(row, '', 'r');
    var balance = appendText(balanceCell, 'strong', '', fmtMoney(c.balance));
    balance.style.color = balColor;
    var actionCell = createElement('td', 'r');
    var settleButton = createElement('button', 'btn btn-ghost btn-sm', 'Settle');
    settleButton.type = 'button';
    settleButton.addEventListener('click', function (customerId) {
      return function () { window.prefillSettlement(customerId); };
    }(c.id));
    actionCell.appendChild(settleButton);
    row.appendChild(actionCell);
    rows.push(row);
  }
  replaceChildren(document.querySelector('#customers-table tbody'), rows);

  var feed = [];
  for (var j = 0; j < settlements.length; j++) {
    var s = settlements[j];
    var card = createElement('div', 'settlement-card');
    var top = createElement('div', 'settlement-card-top');
    appendText(top, 'span', '', s.customerName);
    var amount = appendText(top, 'span', '', '+' + fmtMoney(s.amount));
    amount.style.color = '#15803d';
    card.appendChild(top);
    appendText(card, 'div', 'settlement-card-sub', String(s.date || '') + ' · ' + String(s.mode || '').toUpperCase() + ' · ' + String(s.note || ''));
    feed.push(card);
  }
  if (!feed.length) feed.push(createElement('div', 'prod-cat', 'No settlements logged yet.'));
  replaceChildren(document.getElementById('settlements-list'), feed);
}

window.prefillSettlement = function (customerId) {
  document.getElementById('settle-customer').value = String(customerId);
  document.getElementById('settle-amount').focus();
};

function renderInventoryAuditTable() {
  var rows = [];
  for (var i = 0; i < allProducts.length; i++) {
    var p = allProducts[i];
    var sellable = p.sellable != null ? p.sellable : p.stock;
    var health = createElement('span', 'stock-pill in', 'Healthy');
    if (sellable === 0) {
      health = createElement('span', 'stock-pill out', 'Depleted');
    } else if (sellable <= 2) {
      health = createElement('span', 'stock-pill low', 'Critical (1-2 Left)');
    } else if (sellable <= p.reorderLevel) {
      health = createElement('span', 'stock-pill low', 'Below Reorder (' + p.reorderLevel + ')');
    }

    var row = createElement('tr');
    appendText(appendCell(row, '', ''), 'span', 'sku-code', p.sku);
    appendCell(row, p.name, '', 'strong');
    appendCell(row, p.category);
    appendText(appendCell(row, '', ''), 'span', 'hsn-badge', p.hsn);
    appendCell(row, String(p.gstPercent) + '%', 'r');
    appendCell(row, fmtMoney(p.price), 'r');
    appendCell(row, p.stock, 'r');
    appendCell(row, p.reserved || 0, 'r');
    appendCell(row, sellable, 'r', 'strong');
    appendCell(row, '', '').appendChild(health);
    rows.push(row);
  }
  replaceChildren(document.querySelector('#inventory-audit-table tbody'), rows);
}

function loadGstReconciliation() {
  get('/api/reports/gst-reconciliation', function (data) {
    if (!data || !data.rows) return;
    var pill = document.getElementById('recon-summary-pill');
    if (data.mismatchCount > 0) {
      pill.className = 'status-pill cancelled';
      pill.textContent = data.mismatchCount + ' of ' + data.totalChecked + ' Orders Mismatched (Δ ' + fmtMoney(data.totalDelta) + ')';
    } else {
      pill.className = 'status-pill completed';
      pill.textContent = 'All ' + data.totalChecked + ' Active Invoices Balanced';
    }

    var rows = [];
    for (var i = 0; i < data.rows.length; i++) {
      var r = data.rows[i];
      var badgeClass = r.matched ? 'status-pill completed' : 'status-pill cancelled';
      var badgeText = r.matched ? 'Matched' : 'Mismatch';

      var deltaStr = (r.delta > 0 ? '+' : '') + fmtMoney(r.delta);
      var row = createElement('tr');
      var orderCell = createElement('td');
      var invoiceButton = createElement('button', 'btn-link', '#' + r.orderId + ' ↗');
      invoiceButton.type = 'button';
      invoiceButton.addEventListener('click', function (orderId) {
        return function () { window.openInvoice(orderId); };
      }(r.orderId));
      orderCell.appendChild(invoiceButton);
      row.appendChild(orderCell);
      appendCell(row, r.date);
      appendCell(row, r.customer);
      var promoCell = createElement('td');
      if (r.coupon) appendText(promoCell, 'span', 'gst-badge', r.coupon);
      else promoCell.textContent = '-';
      row.appendChild(promoCell);
      appendCell(row, fmtMoney(r.ledgerSubtotal), 'r');
      appendCell(row, '-' + fmtMoney(r.ledgerDiscount), 'r');
      appendCell(row, fmtMoney(r.ledgerTax), 'r');
      appendCell(row, fmtMoney(r.ledgerTotal), 'r', 'strong');
      appendCell(row, '-' + fmtMoney(r.invoiceDiscount), 'r');
      appendCell(row, fmtMoney(r.invoiceTax), 'r');
      appendCell(row, fmtMoney(r.invoiceTotal), 'r', 'strong');
      var deltaCell = appendCell(row, deltaStr, 'r');
      deltaCell.style.color = r.matched ? '#15803d' : '#b91c1c';
      if (!r.matched) deltaCell.style.fontWeight = '700';
      appendText(appendCell(row, '', ''), 'span', badgeClass, badgeText);
      rows.push(row);
    }
    replaceChildren(document.querySelector('#recon-table tbody'), rows);
  }, true);
}

function showTab(which) {
  var tabs = ['new', 'orders', 'khata', 'audit'];
  for (var i = 0; i < tabs.length; i++) {
    var t = tabs[i];
    document.getElementById('view-' + t).style.display = (t === which) ? '' : 'none';
    document.getElementById('tab-' + t).className = (t === which) ? 'tab-link active' : 'tab-link';
  }
  if (which === 'orders') loadOrders();
  if (which === 'khata') loadCustomersDropdown();
  if (which === 'audit') {
    loadGstReconciliation();
    renderInventoryAuditTable();
  }
}

// Event bindings
document.getElementById('tab-new').onclick = function () { showTab('new'); return false; };
document.getElementById('tab-orders').onclick = function () { showTab('orders'); return false; };
document.getElementById('tab-khata').onclick = function () { showTab('khata'); return false; };
document.getElementById('tab-audit').onclick = function () { showTab('audit'); return false; };
document.getElementById('recon-alert-btn').onclick = function () { showTab('audit'); };

document.getElementById('pos-search').oninput = function () {
  renderCatalogTable();
};

var catButtons = document.querySelectorAll('#pos-categories .cat-pill');
for (var cIdx = 0; cIdx < catButtons.length; cIdx++) {
  catButtons[cIdx].onclick = function () {
    activeCategory = this.getAttribute('data-cat');
    for (var j = 0; j < catButtons.length; j++) {
      catButtons[j].className = 'cat-pill';
    }
    this.className = 'cat-pill active';
    renderCatalogTable();
  };
}

var promoChips = document.querySelectorAll('#promo-chips .promo-chip');
for (var pIdx = 0; pIdx < promoChips.length; pIdx++) {
  promoChips[pIdx].onclick = function () {
    document.getElementById('coupon').value = this.getAttribute('data-code');
    updateCartPreview();
  };
}

document.getElementById('coupon').oninput = function () {
  updateCartPreview();
};

document.getElementById('customer-select').onchange = function () {
  var val = this.value;
  var walkinGroup = document.getElementById('walkin-name-group');
  if (val) {
    walkinGroup.style.display = 'none';
  } else {
    walkinGroup.style.display = '';
  }
};

document.getElementById('clear-cart').onclick = function () {
  cartQuantities = {};
  document.getElementById('coupon').value = '';
  document.getElementById('customer').value = '';
  document.getElementById('customer-select').value = '';
  document.getElementById('walkin-name-group').style.display = '';
  document.getElementById('msg').className = '';
  document.getElementById('msg').textContent = '';
  renderCatalogTable();
  updateCartPreview();
};

document.getElementById('place').onclick = function () {
  var items = getSelectedCartItems();
  var msg = document.getElementById('msg');
  if (!items.length) {
    msg.className = 'err';
    msg.textContent = 'Pick at least one item from the catalog';
    return;
  }

  var selectedCustId = document.getElementById('customer-select').value;
  var payload = {
    items: items,
    customerId: selectedCustId ? Number(selectedCustId) : null,
    customer: document.getElementById('customer').value,
    paymentMode: document.getElementById('payment-mode').value,
    status: document.getElementById('order-status').value,
    coupon: document.getElementById('coupon').value
  };

  post('/api/orders', payload, function (status, res) {
    if (status === 201) {
      cartQuantities = {};
      msg.className = 'ok';
      msg.textContent = '';
      appendText(msg, 'strong', '', 'Order #' + res.id + ' placed!');
      msg.appendChild(document.createTextNode(' Ledger Total: ' + fmtMoney(res.total) + ' · '));
      var invoiceButton = createElement('button', 'btn-link', 'Open GST Invoice ↗');
      invoiceButton.type = 'button';
      invoiceButton.addEventListener('click', function (orderId) {
        return function () { window.openInvoice(orderId); };
      }(res.id));
      msg.appendChild(invoiceButton);
      loadProducts();
      updateCartPreview();
      loadDashboardSummary();
      loadCustomersDropdown();
    } else {
      msg.className = 'err';
      msg.textContent = (res && res.error) ? res.error : 'Order failed';
    }
  });
};

document.getElementById('btn-filter-orders').onclick = function () {
  loadOrders();
};

document.getElementById('btn-reset-orders').onclick = function () {
  document.getElementById('orders-search').value = '';
  document.getElementById('orders-status').value = 'all';
  document.getElementById('orders-from').value = '';
  document.getElementById('orders-to').value = '';
  loadOrders();
};

document.getElementById('btn-record-settlement').onclick = function () {
  var custId = document.getElementById('settle-customer').value;
  var amount = document.getElementById('settle-amount').value; // string from input
  var mode = document.getElementById('settle-mode').value;
  var note = document.getElementById('settle-note').value;
  var khataMsg = document.getElementById('khata-msg');

  post('/api/customers/' + custId + '/settle', {
    amount: amount,
    mode: mode,
    note: note
  }, function (status, res) {
    if (status === 201) {
      khataMsg.className = 'ok';
      khataMsg.textContent = 'Recorded settlement for ' + res.customer.name + '. Updated balance: ' + fmtMoney(res.customer.balance);
      document.getElementById('settle-amount').value = '';
      document.getElementById('settle-note').value = '';
      loadCustomersDropdown();
      loadDashboardSummary();
    } else {
      khataMsg.className = 'err';
      khataMsg.textContent = (res && res.error) ? res.error : 'Failed to record settlement';
    }
  });
};

// Initial boot
loadProducts();
loadCustomersDropdown();
loadDashboardSummary();
loadGstReconciliation();
