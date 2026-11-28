// Private context (sly_data) filtering. Deny by default across network boundaries:
// only fields an `allow` rule names may pass, optionally renamed.

/**
 * @param {object} slyData
 * @param {string[]|Object<string,boolean|string>|undefined} rule
 * @returns {{passed:object, withheld:string[]}}
 */
export function filterSly(slyData, rule) {
  const source = slyData && typeof slyData === "object" ? slyData : {};
  const passed = {};
  const allowed = new Map();
  if (Array.isArray(rule)) rule.forEach((k) => allowed.set(k, k));
  else if (rule && typeof rule === "object") {
    for (const [k, v] of Object.entries(rule)) {
      if (v === true) allowed.set(k, k);
      else if (typeof v === "string" && v) allowed.set(k, v);
    }
  }
  const withheld = [];
  for (const [k, v] of Object.entries(source)) {
    if (allowed.has(k) && k !== "__proto__") passed[allowed.get(k)] = v;
    else withheld.push(k);
  }
  return { passed, withheld };
}

/** Keys only, for traces: never expose private values. */
export function redactSly(slyData) {
  return Object.keys(slyData || {}).sort();
}
