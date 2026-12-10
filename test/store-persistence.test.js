'use strict';

var assert = require('node:assert/strict');
var fs = require('node:fs');
var path = require('node:path');
var test = require('node:test');
var store = require('../lib/store');

test('database writes serialize to a sibling temporary file and atomically rename it', function () {
  var originalWrite = fs.writeFileSync;
  var originalRename = fs.renameSync;
  var writes = [];
  var renames = [];
  fs.writeFileSync = function (filePath, contents, options) {
    writes.push({ path: filePath, contents: contents, options: options });
  };
  fs.renameSync = function (from, to) { renames.push({ from: from, to: to }); };

  try {
    var data = { products: [], orders: [], customers: [], settlements: [], auditLog: [] };
    store.write(data);

    var target = path.join(__dirname, '..', 'data', 'db.json');
    assert.equal(writes.length, 1);
    assert.equal(writes[0].path, target.replace(/\.json$/, '-' + process.pid + '.tmp.json'));
    assert.equal(writes[0].options.mode, 0o600);
    assert.equal(JSON.parse(writes[0].contents).nextOrderId, 1001);
    assert.equal(renames.length, 1);
    assert.equal(renames[0].from, writes[0].path);
    assert.equal(renames[0].to, target);
  } finally {
    fs.writeFileSync = originalWrite;
    fs.renameSync = originalRename;
  }
});

test('database write removes a temporary file after a write failure and rethrows', function () {
  var originalWrite = fs.writeFileSync;
  var originalRename = fs.renameSync;
  var originalUnlink = fs.unlinkSync;
  var attemptedPath;
  var removedPath;
  fs.writeFileSync = function (filePath) {
    attemptedPath = filePath;
    throw new Error('simulated write failure');
  };
  fs.renameSync = function () { throw new Error('rename must not run'); };
  fs.unlinkSync = function (filePath) { removedPath = filePath; };

  try {
    assert.throws(function () { store.write({}); }, /simulated write failure/);
    assert.equal(removedPath, attemptedPath);
  } finally {
    fs.writeFileSync = originalWrite;
    fs.renameSync = originalRename;
    fs.unlinkSync = originalUnlink;
  }
});

test('database write removes a temporary file after a rename failure and rethrows', function () {
  var originalWrite = fs.writeFileSync;
  var originalRename = fs.renameSync;
  var originalUnlink = fs.unlinkSync;
  var attemptedPath;
  var removedPath;
  fs.writeFileSync = function (filePath) { attemptedPath = filePath; };
  fs.renameSync = function () { throw new Error('simulated rename failure'); };
  fs.unlinkSync = function (filePath) { removedPath = filePath; };

  try {
    assert.throws(function () { store.write({}); }, /simulated rename failure/);
    assert.equal(removedPath, attemptedPath);
  } finally {
    fs.writeFileSync = originalWrite;
    fs.renameSync = originalRename;
    fs.unlinkSync = originalUnlink;
  }
});
