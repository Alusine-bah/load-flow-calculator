// solver.js
// Unified power flow solver interface for V2 engine

var solveNewtonV2, solveGaussSeidelV2;

if (typeof require !== "undefined") {
  try {
    ({ solveNewtonV2 } = require("./newton-v2.js"));
    ({ solveGaussSeidelV2 } = require("./gaussseidel-v2.js"));
  } catch (e) {
    console.error("solver.js: failed to load V2 solvers —", e.message);
  }
}

if (typeof window !== "undefined") {
  solveNewtonV2 = window.solveNewtonV2;
  solveGaussSeidelV2 = window.solveGaussSeidelV2;
}

function solvePowerFlow(
  system,
  options = {}
) {


  // -----------------------------------
  // Validate and dispatch power system
  // -----------------------------------

  let method = "Newton-Raphson";

  try {

    if (
      options === null ||
      typeof options !== "object" ||
      Array.isArray(options)
    ) {
      throw new Error("Invalid solver options: expected an object.");
    }

    method = options.method ?? "Newton-Raphson";

    if (
      method !== "Newton-Raphson" &&
      method !== "Gauss-Seidel"
    ) {
      throw new Error("Invalid or unsupported power flow method.");
    }

    if (
      !system ||
      !Array.isArray(system.buses) ||
      typeof system.validate !== "function"
    ) {
      throw new Error("Invalid PowerSystem V2 model.");
    }

    const validation = system.validate();

    if (!validation.valid) {
      return {
        success: false,
        method,
        errors: validation.errors
      };
    }


    if (method === "Newton-Raphson") {

      return solveNewtonV2(system, options);

    }


    if (method === "Gauss-Seidel") {

      return solveGaussSeidelV2(system, options);

    }


    throw new Error(
      "Unknown power flow method: " + method
    );

  } catch (err) {

    return {
      success: false,
      method,
      errors: [err.message]
    };

  }

}



// ----------------------------
// Exports (Browser + Node.js)
// ----------------------------

if (typeof window !== "undefined") {
  window.solvePowerFlow = solvePowerFlow;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { solvePowerFlow };
}