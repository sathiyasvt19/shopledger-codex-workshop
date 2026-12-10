// Date utilities for ShopLedger (Indian DD/MM/YYYY format)

function pad2(n) {
  return ('0' + n).slice(-2);
}

function parseDateParts(value) {
  if (value == null) return null;
  var input = String(value).trim();
  var day;
  var month;
  var year;
  var match;

  if ((match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input))) {
    year = Number(match[1]);
    month = Number(match[2]);
    day = Number(match[3]);
  } else if ((match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(input))) {
    day = Number(match[1]);
    month = Number(match[2]);
    year = Number(match[3]);
  } else {
    return null;
  }

  if (year < 1 || year > 9999 || month < 1 || month > 12) return null;
  var leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  var daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (day < 1 || day > daysInMonth[month - 1]) return null;

  return { day: day, month: month, year: year };
}

exports.today = function () {
  var d = new Date();
  return pad2(d.getDate()) + '/' + pad2(d.getMonth() + 1) + '/' + d.getFullYear();
};

// Added for date-picker filtering (Vikram, Oct 2021)
// Accepts either DD/MM/YYYY or YYYY-MM-DD and normalizes for string comparison
exports.normalizeDateKey = function (str) {
  var parts = parseDateParts(str);
  if (!parts) return '';
  return pad2(parts.day) + '/' + pad2(parts.month) + '/' + parts.year;
};

// Returns a numeric YYYYMMDD key for chronological sorting and comparisons.
exports.toDateNumber = function (str) {
  var parts = parseDateParts(str);
  if (!parts) return NaN;
  return parts.year * 10000 + parts.month * 100 + parts.day;
};

exports.getFiscalYear = function (dateStr) {
  var s = exports.normalizeDateKey(dateStr);
  var parts = s.split('/');
  if (parts.length !== 3) return 'FY21-22';
  var month = parseInt(parts[1], 10);
  var year = parseInt(parts[2], 10);
  if (month >= 4) {
    return 'FY' + String(year).slice(-2) + '-' + String(year + 1).slice(-2);
  }
  return 'FY' + String(year - 1).slice(-2) + '-' + String(year).slice(-2);
};
