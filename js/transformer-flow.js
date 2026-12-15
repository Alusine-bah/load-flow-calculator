// transformer-flow.js
// Transformer terminal power flow and loading analysis.
//
// All electrical parameters use the common system base.
// Positive terminal power represents power entering the transformer.
// Transformer shunt admittance is connected on the to-bus side.

(function () {

  const C = typeof module !== "undefined" && module.exports
    ? require("./complex.js").C
    : window.C;


  function calculateTransformerFlows(system, result) {

    // ======================================
    // 1. VALIDATE INPUTS
    // ======================================

    if (!system || typeof system.validate !== "function") {
      throw new Error("Invalid PowerSystem V2 model.");
    }

    const validation = system.validate();

    if (!validation.valid) {
      throw new Error(validation.errors.join("; "));
    }

    if (
      !result ||
      result.converged !== true ||
      !Array.isArray(result.buses)
    ) {
      throw new Error(
        "Transformer flow analysis requires a converged solution."
      );
    }

    const baseMVA = system.baseMVA;

    if (result.baseMVA !== baseMVA) {
      throw new Error("System and result MVA bases do not match.");
    }


    // ======================================
    // 2. BUILD BUS LOOKUP TABLES
    // ======================================

    const modelBuses = new Map(
      system.buses.map(bus => [bus.id, bus])
    );

    const voltages = new Map();

    for (const bus of result.buses) {

      if (
        !bus ||
        !modelBuses.has(bus.id) ||
        voltages.has(bus.id) ||
        !Number.isFinite(bus.V) ||
        bus.V <= 0 ||
        !Number.isFinite(bus.delta_deg)
      ) {
        throw new Error("Invalid solved bus voltage data.");
      }

      const voltage = C.fromPolar(
        bus.V,
        bus.delta_deg * Math.PI / 180
      );

      if (
        !Number.isFinite(voltage.re) ||
        !Number.isFinite(voltage.im)
      ) {
        throw new Error("Bus voltage exceeds numerical range.");
      }

      voltages.set(bus.id, voltage);
    }

    if (voltages.size !== modelBuses.size) {
      throw new Error("Incomplete solved bus voltage data.");
    }


    // ======================================
    // 3. TRANSFORMER FLOW CALCULATIONS
    // ======================================

    const flows = [];

    for (const transformer of system.transformers) {

      const from = transformer.from;
      const to = transformer.to;

      const Vf = voltages.get(from);
      const Vt = voltages.get(to);

      const tapRatio = transformer.tapRatio ?? 1;
      const phaseShift = transformer.phaseShift ?? 0;

      const G = transformer.G ?? 0;
      const B = transformer.B ?? 0;

      const ratingMVA = transformer.ratingMVA ?? null;


      // Series admittance and complex tap.

      const Z = C.make(transformer.R, transformer.X);
      const y = C.div(C.make(1, 0), Z);

      const a = C.fromPolar(
        tapRatio,
        phaseShift * Math.PI / 180
      );

      const tapSquared = tapRatio * tapRatio;

      if (
        !Number.isFinite(tapSquared) ||
        tapSquared === 0 ||
        !Number.isFinite(1 / tapSquared)
      ) {
        throw new Error("Transformer tap exceeds numerical range.");
      }


      // Transformer admittance coefficients.
      // Consistent with ybus-v2.js.

      const Yff = C.scale(y, 1 / tapSquared);
      const Yft = C.neg(C.div(y, C.conj(a)));
      const Ytf = C.neg(C.div(y, a));
      const Ytt = C.add(y, C.make(G, B));


      // Terminal currents in per unit.

      const I_from = C.add(
        C.mul(Yff, Vf),
        C.mul(Yft, Vt)
      );

      const I_to = C.add(
        C.mul(Ytf, Vf),
        C.mul(Ytt, Vt)
      );


      // Terminal complex powers in per unit.

      const S_from = C.mul(Vf, C.conj(I_from));
      const S_to = C.mul(Vt, C.conj(I_to));

      const loss = C.add(S_from, S_to);


      // ======================================
      // 4. ENGINEERING UNIT CONVERSIONS
      // ======================================

      const P_from_MW = S_from.re * baseMVA;
      const Q_from_MVAr = S_from.im * baseMVA;

      const P_to_MW = S_to.re * baseMVA;
      const Q_to_MVAr = S_to.im * baseMVA;

      const P_loss_MW = loss.re * baseMVA;
      const Q_loss_MVAr = loss.im * baseMVA;

      const S_from_MVA = C.abs(S_from) * baseMVA;
      const S_to_MVA = C.abs(S_to) * baseMVA;

      const current_from_pu = C.abs(I_from);
      const current_to_pu = C.abs(I_to);

      const current_from_kA =
        current_from_pu *
        (baseMVA / modelBuses.get(from).baseKV / Math.sqrt(3));

      const current_to_kA =
        current_to_pu *
        (baseMVA / modelBuses.get(to).baseKV / Math.sqrt(3));


      // ======================================
      // 5. LOADING AND OVERLOAD ANALYSIS
      // ======================================

      const max_terminal_MVA = Math.max(
        S_from_MVA,
        S_to_MVA
      );

      const loading_percent = ratingMVA === null
        ? null
        : max_terminal_MVA / ratingMVA * 100;

      const overloaded = ratingMVA === null
        ? null
        : max_terminal_MVA > ratingMVA;


      // ======================================
      // 6. NUMERICAL SAFETY
      // ======================================

      const numericValues = [
        I_from.re, I_from.im,
        I_to.re, I_to.im,
        S_from.re, S_from.im,
        S_to.re, S_to.im,
        loss.re, loss.im,
        P_from_MW, Q_from_MVAr,
        P_to_MW, Q_to_MVAr,
        P_loss_MW, Q_loss_MVAr,
        S_from_MVA, S_to_MVA,
        current_from_pu, current_to_pu,
        current_from_kA, current_to_kA,
        max_terminal_MVA
      ];

      if (loading_percent !== null) {
        numericValues.push(loading_percent);
      }

      if (!numericValues.every(Number.isFinite)) {
        throw new Error(
          `Transformer ${from}-${to} flow exceeds numerical range.`
        );
      }


      // ======================================
      // 7. STORE TRANSFORMER RESULT
      // ======================================

      flows.push({

        from,
        to,

        tapRatio,
        phaseShift,
        ratingMVA,

        I_from,
        I_to,

        P_from: S_from.re,
        Q_from: S_from.im,

        P_to: S_to.re,
        Q_to: S_to.im,

        P_loss: loss.re,
        Q_loss: loss.im,

        P_from_MW,
        Q_from_MVAr,

        P_to_MW,
        Q_to_MVAr,

        P_loss_MW,
        Q_loss_MVAr,

        S_from_MVA,
        S_to_MVA,

        current_from_pu,
        current_to_pu,

        current_from_kA,
        current_to_kA,

        max_terminal_MVA,
        loading_percent,
        overloaded

      });

    }

    return flows;

  }


  // ======================================
  // EXPORTS
  // ======================================

  if (typeof window !== "undefined") {
    window.calculateTransformerFlows =
      calculateTransformerFlows;
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { calculateTransformerFlows };
  }

})();
