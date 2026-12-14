const assert = require("node:assert/strict");
const { C } = require("./js/complex.js");

const tolerance = 1e-12;

const cases = [
  ["Normal impedance", 0.01, 0.1, 100/101, -1000/101],
  ["Very small impedance", 1e-200, 1e-200, 5e199, -5e199],
  ["Very large impedance", 1e200, 1e200, 5e-201, -5e-201]
];

for (const [label, R, X, expectedRe, expectedIm] of cases) {
  const y = C.div(C.make(1, 0), C.make(R, X));

  assert.ok(Number.isFinite(y.re));
  assert.ok(Number.isFinite(y.im));

  assert.ok(Math.abs(y.re / expectedRe - 1) < tolerance);
  assert.ok(Math.abs(y.im / expectedIm - 1) < tolerance);

  console.log("PASS:", label);
}

assert.throws(
  () => C.div(C.make(1, 0), C.make(1e-310, 0)),
  /exceeds numerical range/
);
console.log("PASS: Unrepresentable reciprocal rejected");

assert.throws(
  () => C.div(C.make(1, 0), C.zero()),
  /division by zero/
);
console.log("PASS: Zero denominator rejected");

assert.throws(
  () => C.div(C.make(1, 0), C.make(Infinity, 0)),
  /finite operands/
);
console.log("PASS: Non-finite operand rejected");

console.log("\nALL 6 NUMERICAL SAFETY TESTS PASSED");
