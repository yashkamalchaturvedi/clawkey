// clawkey list — what is in the vault folder. Paths and metadata only; no values.
import { listEntries, resolveVault, rotationLabel, rotationStatus } from "../client.mjs";
import { c, relTime, table, heading, hint, sym } from "../ui.mjs";

export async function list(ctx, args) {
  const vault = await resolveVault(ctx);
  let entries = await listEntries(ctx, vault.id);

  const filter = args._[0];
  if (filter) {
    const needle = filter.toLowerCase();
    entries = entries.filter((e) => e.name.toLowerCase().includes(needle));
  }
  if (args.flags.due) {
    entries = entries.filter((e) => ["overdue", "soon"].includes(rotationStatus(e).state));
  }

  if (args.flags.json) {
    console.log(
      JSON.stringify(
        entries.map((e) => ({
          name: e.name,
          path: e.path,
          service: e.service,
          type: e.type,
          version: e.version,
          versions: e.versions,
          added_at: e.created_at,
          rotated_at: e.rotated_at,
          rotation: rotationStatus(e),
          metadata: e.metadata,
        })),
        null,
        2,
      ),
    );
    return;
  }

  if (entries.length === 0) {
    heading(`${ctx.config.prefix} in vault "${vault.name}"`);
    hint(
      filter || args.flags.due
        ? "nothing matched."
        : `no credentials yet — add one with ${c.cyan("clawkey add openai/prod")}`,
    );
    console.log();
    return;
  }

  const rows = entries.map((e) => ({
    name: (e.disabled ? c.dim(e.name) : c.bold(e.name)) + (e.disabled ? c.dim("  (disabled)") : ""),
    type: c.dim(e.type),
    // "v4 +3" — live version 4, three older versions still retained. The two
    // numbers can disagree: deleting and re-adding a path keeps counting up.
    version: c.dim("v") + e.version + (e.versions > 1 ? c.dim(` +${e.versions - 1}`) : ""),
    rotated: relTime(e.rotated_at),
    rotation: rotationLabel(e),
    note: c.dim(String(e.metadata?.note ?? "")),
  }));

  heading(`${ctx.config.prefix} in vault "${vault.name}"`);
  console.log(
    table(rows, [
      { key: "name", label: "name" },
      { key: "type", label: "type" },
      { key: "version", label: "ver" },
      { key: "rotated", label: "rotated" },
      { key: "rotation", label: "rotation" },
      { key: "note", label: "note" },
    ]),
  );

  const counts = entries.reduce((acc, e) => {
    const { state } = rotationStatus(e);
    acc[state] = (acc[state] ?? 0) + 1;
    return acc;
  }, {});
  const bits = [`${entries.length} credential${entries.length === 1 ? "" : "s"}`];
  if (counts.overdue) bits.push(c.red(`${counts.overdue} overdue`));
  if (counts.soon) bits.push(c.yellow(`${counts.soon} due soon`));
  if (counts.none) bits.push(c.dim(`${counts.none} with no rotation policy`));
  console.log(`\n  ${c.dim(sym.lock)} ${bits.join(c.dim("  ·  "))}\n`);
}
