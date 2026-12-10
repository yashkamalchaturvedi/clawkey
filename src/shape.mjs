// Browser-safe: no Node built-ins. The shape of a credential as the UI sees it,
// shared by the live backend and the demo one so their output cannot drift.

import { rotationStatus } from "./rotation.mjs";

/** Short vault id, so traces stay readable. */
export const short = (id) => String(id).slice(0, 8) + "…";

/** history() returns an array, so its trace rides alongside. */
let lastTrace = [];
export const setTrace = (trace) => { lastTrace = trace; };
export const takeTrace = () => {
  const trace = lastTrace;
  lastTrace = [];
  return trace;
};

export const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

export const describe = (entry) => ({
  name: entry.name,
  path: entry.path,
  service: entry.service,
  type: entry.type,
  version: entry.version,
  versions: entry.versions,
  added_at: entry.created_at,
  rotated_at: entry.rotated_at,
  disabled: entry.disabled,
  metadata: entry.metadata ?? {},
  rotation: rotationStatus(entry),
});
