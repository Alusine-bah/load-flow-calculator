
// models.js
// Core power system data models for Load Flow Calculator V2
//
// Supports:
// - Buses
// - Transmission lines
// - Transformers
// - Generators
// - Independent bus shunts
//
// Transformer convention:
// R, X, G, B are per-unit values on system base.
// tapRatio is a positive off-nominal per-unit tap magnitude.
// phaseShift is in degrees.
// Transformer impedance is referred to the selected system base.


// ======================================
// BUS MODEL
// ======================================

class Bus {
  constructor({
    id,
    name = "",
    type = "PQ",
    V = 1.0,
    delta = 0.0,
    Pgen = 0,
    Qgen = 0,
    Pload = 0,
    Qload = 0,
    baseKV = 1.0
  }) {
    this.id = id;
    this.name = name || `Bus ${id}`;
    this.type = type;

    this.V = V;
    this.delta = delta;

    this.Pgen = Pgen;
    this.Qgen = Qgen;

    this.Pload = Pload;
    this.Qload = Qload;

    this.baseKV = baseKV;
  }

  get P_injected() {
    return this.Pgen - this.Pload;
  }

  get Q_injected() {
    return this.Qgen - this.Qload;
  }
}


// ======================================
// TRANSMISSION LINE MODEL
// ======================================

class Line {
  constructor({
    from,
    to,
    R = 0,
    X = 0,
    B = 0,
    G = 0,
    ratingMVA = null
  }) {
    this.from = from;
    this.to = to;

    this.R = R;
    this.X = X;

    this.B = B;
    this.G = G;

    this.ratingMVA = ratingMVA;
  }
}


// ======================================
// TRANSFORMER MODEL
// ======================================

class Transformer {
  constructor({
    from,
    to,
    R = 0,
    X,
    tapRatio = 1.0,
    phaseShift = 0,
    ratingMVA = null,
    G = 0,
    B = 0
  }) {
    this.from = from;
    this.to = to;

    this.R = R;
    this.X = X;

    this.tapRatio = tapRatio;
    this.phaseShift = phaseShift;

    this.ratingMVA = ratingMVA;

    this.G = G;
    this.B = B;
  }
}


// ======================================
// GENERATOR MODEL
// ======================================

class Generator {
  constructor({
    busId,
    P = 0,
    Vset = 1.0,
    Qmin = -1,
    Qmax = 1
  }) {
    this.busId = busId;

    this.P = P;
    this.Vset = Vset;

    this.Qmin = Qmin;
    this.Qmax = Qmax;
  }
}


// ======================================
// SHUNT MODEL
// ======================================

class Shunt {
  constructor({
    busId,
    G = 0,
    B = 0
  }) {
    this.busId = busId;

    this.G = G;
    this.B = B;
  }
}


// ======================================
// POWER SYSTEM MODEL
// ======================================

class PowerSystem {
  constructor({
    name = "Unnamed System",
    baseMVA = 100,
    baseKV = 1
  } = {}) {

    this.name = name;

    this.baseMVA = baseMVA;
    this.baseKV = baseKV;

    this.buses = [];
    this.lines = [];
    this.transformers = [];
    this.generators = [];
    this.shunts = [];
  }


  // ----------------------------------
  // Add bus
  // ----------------------------------

  addBus(bus) {
    if (this.buses.some(b => b.id === bus.id)) {
      throw new Error(`Duplicate bus id ${bus.id}`);
    }

    this.buses.push(bus);
  }


  // ----------------------------------
  // Add transmission line
  // ----------------------------------

  addLine(line) {
    this.lines.push(line);
  }


  // ----------------------------------
  // Add transformer
  // ----------------------------------

  addTransformer(transformer) {
    this.transformers.push(transformer);
  }


  // ----------------------------------
  // Add generator
  // ----------------------------------

  addGenerator(generator) {
    this.generators.push(generator);
  }


  // ----------------------------------
  // Add independent shunt
  // ----------------------------------

  addShunt(shunt) {
    this.shunts.push(shunt);
  }


  // ----------------------------------
  // Number of buses
  // ----------------------------------

  get numberOfBuses() {
    return this.buses.length;
  }


  // ==================================
  // VALIDATION
  // ==================================

  validate() {

    const errors = [];

    // Validate model collection structures.
    for (const field of [
      "buses",
      "lines",
      "transformers",
      "generators",
      "shunts"
    ]) {
      const collection = this[field];

      if (!Array.isArray(collection)) {
        errors.push(`Invalid ${field} collection: expected an array.`);
        continue;
      }

      for (let i = 0; i < collection.length; i++) {
        const item = collection[i];

        if (
          item === null ||
          typeof item !== "object" ||
          Array.isArray(item)
        ) {
          errors.push(`Invalid ${field} entry at index ${i}.`);
        }
      }
    }

    if (errors.length > 0) {
      return { valid: false, errors };
    }

    // --------------------------------
    const isValidBusId = id =>
      Number.isSafeInteger(id) ||
      (typeof id === "string" && id.trim().length > 0);

    // Bus checks
    // --------------------------------

    if (this.buses.length === 0) {
      errors.push("System has no buses.");
    }

    const ids = new Set();

    for (const bus of this.buses) {

      const validId =
        Number.isSafeInteger(bus.id) ||
        (
          typeof bus.id === "string" &&
          bus.id.trim().length > 0
        );

      if (!validId) {
        errors.push("Invalid bus identifier.");
        continue;
      }

      if (ids.has(bus.id)) {
        errors.push(`Duplicate bus id ${bus.id}`);
      }

      ids.add(bus.id);

      if (!Number.isFinite(bus.V) || bus.V <= 0) {
        errors.push(`Invalid voltage magnitude at bus ${bus.id}.`);
      }

      if (!Number.isFinite(bus.delta)) {
        errors.push(`Invalid voltage angle at bus ${bus.id}.`);
      }

      for (const field of ["Pgen", "Qgen", "Pload", "Qload"]) {
        if (!Number.isFinite(bus[field])) {
          errors.push(`Invalid ${field} at bus ${bus.id}.`);
        }
      }

      const allowedTypes = ["Slack", "PV", "PQ"];

      if (!allowedTypes.includes(bus.type)) {
        errors.push(
          `Invalid bus type ${bus.type} at bus ${bus.id}`
        );
      }

      if (
        !Number.isFinite(bus.baseKV) ||
        bus.baseKV <= 0
      ) {
        errors.push(
          `Invalid voltage base at bus ${bus.id}.`
        );
      }
    }


    // --------------------------------
    // Slack bus check
    // --------------------------------

    const slackCount =
      this.buses.filter(b => b.type === "Slack").length;

    if (slackCount === 0) {
      errors.push("No Slack bus defined.");
    }

    if (slackCount > 1) {
      errors.push("Multiple Slack buses defined.");
    }


    // --------------------------------
    // Line checks
    // --------------------------------

    for (const line of this.lines) {

      if (!isValidBusId(line.from) || !isValidBusId(line.to)) {
        errors.push("Line has invalid bus reference.");
        continue;
      }


      const fromExists =
        ids.has(line.from);

      const toExists =
        ids.has(line.to);

      if (!fromExists || !toExists) {
        errors.push(
          `Line ${line.from}-${line.to} references unknown bus.`
        );
      }

      if (
        !Number.isFinite(line.R) ||
        !Number.isFinite(line.X) ||
        !Number.isFinite(line.B) ||
        !Number.isFinite(line.G)
      ) {
        errors.push(
          `Line ${line.from}-${line.to} has non-finite parameters.`
        );
      }

      if (line.from === line.to) {
        errors.push(
          `Line ${line.from}-${line.to} connects a bus to itself.`
        );
      }

      if (
        line.ratingMVA !== null &&
        line.ratingMVA !== undefined &&
        (
          !Number.isFinite(line.ratingMVA) ||
          line.ratingMVA <= 0
        )
      ) {
        errors.push(
          `Line ${line.from}-${line.to} has invalid MVA rating.`
        );
      }

      if (line.R === 0 && line.X === 0) {
        errors.push(
          `Line ${line.from}-${line.to} has zero impedance.`
        );
      }
    }


    // --------------------------------
    // Transformer checks
    // --------------------------------

    for (const transformer of this.transformers) {

      if (!isValidBusId(transformer.from) || !isValidBusId(transformer.to)) {
        errors.push("Transformer has invalid bus reference.");
        continue;
      }


      const fromExists =
        ids.has(transformer.from);

      const toExists =
        ids.has(transformer.to);

      if (!fromExists || !toExists) {
        errors.push(
          `Transformer ${transformer.from}-${transformer.to} references unknown bus.`
        );
      }

      if (transformer.from === transformer.to) {
        errors.push(
          `Transformer ${transformer.from}-${transformer.to} connects a bus to itself.`
        );
      }

      if (
        !Number.isFinite(transformer.R) ||
        !Number.isFinite(transformer.X) ||
        !Number.isFinite(transformer.tapRatio) ||
        !Number.isFinite(transformer.phaseShift) ||
        !Number.isFinite(transformer.G) ||
        !Number.isFinite(transformer.B)
      ) {
        errors.push(
          `Transformer ${transformer.from}-${transformer.to} has non-finite parameters.`
        );
      }

      if (
        transformer.R === 0 &&
        transformer.X === 0
      ) {
        errors.push(
          `Transformer ${transformer.from}-${transformer.to} has zero impedance.`
        );
      }

      if (transformer.tapRatio <= 0) {
        errors.push(
          `Transformer ${transformer.from}-${transformer.to} has invalid tap ratio.`
        );
      }

      if (
        transformer.ratingMVA !== null &&
        (
          !Number.isFinite(transformer.ratingMVA) ||
          transformer.ratingMVA <= 0
        )
      ) {
        errors.push(
          `Transformer ${transformer.from}-${transformer.to} has invalid MVA rating.`
        );
      }
    }


    // --------------------------------
    // Generator checks
    // --------------------------------

    for (const generator of this.generators) {

      if (!isValidBusId(generator.busId)) {
        errors.push("Generator has invalid bus reference.");
        continue;
      }


      if (!ids.has(generator.busId)) {
        errors.push(
          `Generator references unknown bus ${generator.busId}.`
        );
      }

      if (!Number.isFinite(generator.P)) {
        errors.push(
          `Invalid generator active power at bus ${generator.busId}.`
        );
      }

      if (
        !Number.isFinite(generator.Vset) ||
        generator.Vset <= 0
      ) {
        errors.push(
          `Invalid generator voltage setpoint at bus ${generator.busId}.`
        );
      }

      if (
        !Number.isFinite(generator.Qmin) ||
        !Number.isFinite(generator.Qmax) ||
        generator.Qmin > generator.Qmax
      ) {
        errors.push(
          `Invalid reactive-power limits at bus ${generator.busId}.`
        );
      }
    }


    // --------------------------------
    // Independent shunt checks
    // --------------------------------

    for (const shunt of this.shunts) {

      if (!isValidBusId(shunt.busId)) {
        errors.push("Shunt has invalid bus reference.");
        continue;
      }


      if (!ids.has(shunt.busId)) {
        errors.push(
          `Shunt references unknown bus ${shunt.busId}.`
        );
      }

      if (!Number.isFinite(shunt.G)) {
        errors.push(
          `Invalid shunt conductance at bus ${shunt.busId}.`
        );
      }

      if (!Number.isFinite(shunt.B)) {
        errors.push(
          `Invalid shunt susceptance at bus ${shunt.busId}.`
        );
      }
    }


    // --------------------------------
    // Base checks
    // --------------------------------

    if (
      !Number.isFinite(this.baseMVA) ||
      this.baseMVA <= 0
    ) {
      errors.push("Base MVA must be positive.");
    }

    if (
      !Number.isFinite(this.baseKV) ||
      this.baseKV <= 0
    ) {
      errors.push("Base kV must be positive.");
    }


    return {
      valid: errors.length === 0,
      errors
    };
  }
}


// ======================================
// EXPORTS
// Browser + Node.js
// ======================================

if (typeof window !== "undefined") {

  window.Bus = Bus;
  window.Line = Line;
  window.Transformer = Transformer;
  window.Generator = Generator;
  window.Shunt = Shunt;
  window.PowerSystem = PowerSystem;

}

if (
  typeof module !== "undefined" &&
  module.exports
) {

  module.exports = {
    Bus,
    Line,
    Transformer,
    Generator,
    Shunt,
    PowerSystem
  };

}
