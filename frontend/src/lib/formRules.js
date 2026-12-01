// Which fields the pharmacy wants filled (Settings, Forms & bills). The rules
// come with the pharmacy on /auth/me; the server checks the same on save.
export const isRequired = (pharmacy, form, field) => pharmacy?.form_rules?.[form]?.[field] === "required";

const filled = (v) => v !== undefined && v !== null && String(v).trim() !== "";

/**
 * The first required field left empty, as { field, label } or null.
 * checks: [[field, label, value], ...]
 */
export function firstMissing(pharmacy, form, checks) {
  for (const [field, label, value] of checks) {
    if (isRequired(pharmacy, form, field) && !filled(value)) return { field, label };
  }
  return null;
}
