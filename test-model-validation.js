const assert = require("node:assert/strict");

global.window = global;

require("./js/complex.js");

const {
  PowerSystem,
  Bus,
  Line,
  Transformer,
  Generator,
  Shunt
} = require("./js/models.js");

require("./js/ybus.js");
require("./js/ybus-v2.js");
require("./js/results.js");
require("./js/newton.js");

const { solveNewtonV2 } = require("./js/newton-v2.js");

require("./js/gaussseidel.js");

const { solveGaussSeidelV2 } =
  require("./js/gaussseidel-v2.js");

const { solvePowerFlow } = require("./js/solver.js");

function createSystem() {
  const s = new PowerSystem({
    baseMVA: 100,
    baseKV: 110
  });

  s.addBus(new Bus({
    id: 1, type: "Slack", baseKV: 110
  }));

  s.addBus(new Bus({
    id: 2, type: "PQ", baseKV: 110,
    Pload: 0.3, Qload: 0.1
  }));

  s.addLine(new Line({
    from: 1, to: 2,
    R: 0.01, X: 0.1
  }));

  return s;
}

let passed = 0;

function check(label, mutate, expected) {
  const s = createSystem();
  mutate(s);

  const result = s.validate();

  assert.equal(result.valid, false, label);
  assert.ok(
    result.errors.some(e => e.includes(expected)),
    label + ": " + result.errors.join("; ")
  );

  assert.throws(
    () => solveNewtonV2(s),
    e => e.message.includes(expected)
  );

  assert.throws(
    () => solveGaussSeidelV2(s),
    e => e.message.includes(expected)
  );

  for (const method of ["Newton-Raphson", "Gauss-Seidel"]) {
    const output = solvePowerFlow(s, { method });

    assert.equal(output.success, false);
    assert.equal(output.method, method);
    assert.ok(output.errors.some(e => e.includes(expected)));
  }

  passed++;
  console.log("PASS:", label);
}

console.log("=== SYSTEM BASE VALIDATION ===");

for (const value of [0, -100, NaN, Infinity, null, false, undefined, "100"]) {
  check(
    `Invalid baseMVA: ${String(value)}`,
    s => { s.baseMVA = value; },
    "Base MVA must be positive"
  );
}

check("Invalid baseKV", s => {
  s.baseKV = 0;
}, "Base kV must be positive");

console.log("\n=== BUS VALIDATION ===");

for (const value of [NaN, Infinity, null, undefined, "", " ", false, 1.5]) {
  check(
    `Invalid bus ID: ${String(value)}`,
    s => { s.buses[1].id = value; },
    "Invalid bus identifier"
  );
}

check("Duplicate bus ID", s => {
  s.buses[1].id = 1;
}, "Duplicate bus id");

check("Zero bus voltage", s => {
  s.buses[1].V = 0;
}, "Invalid voltage magnitude");

check("NaN bus voltage", s => {
  s.buses[1].V = NaN;
}, "Invalid voltage magnitude");

check("Infinite voltage angle", s => {
  s.buses[1].delta = Infinity;
}, "Invalid voltage angle");

check("Invalid bus voltage base", s => {
  s.buses[1].baseKV = -1;
}, "Invalid voltage base");

check("Invalid bus type", s => {
  s.buses[1].type = "Unknown";
}, "Invalid bus type");

for (const field of ["Pgen", "Qgen", "Pload", "Qload"]) {
  for (const value of [NaN, Infinity, null, "0.5"]) {
    check(
      `Invalid ${field}: ${String(value)}`,
      s => { s.buses[1][field] = value; },
      `Invalid ${field}`
    );
  }
}

check("Missing Slack bus", s => {
  s.buses[0].type = "PQ";
}, "No Slack bus");

check("Multiple Slack buses", s => {
  s.buses[1].type = "Slack";
}, "Multiple Slack buses");

check("Empty system", s => {
  s.buses = [];
}, "System has no buses");

console.log("\n=== LINE VALIDATION ===");

for (const field of ["R", "X", "G", "B"]) {
  check(`Invalid line ${field}`, s => {
    s.lines[0][field] = NaN;
  }, "non-finite parameters");
}

check("Line self-loop", s => {
  s.lines[0].to = 1;
}, "connects a bus to itself");

check("Unknown line endpoint", s => {
  s.lines[0].to = 99;
}, "references unknown bus");

check("Zero line impedance", s => {
  s.lines[0].R = 0;
  s.lines[0].X = 0;
}, "zero impedance");

for (const value of [0, -10, NaN, Infinity, "100"]) {
  check(`Invalid line rating: ${String(value)}`, s => {
    s.lines[0].ratingMVA = value;
  }, "invalid MVA rating");
}

console.log("\n=== TRANSFORMER VALIDATION ===");

function addTransformer(s, overrides) {
  s.addTransformer(new Transformer({
    from: 1, to: 2,
    R: 0.01, X: 0.1,
    ...overrides
  }));
}

for (const value of [0, -1]) {
  check(`Invalid tap ratio: ${value}`, s => {
    addTransformer(s, { tapRatio: value });
  }, "invalid tap ratio");
}

for (const field of ["R", "X", "G", "B", "tapRatio", "phaseShift"]) {
  check(`Invalid transformer ${field}`, s => {
    addTransformer(s, { [field]: NaN });
  }, "non-finite parameters");
}

check("Transformer self-loop", s => {
  addTransformer(s, { to: 1 });
}, "connects a bus to itself");

check("Unknown transformer endpoint", s => {
  addTransformer(s, { to: 99 });
}, "references unknown bus");

check("Zero transformer impedance", s => {
  addTransformer(s, { R: 0, X: 0 });
}, "zero impedance");

check("Invalid transformer rating", s => {
  addTransformer(s, { ratingMVA: -10 });
}, "invalid MVA rating");

console.log("\n=== GENERATOR VALIDATION ===");

check("Unknown generator bus", s => {
  s.addGenerator(new Generator({ busId: 99 }));
}, "Generator references unknown bus");

check("Invalid generator power", s => {
  s.addGenerator(new Generator({ busId: 1, P: NaN }));
}, "Invalid generator active power");

check("Invalid generator voltage setpoint", s => {
  s.addGenerator(new Generator({ busId: 1, Vset: 0 }));
}, "Invalid generator voltage setpoint");

check("Reversed generator reactive limits", s => {
  s.addGenerator(new Generator({
    busId: 1, Qmin: 1, Qmax: -1
  }));
}, "Invalid reactive-power limits");

console.log("\n=== SHUNT VALIDATION ===");

check("Unknown shunt bus", s => {
  s.addShunt(new Shunt({ busId: 99 }));
}, "Shunt references unknown bus");

check("Invalid shunt conductance", s => {
  s.addShunt(new Shunt({ busId: 2, G: NaN }));
}, "Invalid shunt conductance");

check("Invalid shunt susceptance", s => {
  s.addShunt(new Shunt({ busId: 2, B: Infinity }));
}, "Invalid shunt susceptance");

console.log("\n=== VALID SYSTEM CONTROL ===");

const valid = createSystem();

assert.equal(valid.validate().valid, true);

for (const method of ["Newton-Raphson", "Gauss-Seidel"]) {
  const result = solvePowerFlow(createSystem(), { method });
  assert.equal(result.converged, true, JSON.stringify(result.errors));
  console.log("PASS: Valid system accepted by", method);
}

console.log("\n========================================");
console.log("INVALID-INPUT SCENARIOS PASSED:", passed);
console.log("VALID SYSTEM CONTROLS PASSED: 2");
console.log("ALL VALIDATION TESTS PASSED");
console.log("========================================");

// Model collection structural validation.
{
  const collections = [
    "buses",
    "lines",
    "transformers",
    "generators",
    "shunts"
  ];

  const malformed = [
    ["Null collection", () => null],
    ["Undefined collection", () => undefined],
    ["Non-array collection", () => ({})],
    ["Null entry", () => [null]],
    ["Primitive entry", () => [123]],
    ["Nested array entry", () => [[]]],
    ["Sparse array entry", () => new Array(1)]
  ];

  let structuralPassed = 0;

  for (const field of collections) {
    for (const [label, createValue] of malformed) {
      const system = createSystem();

      system[field] = createValue();

      const result = system.validate();

      assert.equal(result.valid, false);
      assert.ok(Array.isArray(result.errors));
      assert.ok(result.errors.some(e => e.includes(field)));

      for (const solve of [solveNewtonV2, solveGaussSeidelV2]) {
        assert.throws(
          () => solve(system),
          /Invalid PowerSystem V2 model|Invalid .* collection|Invalid .* entry/
        );
      }

      for (const method of ["Newton-Raphson", "Gauss-Seidel"]) {
        const response = solvePowerFlow(system, { method });

        assert.equal(response.success, false);
        assert.equal(response.method, method);
        assert.ok(Array.isArray(response.errors));
        assert.ok(response.errors.length > 0);
      }

      structuralPassed++;

      console.log(`PASS: ${field} - ${label} (model and solvers)`);
    }
  }

  console.log(
    `ALL ${structuralPassed} STRUCTURAL VALIDATION TESTS PASSED`
  );
}

// Dispatcher options validation.
{
  const cases = [
    ["Null options", null],
    ["Numeric options", 123],
    ["String options", "Newton-Raphson"],
    ["Boolean options", false],
    ["Array options", []],
    ["Unsupported method", { method: "Invalid" }],
    ["Empty method", { method: "" }],
    ["Numeric method", { method: 123 }],
    ["Boolean method", { method: false }],
    ["Array method", { method: [] }],
    ["Object method", { method: {} }]
  ];

  let optionsPassed = 0;

  for (const [label, options] of cases) {
    const result = solvePowerFlow(createSystem(), options);

    assert.equal(result.success, false);
    assert.ok(Array.isArray(result.errors));

    assert.ok(result.errors.some(
      e => /Invalid solver options|Invalid or unsupported power flow method/.test(e)
    ));

    optionsPassed++;
    console.log("PASS:", label);
  }

  console.log(
    `ALL ${optionsPassed} DISPATCHER OPTIONS TESTS PASSED`
  );
}

// Invalid bus identifier safety.
{
  const identifiers = [
    Symbol("invalid"),
    Object.create(null),
    {},
    [],
    9007199254740992
  ];

  let identifierPassed = 0;

  for (const [index, id] of identifiers.entries()) {
    const system = new PowerSystem();

    system.addBus(new Bus({ id: 1, type: "Slack" }));

    const bus = new Bus({ id: 2, type: "PQ" });

    bus.id = id;
    bus.V = 0;

    system.addBus(bus);

    const result = system.validate();

    assert.equal(result.valid, false);
    assert.ok(Array.isArray(result.errors));
    assert.ok(result.errors.includes("Invalid bus identifier."));

    identifierPassed++;

    console.log(`PASS: Invalid identifier scenario ${index + 1}`);
  }

  console.log(
    `ALL ${identifierPassed} BUS IDENTIFIER SAFETY TESTS PASSED`
  );
}

// Component bus reference safety.
{
  const identifiers = [
    Symbol("invalid"),
    Object.create(null)
  ];

  const components = [
    ["Line from", "Line", (s, id) => s.addLine(
      new Line({ from: id, to: 2, R: 0.01, X: 0.1 })
    )],
    ["Line to", "Line", (s, id) => s.addLine(
      new Line({ from: 1, to: id, R: 0.01, X: 0.1 })
    )],
    ["Transformer from", "Transformer", (s, id) => s.addTransformer(
      new Transformer({ from: id, to: 2, R: 0.01, X: 0.1 })
    )],
    ["Transformer to", "Transformer", (s, id) => s.addTransformer(
      new Transformer({ from: 1, to: id, R: 0.01, X: 0.1 })
    )],
    ["Generator", "Generator", (s, id) => s.addGenerator(
      new Generator({ busId: id })
    )],
    ["Shunt", "Shunt", (s, id) => s.addShunt(
      new Shunt({ busId: id })
    )]
  ];

  let referencePassed = 0;

  for (const [label, component, configure] of components) {
    for (const id of identifiers) {
      const system = createSystem();

      configure(system, id);

      const result = system.validate();

      assert.equal(result.valid, false);
      assert.ok(Array.isArray(result.errors));
      assert.ok(result.errors.includes(
        `${component} has invalid bus reference.`
      ));

      referencePassed++;
      console.log("PASS:", label);
    }
  }

  console.log(
    `ALL ${referencePassed} COMPONENT REFERENCE SAFETY TESTS PASSED`
  );
}
