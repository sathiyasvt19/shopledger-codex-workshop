'use strict';

function roundCents(value) {
  return Math.round((Number(value) + 1e-9) * 100);
}

// Allocate a cart discount in integer cents so rounded line amounts add up to
// the same discount shown in the cart total.
module.exports = function allocateDiscount(lines, discount) {
  var grossCents = lines.map(function (line) {
    var cents = roundCents(line);
    if (!Number.isSafeInteger(cents) || cents < 0) throw new RangeError('Line gross must be nonnegative safe cents');
    return BigInt(cents);
  });
  var grossTotal = grossCents.reduce(function (sum, cents) { return sum + cents; }, 0n);
  var targetNumber = roundCents(discount);
  if (!Number.isSafeInteger(targetNumber) || targetNumber < 0) {
    throw new RangeError('Discount must be nonnegative safe cents');
  }
  var target = BigInt(targetNumber) < grossTotal ? BigInt(targetNumber) : grossTotal;
  if (!target || !grossTotal) return grossCents.map(function () { return 0; });

  var shares = grossCents.map(function (cents, index) {
    var numerator = target * cents;
    return { index: index, cents: numerator / grossTotal, remainder: numerator % grossTotal };
  });
  var assigned = shares.reduce(function (sum, share) { return sum + share.cents; }, 0n);
  shares.slice().sort(function (a, b) {
    if (a.remainder === b.remainder) return a.index - b.index;
    return a.remainder > b.remainder ? -1 : 1;
  }).slice(0, Number(target - assigned)).forEach(function (share) {
    shares[share.index].cents += 1n;
  });

  return shares.map(function (share) { return Number(share.cents) / 100; });
};
