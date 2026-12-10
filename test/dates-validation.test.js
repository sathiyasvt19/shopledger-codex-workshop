'use strict';

var assert = require('node:assert/strict');
var test = require('node:test');
var dates = require('../lib/dates');

test('accepts valid Indian and date-picker calendar dates', function () {
  assert.equal(dates.toDateNumber('28/02/2024'), 20240228);
  assert.equal(dates.toDateNumber('2024-02-29'), 20240229);
  assert.equal(dates.toDateNumber('01/03/2024'), 20240301);
});

test('rejects impossible, malformed, and out-of-range dates', function () {
  [
    '29/02/2023',
    '31/04/2024',
    '00/01/2024',
    '01/13/2024',
    '2024-02-30',
    '2024-13-01',
    '2024-2-01',
    'not-a-date',
    ''
  ].forEach(function (value) {
    assert.equal(Number.isNaN(dates.toDateNumber(value)), true, value);
  });
});
