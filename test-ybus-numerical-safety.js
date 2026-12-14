const assert = require("node:assert/strict");

const {
  PowerSystem, Bus, Line, Transformer, Shunt
} = require("./js/models.js");

const { buildYbusV2 } = require("./js/ybus-v2.js");

function createSystem() {
  const s = new PowerSystem();

  s.addBus(new Bus({ id: 1, type: "Slack" }));
  s.addBus(new Bus({ id: 2, type: "PQ" }));

  return s;
}

let passed = 0;

// Valid transformer tap ratios.
for (const tapRatio of [1, 1.05, 0.95]) {
  const s = createSystem();

  s.addTransformer(new Transformer({
    from: 1, to: 2,
    R: 0.01, X: 0.1,
    tapRatio
  }));

  const Y = buildYbusV2(s);

  assert.ok(Y.every(row => row.every(
    z => Number.isFinite(z.re) && Number.isFinite(z.im)
  )));

  assert.ok(
    Math.abs(Y[0][0].re - (100/101)/(tapRatio*tapRatio)) < 1e-12
  );

  assert.ok(
    Math.abs(Y[0][0].im - (-1000/101)/(tapRatio*tapRatio)) < 1e-12
  );

  passed++;
  console.log("PASS: Valid transformer tap", tapRatio);
}

// Extreme transformer tap ratios.
for (const tapRatio of [1e-200, 1e200, 1e-310]) {
  const s = createSystem();

  s.addTransformer(new Transformer({
    from: 1, to: 2,
    R: 0.01, X: 0.1,
    tapRatio
  }));

  assert.throws(
    () => buildYbusV2(s),
    /exceeds numerical range/
  );

  passed++;
  console.log("PASS: Extreme transformer tap rejected", tapRatio);
}

// Overflow protection.
function checkOverflow(label, configure) {
  const s = createSystem();
  configure(s);

  assert.throws(
    () => buildYbusV2(s),
    /Ybus admittance exceeds numerical range/
  );

  passed++;
  console.log("PASS:", label);
}

checkOverflow("Transmission-line accumulation overflow", s => {
  for (let i = 0; i < 2; i++) {
    s.addLine(new Line({
      from: 1, to: 2,
      R: 1e-308, X: 0
    }));
  }
});

checkOverflow("Transformer admittance overflow", s => {
  s.addTransformer(new Transformer({
    from: 1, to: 2,
    R: 0.01, X: 0.1,
    tapRatio: 1e-154
  }));
});

checkOverflow("Independent shunt accumulation overflow", s => {
  for (let i = 0; i < 2; i++) {
    s.addShunt(new Shunt({
      busId: 2, G: 1e308, B: 0
    }));
  }
});

console.log(`\nALL ${passed} YBUS NUMERICAL SAFETY TESTS PASSED`);

// Independent Ybus structural validation.
{
  const collections = [
    "buses", "lines", "transformers", "shunts"
  ];

  const malformed = [
    ["Null collection", () => null],
    ["Non-array collection", () => ({})],
    ["Null entry", () => [null]],
    ["Primitive entry", () => [123]],
    ["Nested array entry", () => [[]]],
    ["Sparse array entry", () => new Array(1)]
  ];

  let structuralPassed = 0;

  for (const field of collections) {
    for (const [label, createValue] of malformed) {
      const s = createSystem();

      s[field] = createValue();

      assert.throws(
        () => buildYbusV2(s),
        /Invalid.*model|Invalid Ybus/
      );

      structuralPassed++;
      console.log(`PASS: ${field} - ${label}`);
    }
  }

  for (const field of ["buses", "lines"]) {
    const s = createSystem();

    delete s[field];

    assert.throws(
      () => buildYbusV2(s),
      /Invalid.*model|Invalid Ybus/
    );

    structuralPassed++;
    console.log(`PASS: Missing required ${field} collection`);
  }

  const s = createSystem();

  s.buses.forEach(bus => bus.type = "PQ");

  delete s.transformers;
  delete s.shunts;

  const Y = buildYbusV2(s);

  assert.equal(Y.length, 2);
  assert.ok(Y.every(row => row.length === 2));

  assert.ok(Y.every(row => row.every(
    z => z.re === 0 && z.im === 0
  )));

  structuralPassed++;

  console.log("PASS: Optional collections may be omitted");
  console.log("PASS: Ybus construction without Slack bus");

  console.log(
    `ALL ${structuralPassed} YBUS STRUCTURAL TEST SCENARIOS PASSED`
  );
}

// Independent Ybus identifier safety.
{
  const assert = require("node:assert/strict");
  const { buildYbusV2 } = require("./js/ybus-v2.js");

  const identifiers = [
    Symbol("invalid"),
    Object.create(null),
    {},
    [],
    NaN,
    Infinity,
    null,
    undefined,
    "",
    " ",
    false,
    1.5,
    9007199254740992
  ];

  const scenarios = [
    ["Bus ID", s => s.buses[0], "id",
      "Invalid Ybus bus identifier."],
    ["Line from", s => s.lines[0], "from",
      "Line has invalid bus reference."],
    ["Line to", s => s.lines[0], "to",
      "Line has invalid bus reference."],
    ["Transformer from", s => s.transformers[0], "from",
      "Transformer has invalid bus reference."],
    ["Transformer to", s => s.transformers[0], "to",
      "Transformer has invalid bus reference."],
    ["Shunt bus", s => s.shunts[0], "busId",
      "Shunt has invalid bus reference."]
  ];

  let identifierPassed = 0;

  for (const [label, select, field, expected] of scenarios) {
    for (const [index, id] of identifiers.entries()) {
      const system = {
        buses: [{ id: 1 }, { id: 2 }],
        lines: [
          { from: 1, to: 2, R: 0.01, X: 0.1 }
        ],
        transformers: [
          { from: 1, to: 2, R: 0.01, X: 0.1 }
        ],
        shunts: [
          { busId: 2, G: 0, B: 0.01 }
        ]
      };

      select(system)[field] = id;

      assert.throws(
        () => buildYbusV2(system),
        error => error.message === expected
      );

      identifierPassed++;
      console.log(`PASS: ${label} - scenario ${index + 1}`);
    }
  }

  console.log(
    `ALL ${identifierPassed} YBUS IDENTIFIER SAFETY TESTS PASSED`
  );
}
