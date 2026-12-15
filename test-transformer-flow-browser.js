const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const context = vm.createContext({ console });
context.window = context;

let checks = 0;

function equal(actual, expected, label) {
  assert.equal(actual, expected, label);
  checks++;
}

function near(actual, expected, label) {
  assert.ok(
    Math.abs(actual - expected) < 1e-6,
    `${label}: expected ${expected}, received ${actual}`
  );
  checks++;
}

// 1. Browser module loading
for (const file of [
  'complex.js',
  'transformer-flow.js',
  'models.js',
  'ybus.js',
  'ybus-v2.js',
  'newton.js',
  'gaussseidel.js',
  'results.js',
  'newton-v2.js',
  'gaussseidel-v2.js',
  'solver.js'
]) {
  vm.runInContext(
    fs.readFileSync(`js/${file}`, 'utf8'),
    context,
    { filename: file }
  );
}

for (const name of [
  'calculateTransformerFlows',
  'solveNewtonV2',
  'solveGaussSeidelV2',
  'solvePowerFlow'
]) {
  equal(typeof context[name], 'function', name);
}

console.log('PASS: Browser module loading');

// 2. Browser numerical execution
const results = vm.runInContext(`
  (() => {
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

    return [
      solvePowerFlow(system, { method: 'Newton-Raphson' }),
      solvePowerFlow(system, { method: 'Gauss-Seidel' })
    ];
  })()
`, context);

for (const result of results) {
  equal(result.converged, true, 'Convergence');
  equal(result.transformerFlows.length, 1, 'Transformer count');

  const f = result.transformerFlows[0];

  near(f.P_to_MW, -50, 'Receiving MW');
  near(f.Q_to_MVAr, -20, 'Receiving MVAr');
  near(f.P_loss_MW, 0.330986406, 'Active loss');
  near(f.Q_loss_MVAr, 1.654932031, 'Reactive loss');
  near(f.loading_percent, 54.791826707, 'Loading');
  near(f.current_from_kA, 0.137539460, 'Primary current');
  near(f.current_to_kA, 1.006538779, 'Secondary current');

  equal(f.overloaded, false, 'Overload status');

  console.log(`PASS: Browser ${result.method}`);
}

console.log(`TOTAL: ${checks}/${checks} browser assertions passed`);
