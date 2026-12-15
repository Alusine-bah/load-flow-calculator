const assert = require('node:assert/strict');

global.window = global;

const { PowerSystem, Bus, Transformer } = require('./js/models.js');
const { calculateTransformerFlows } = require('./js/transformer-flow.js');

let checks = 0;

function near(actual, expected, label, tolerance = 1e-9) {
  assert.ok(
    Math.abs(actual - expected) < tolerance,
    `${label}: expected ${expected}, received ${actual}`
  );
  checks++;
}

function equal(actual, expected, label) {
  assert.equal(actual, expected, label);
  checks++;
}

function fixture(parameters = {}, V = 0.9, angle = 0) {
  const system = new PowerSystem({
    baseMVA: 100,
    baseKV: 132
  });

  system.addBus(new Bus({
    id: 1, type: 'Slack', baseKV: 132
  }));

  system.addBus(new Bus({
    id: 2, type: 'PQ', baseKV: 33
  }));

  system.addTransformer(new Transformer({
    from: 1,
    to: 2,
    R: 0.01,
    X: 0.1,
    ratingMVA: 100,
    ...parameters
  }));

  const result = {
    converged: true,
    baseMVA: 100,
    buses: [
      { id: 1, V: 1, delta_deg: 0 },
      { id: 2, V, delta_deg: angle }
    ]
  };

  return { system, result };
}

// 1. Nominal transformer
{
  const { system, result } = fixture();
  const [f] = calculateTransformerFlows(system, result);

  near(f.P_from_MW, 1000 / 101, 'Sending MW');
  near(f.Q_from_MVAr, 10000 / 101, 'Sending MVAr');
  near(f.P_to_MW, -900 / 101, 'Receiving MW');
  near(f.Q_to_MVAr, -9000 / 101, 'Receiving MVAr');
  near(f.P_loss_MW, 100 / 101, 'Active loss');
  near(f.Q_loss_MVAr, 1000 / 101, 'Reactive loss');
  near(f.S_from_MVA, 1000 / Math.sqrt(101), 'Sending MVA');
  near(f.S_to_MVA, 900 / Math.sqrt(101), 'Receiving MVA');
  near(f.current_from_kA, 1000 / (132 * Math.sqrt(303)), 'Primary current');
  near(f.current_to_kA, 1000 / (33 * Math.sqrt(303)), 'Secondary current');
  near(f.loading_percent, 1000 / Math.sqrt(101), 'Loading');
  equal(f.overloaded, false, 'Overload status');

  console.log('PASS: Nominal transformer');
}

// 2. Off-nominal tap and reverse power flow
{
  const { system, result } = fixture({
    R: 0.02,
    X: 0.1,
    tapRatio: 1.25,
    ratingMVA: 80
  });

  const [f] = calculateTransformerFlows(system, result);

  near(f.P_from_MW, -200 / 13, 'Reverse sending MW');
  near(f.Q_from_MVAr, -1000 / 13, 'Reverse sending MVAr');
  near(f.P_to_MW, 225 / 13, 'Reverse receiving MW');
  near(f.Q_to_MVAr, 1125 / 13, 'Reverse receiving MVAr');
  near(f.P_loss_MW, 25 / 13, 'Active loss');
  near(f.Q_loss_MVAr, 125 / 13, 'Reactive loss');
  near(f.loading_percent, 562.5 / Math.sqrt(26), 'Loading');
  equal(f.overloaded, true, 'Overload detection');

  console.log('PASS: Off-nominal tap and reverse power flow');
}

// 3. Positive and negative phase shifts
for (const phaseShift of [30, -30]) {
  const { system, result } = fixture({
    R: 0,
    X: 0.1,
    phaseShift,
    ratingMVA: 600
  }, 1);

  const [f] = calculateTransformerFlows(system, result);

  near(f.P_from_MW, -Math.sign(phaseShift) * 500, 'Sending MW');
  near(f.P_to_MW, Math.sign(phaseShift) * 500, 'Receiving MW');
  near(f.P_loss_MW, 0, 'Active loss');
  near(f.Q_loss_MVAr, 2000 * (1 - Math.sqrt(3) / 2), 'Reactive loss');
  equal(f.overloaded, false, 'Overload status');

  console.log(`PASS: Phase shift ${phaseShift} degrees`);
}

// 4. Transformer shunt admittance
{
  const { system, result } = fixture({
    G: 0.02,
    B: 0.05,
    ratingMVA: 10
  }, 1);

  const [f] = calculateTransformerFlows(system, result);

  near(f.P_from_MW, 0, 'Sending MW');
  near(f.Q_from_MVAr, 0, 'Sending MVAr');
  near(f.P_to_MW, 2, 'Shunt MW');
  near(f.Q_to_MVAr, -5, 'Shunt MVAr');
  near(f.P_loss_MW, 2, 'Active loss');
  near(f.Q_loss_MVAr, -5, 'Reactive absorption');
  near(f.S_to_MVA, Math.sqrt(29), 'Terminal MVA');
  equal(f.overloaded, false, 'Overload status');

  console.log('PASS: Transformer shunt admittance');
}


// 5. Loading boundary conditions
{
  for (const [rating, loading, overloaded] of [
    [null, null, null],
    [100, 100, false],
    [80, 125, true],
    [200, 50, false]
  ]) {
    const { system, result } = fixture({
      R: 0,
      X: 0.125,
      ratingMVA: rating
    }, 0.875);

    const [f] = calculateTransformerFlows(system, result);

    near(f.max_terminal_MVA, 100, 'Maximum terminal MVA');

    if (loading === null) {
      equal(f.loading_percent, null, 'Unrated loading');
    } else {
      near(f.loading_percent, loading, 'Loading percentage');
    }

    equal(f.overloaded, overloaded, 'Overload status');
  }

  console.log('PASS: Loading boundary conditions');
}

// 6. Zero flow and empty transformer collection
{
  const { system, result } = fixture({
    R: 0,
    X: 0.125
  }, 1);

  const [f] = calculateTransformerFlows(system, result);

  near(f.max_terminal_MVA, 0, 'Zero terminal MVA');
  near(f.loading_percent, 0, 'Zero loading');
  near(f.P_loss_MW, 0, 'Zero active loss');
  near(f.Q_loss_MVAr, 0, 'Zero reactive loss');
  equal(f.overloaded, false, 'Zero-flow overload status');

  system.transformers = [];

  equal(
    calculateTransformerFlows(system, result).length,
    0,
    'Empty transformer collection'
  );

  console.log('PASS: Zero flow and empty transformer collection');
}


// 7. Invalid input validation
{
  function rejects(fn, pattern) {
    assert.throws(fn, pattern);
    checks++;
  }

  const { system, result } = fixture();

  rejects(
    () => calculateTransformerFlows(null, result),
    /Invalid PowerSystem/
  );

  for (const invalid of [
    null,
    { ...result, converged: false },
    { ...result, buses: null }
  ]) {
    rejects(
      () => calculateTransformerFlows(system, invalid),
      /converged solution/
    );
  }

  rejects(
    () => calculateTransformerFlows(system, {
      ...result, baseMVA: 200
    }),
    /MVA bases do not match/
  );

  rejects(
    () => calculateTransformerFlows(system, {
      ...result, buses: [result.buses[0]]
    }),
    /Incomplete solved bus/
  );

  for (const invalidBus of [
    null,
    { ...result.buses[1], id: 99 },
    { ...result.buses[1], id: 1 },
    { ...result.buses[1], V: 0 },
    { ...result.buses[1], V: -1 },
    { ...result.buses[1], V: NaN },
    { ...result.buses[1], V: Infinity },
    { ...result.buses[1], delta_deg: NaN },
    { ...result.buses[1], delta_deg: Infinity }
  ]) {
    rejects(
      () => calculateTransformerFlows(system, {
        ...result,
        buses: [result.buses[0], invalidBus]
      }),
      /Invalid solved bus/
    );
  }

  console.log('PASS: Invalid input validation');

  // 8. Numerical range protection
  for (const tapRatio of [1e200, 1e-200]) {
    const { system, result } = fixture({ tapRatio });

    rejects(
      () => calculateTransformerFlows(system, result),
      /exceeds numerical range/
    );
  }

  {
    const { system, result } = fixture({}, 1e200);

    rejects(
      () => calculateTransformerFlows(system, result),
      /exceeds numerical range/
    );
  }

  console.log('PASS: Numerical range protection');
}


// 9. Combined transformer parameters
{
  const R = 0.02;
  const X = 0.12;
  const tapRatio = 1.05;
  const phaseShift = 15;
  const G = 0.01;
  const B = 0.03;
  const ratingMVA = 150;

  const { system, result } = fixture({
    R, X, tapRatio, phaseShift, G, B, ratingMVA
  }, 0.97, -8);

  result.buses[0].V = 1.04;
  result.buses[0].delta_deg = 10;

  const [f] = calculateTransformerFlows(system, result);

  // Independent equivalent-circuit calculation.
  const rad = Math.PI / 180;

  const er = 1.04 / tapRatio * Math.cos((10 - phaseShift) * rad);
  const ei = 1.04 / tapRatio * Math.sin((10 - phaseShift) * rad);

  const vr = 0.97 * Math.cos(-8 * rad);
  const vi = 0.97 * Math.sin(-8 * rad);

  const dr = er - vr;
  const di = ei - vi;
  const den = R * R + X * X;

  const ir = (dr * R + di * X) / den;
  const ii = (di * R - dr * X) / den;

  const i2 = ir * ir + ii * ii;

  const pf = (er * ir + ei * ii) * 100;
  const qf = (ei * ir - er * ii) * 100;

  const pt = -(vr * ir + vi * ii) * 100 + G * 0.97 ** 2 * 100;
  const qt = -(vi * ir - vr * ii) * 100 - B * 0.97 ** 2 * 100;

  const ploss = (R * i2 + G * 0.97 ** 2) * 100;
  const qloss = (X * i2 - B * 0.97 ** 2) * 100;

  const sf = Math.hypot(pf, qf);
  const st = Math.hypot(pt, qt);
  const maximum = Math.max(sf, st);

  near(f.P_from_MW, pf, 'Sending MW');
  near(f.Q_from_MVAr, qf, 'Sending MVAr');
  near(f.P_to_MW, pt, 'Receiving MW');
  near(f.Q_to_MVAr, qt, 'Receiving MVAr');

  near(f.P_loss_MW, ploss, 'Active loss');
  near(f.Q_loss_MVAr, qloss, 'Reactive absorption');

  near(f.S_from_MVA, sf, 'Sending MVA');
  near(f.S_to_MVA, st, 'Receiving MVA');

  near(f.current_from_pu, Math.sqrt(i2) / tapRatio, 'Primary current');
  near(f.current_to_pu, st / (100 * 0.97), 'Secondary current');

  near(f.max_terminal_MVA, maximum, 'Maximum terminal MVA');
  near(f.loading_percent, maximum / ratingMVA * 100, 'Loading');

  near(f.P_from_MW + f.P_to_MW, ploss, 'Active power balance');
  near(f.Q_from_MVAr + f.Q_to_MVAr, qloss, 'Reactive power balance');

  equal(f.overloaded, false, 'Overload status');

  console.log('PASS: Combined transformer parameters');
}


// 10. Automatic solver integration
{
  global.window = global;

  require('./js/complex.js');
  require('./js/models.js');
  require('./js/ybus.js');
  require('./js/ybus-v2.js');
  require('./js/newton.js');
  require('./js/gaussseidel.js');
  require('./js/results.js');

  const { solveNewtonV2 } = require('./js/newton-v2.js');
  const { solveGaussSeidelV2 } = require('./js/gaussseidel-v2.js');

  const system = new PowerSystem({
    baseMVA: 100,
    baseKV: 230
  });

  system.addBus(new Bus({
    id: 1,
    type: 'Slack',
    baseKV: 230
  }));

  system.addBus(new Bus({
    id: 2,
    type: 'PQ',
    baseKV: 33,
    Pload: 0.5,
    Qload: 0.2
  }));

  system.addTransformer(new Transformer({
    from: 1,
    to: 2,
    R: 0.01,
    X: 0.05,
    tapRatio: 1.05,
    phaseShift: 10,
    ratingMVA: 100
  }));

  const flows = [];

  for (const [name, solve] of [
    ['Newton-Raphson', solveNewtonV2],
    ['Gauss-Seidel', solveGaussSeidelV2]
  ]) {
    const result = solve(system);

    equal(result.converged, true, 'Solver convergence');
    equal(Array.isArray(result.transformerFlows), true, 'Result structure');
    equal(result.transformerFlows.length, 1, 'Transformer count');

    const f = result.transformerFlows[0];

    near(f.P_to_MW, -50, 'Receiving MW', 1e-6);
    near(f.Q_to_MVAr, -20, 'Receiving MVAr', 1e-6);

    near(f.P_loss_MW, 0.330986406, 'Active loss', 1e-6);
    near(f.Q_loss_MVAr, 1.654932031, 'Reactive loss', 1e-6);

    near(f.loading_percent, 54.791826707, 'Loading', 1e-6);

    near(f.current_from_kA, 0.137539460, 'Primary current', 1e-6);
    near(f.current_to_kA, 1.006538779, 'Secondary current', 1e-6);

    equal(f.overloaded, false, 'Overload status');

    flows.push(f);

    console.log(`PASS: ${name} automatic transformer integration`);
  }

  for (const field of [
    'P_from_MW',
    'Q_from_MVAr',
    'P_to_MW',
    'Q_to_MVAr',
    'P_loss_MW',
    'Q_loss_MVAr',
    'S_from_MVA',
    'S_to_MVA',
    'current_from_kA',
    'current_to_kA',
    'loading_percent'
  ]) {
    near(flows[0][field], flows[1][field], field, 1e-6);
  }

  console.log('PASS: Cross-solver transformer consistency');
}

console.log(`TOTAL: ${checks}/${checks} assertions passed`);
