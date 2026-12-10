// Browser-safe: no Node built-ins, so the demo backend can run in a page.
//
// A rotation "policy" is only metadata on the secret. Everything the CLI and
// the dashboard colour by is derived here, from the age of the live version.

export function rotationStatus(entry) {
  const every = Number(entry.metadata?.rotate_every_days);
  const ageDays = Math.floor((Date.now() - new Date(entry.rotated_at).getTime()) / 86400000);
  if (!Number.isFinite(every) || every <= 0) {
    return { state: "none", ageDays, every: null, dueInDays: null };
  }
  const dueInDays = every - ageDays;
  const state = dueInDays < 0 ? "overdue" : dueInDays <= Math.max(1, Math.ceil(every * 0.15)) ? "soon" : "ok";
  return { state, ageDays, every, dueInDays };
}
