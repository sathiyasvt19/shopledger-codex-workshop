'use strict';

var assert = require('node:assert/strict');
var crypto = require('node:crypto');
var fs = require('node:fs');
var os = require('node:os');
var path = require('node:path');
var spawn = require('node:child_process').spawn;
var net = require('node:net');

var baseUrl;
var adminKey;
var activeServer;
var receivedSignal;

function handleSignal(signal) {
  receivedSignal = signal;
  if (activeServer && activeServer.exitCode === null && activeServer.signalCode === null) {
    try { activeServer.kill('SIGTERM'); } catch (error) { /* The child may already have exited. */ }
  }
}

process.once('SIGINT', function () { handleSignal('SIGINT'); });
process.once('SIGTERM', function () { handleSignal('SIGTERM'); });

var passed = 0;

function pass(label) {
  passed++;
  process.stdout.write('PASS ' + label + '\n');
}

async function request(path, options) {
  options = options || {};
  var headers = Object.assign({}, options.headers || {});
  if (options.admin) headers['X-Admin-Key'] = options.admin === true ? adminKey : options.admin;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  return fetch(new URL(path, baseUrl), {
    method: options.method || 'GET',
    headers: headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: AbortSignal.timeout(10000)
  });
}

async function json(response) {
  return response.json();
}

async function stateSnapshot(productId, customerId) {
  var results = await Promise.all([
    request('/api/products'),
    request('/api/orders?status=all', { admin: true }),
    request('/api/customers', { admin: true }),
    request('/api/reports/dashboard', { admin: true })
  ]);
  results.forEach(function (response) { assert.equal(response.status, 200); });
  var products = await json(results[0]);
  var orders = await json(results[1]);
  var customers = await json(results[2]);
  var dashboard = await json(results[3]);
  var product = products.find(function (entry) { return String(entry.id) === String(productId); });
  var customer = customers.customers.find(function (entry) { return String(entry.id) === String(customerId); });
  assert.ok(product, 'synthetic product exists');
  assert.ok(customer, 'synthetic Khata customer exists');
  return {
    stock: product.stock,
    reserved: product.reserved,
    orderCount: orders.length,
    balance: customer.balance,
    auditCount: dashboard.recentAudit.length
  };
}

async function expectStatus(path, options, expected, label) {
  var response = await request(path, options);
  assert.equal(response.status, expected, label + ' status');
  pass(label);
  return response;
}

function allocatePort() {
  return new Promise(function (resolve, reject) {
    var listener = net.createServer();
    listener.once('error', reject);
    listener.listen(0, '127.0.0.1', function () {
      var port = listener.address().port;
      listener.close(function (error) {
        if (error) reject(error);
        else resolve(port);
      });
    });
  });
}

function copyFilter(sourceRoot, entryPath) {
  var relative = path.relative(sourceRoot, entryPath);
  var parts = relative.split(path.sep);
  var name = path.basename(entryPath);
  if (name === '.env' || name === '.git' || name === 'node_modules' ||
      name === '.cache' || name === '.pytest_cache' || name === '.vite' ||
      name === '.parcel-cache' || name === '.turbo' || name === '__pycache__' ||
      name === 'coverage' || name === '.DS_Store' || name === 'logs' ||
      name === 'log' || name === 'tmp' || name === 'temp') return false;
  if (parts[0] === 'data' && parts.length > 1 &&
      !(parts.length === 2 && parts[1] === 'db.example.json')) return false;
  return true;
}

function delay(milliseconds) {
  return new Promise(function (resolve) { setTimeout(resolve, milliseconds); });
}

async function waitUntilReady(server, url) {
  for (var attempt = 0; attempt < 50; attempt++) {
    if (server.startError) throw new Error('Could not start the temporary server.');
    if (server.exitCode !== null || server.signalCode !== null) {
      throw new Error('Temporary server exited before becoming ready.');
    }
    try {
      var response = await fetch(url);
      if (response.status === 200) return;
    } catch (error) {
      // The server may still be binding its loopback port.
    }
    await delay(100);
  }
  throw new Error('Temporary server did not become ready within five seconds.');
}

async function runHttpChecks() {
  var root = await expectStatus('/', {}, 200, 'root page responds');
  assert.match(root.headers.get('content-type') || '', /text\/html/);

  var productResponse = await expectStatus('/api/products', {}, 200, 'public product catalog');
  var products = await json(productResponse);
  var rice = products.find(function (entry) { return entry.sku === 'SAMPLE-RICE'; });
  assert.ok(rice, 'synthetic Sample Rice is present');

  var couponResponse = await expectStatus('/api/coupons', {}, 200, 'public coupons');
  assert.ok(Array.isArray(await json(couponResponse)));

  var previewResponse = await expectStatus('/api/pricing/preview', {
    method: 'POST', body: { items: [{ id: rice.id, qty: 2 }], coupon: 'WELCOME' }
  }, 200, 'public pricing preview');
  assert.ok((await json(previewResponse)).totals);

  var unauthCustomers = await request('/api/customers');
  var wrongKeyCustomers = await request('/api/customers', { admin: 'incorrect-smoke-key' });
  assert.equal(unauthCustomers.status, 401);
  assert.equal(wrongKeyCustomers.status, 401);
  pass('missing and incorrect admin keys are rejected');

  var initial = await stateSnapshot(rice.id, 1);
  var rejectedPayload = { items: [{ id: rice.id, qty: 1 }], paymentMode: 'cash' };
  await expectStatus('/api/orders', { method: 'POST', body: rejectedPayload }, 401, 'unauthenticated billing is rejected');
  await expectStatus('/api/orders', {
    method: 'POST', body: rejectedPayload, admin: 'incorrect-smoke-key'
  }, 401, 'incorrect key cannot bill');
  assert.deepEqual(await stateSnapshot(rice.id, 1), initial);
  pass('rejected billing leaves synthetic state unchanged');

  var khataResponse = await expectStatus('/api/orders', {
    method: 'POST',
    admin: true,
    body: {
      customerId: 1,
      paymentMode: 'khata',
      status: 'completed',
      coupon: 'WELCOME',
      items: [{ id: rice.id, qty: 2 }]
    }
  }, 201, 'Khata order is billed');
  var khataOrder = await json(khataResponse);
  var afterKhata = await stateSnapshot(rice.id, 1);
  assert.equal(afterKhata.stock, initial.stock - 2);
  assert.equal(afterKhata.balance, khataOrder.total);
  pass('billing deducts stock and adds the order total to Khata');

  var failedQuantityState = afterKhata;
  await expectStatus('/api/orders', {
    method: 'POST', admin: true,
    body: { items: [{ id: rice.id, qty: 0 }], paymentMode: 'cash' }
  }, 400, 'invalid quantity is rejected');
  await expectStatus('/api/orders', {
    method: 'POST', admin: true,
    body: { items: [{ id: rice.id, qty: 12 }, { id: String(rice.id), qty: 12 }], paymentMode: 'cash' }
  }, 409, 'duplicate lines cannot oversell stock');
  assert.deepEqual(await stateSnapshot(rice.id, 1), failedQuantityState);
  pass('rejected quantity and oversell attempts leave state unchanged');

  await expectStatus('/orders/' + khataOrder.id + '/invoice', {}, 401, 'invoice rejects missing admin key');
  await expectStatus('/orders/' + khataOrder.id + '/invoice', {
    admin: 'incorrect-smoke-key'
  }, 401, 'invoice rejects incorrect admin key');
  var invoiceResponse = await expectStatus('/orders/' + khataOrder.id + '/invoice', {
    admin: true
  }, 200, 'invoice opens with admin key');
  assert.match(invoiceResponse.headers.get('content-type') || '', /text\/html/);
  assert.match(await invoiceResponse.text(), /Sample Khata Account/);

  var settlementResponse = await expectStatus('/api/customers/1/settle', {
    method: 'POST', admin: true,
    body: { amount: '20.00', mode: 'upi', note: 'synthetic HTTP smoke test' }
  }, 201, 'Khata settlement succeeds');
  var settlement = await json(settlementResponse);
  assert.equal(settlement.settlement.mode, 'upi');
  var afterSettlement = await stateSnapshot(rice.id, 1);
  assert.equal(afterSettlement.balance, Math.round((khataOrder.total - 20) * 100) / 100);
  pass('settlement reduces the sample customer balance');

  var cashResponse = await expectStatus('/api/orders', {
    method: 'POST', admin: true,
    body: { customer: 'Synthetic Smoke Walk-in', paymentMode: 'cash', items: [{ id: rice.id, qty: 1 }] }
  }, 201, 'cash order succeeds');
  var cashOrder = await json(cashResponse);
  var afterCash = await stateSnapshot(rice.id, 1);
  assert.equal(afterCash.stock, afterSettlement.stock - 1);

  await expectStatus('/api/orders/' + cashOrder.id + '/cancel', {
    method: 'POST', body: { reason: 'HTTP smoke test' }
  }, 401, 'unauthenticated cancellation is rejected');
  assert.deepEqual(await stateSnapshot(rice.id, 1), afterCash);

  var cancelResponse = await expectStatus('/api/orders/' + cashOrder.id + '/cancel', {
    method: 'POST', admin: true, body: { reason: 'Synthetic HTTP smoke test' }
  }, 200, 'authorized cancellation succeeds');
  assert.equal((await json(cancelResponse)).status, 'cancelled');
  var afterCancel = await stateSnapshot(rice.id, 1);
  assert.equal(afterCancel.stock, afterSettlement.stock);
  assert.equal(afterCancel.balance, afterSettlement.balance);
  pass('cancellation restores stock and preserves the settled Khata balance');

  var report = await json(await expectStatus('/api/reports/dashboard', {
    admin: true
  }, 200, 'dashboard requires and accepts admin key'));
  assert.equal(report.summary.totalKhataReceivable, afterSettlement.balance);
  var reconciliation = await json(await expectStatus('/api/reports/gst-reconciliation', {
    admin: true
  }, 200, 'GST reconciliation requires and accepts admin key'));
  assert.ok(reconciliation.rows.some(function (entry) {
    return String(entry.orderId) === String(khataOrder.id) && entry.matched;
  }));
  pass('dashboard balance and active invoice reconciliation are consistent');

  process.stdout.write('HTTP smoke checks passed: ' + passed + '\n');
}

async function main() {
  var sourceRoot = path.resolve(__dirname, '..');
  var temporaryRoot;
  var server;
  try {
    temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'shopledger-http-smoke-'));
    fs.cpSync(sourceRoot, temporaryRoot, {
      recursive: true,
      filter: function (entryPath) { return copyFilter(sourceRoot, entryPath); }
    });

    var sourceDependencies = path.join(sourceRoot, 'node_modules');
    if (!fs.existsSync(sourceDependencies)) {
      throw new Error('Dependencies are not installed. Run npm ci before the HTTP smoke test.');
    }
    fs.symlinkSync(sourceDependencies, path.join(temporaryRoot, 'node_modules'), 'dir');

    var databasePath = path.join(temporaryRoot, 'data', 'db.json');
    fs.copyFileSync(path.join(temporaryRoot, 'data', 'db.example.json'), databasePath, fs.constants.COPYFILE_EXCL);

    var port = await allocatePort();
    adminKey = crypto.randomBytes(32).toString('hex');
    baseUrl = new URL('http://127.0.0.1:' + port + '/');
    server = spawn(process.execPath, ['server.js'], {
      cwd: temporaryRoot,
      env: Object.assign({}, process.env, {
        ADMIN_KEY: adminKey,
        HOST: '127.0.0.1',
        PORT: String(port)
      }),
      stdio: 'ignore'
    });
    activeServer = server;
    server.once('error', function (error) { server.startError = error; });

    await waitUntilReady(server, baseUrl);
    await runHttpChecks();
  } finally {
    if (server && server.exitCode === null && server.signalCode === null) {
      try { server.kill('SIGTERM'); } catch (error) { /* The child may already have exited. */ }
      await new Promise(function (resolve) {
        var timeout = setTimeout(resolve, 3000);
        server.once('exit', function () {
          clearTimeout(timeout);
          resolve();
        });
      });
      if (server.exitCode === null && server.signalCode === null) {
        try { server.kill('SIGKILL'); } catch (error) { /* The child may already have exited. */ }
        await new Promise(function (resolve) { server.once('exit', resolve); });
      }
    }
    activeServer = null;
    if (temporaryRoot) fs.rmSync(temporaryRoot, { recursive: true, force: true });
    if (receivedSignal) process.exitCode = receivedSignal === 'SIGINT' ? 130 : 143;
  }
}

main().catch(function (error) {
  process.stderr.write('HTTP smoke check failed: ' + error.message + '\n');
  process.exitCode = 1;
});
