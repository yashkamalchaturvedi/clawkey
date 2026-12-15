// clawkey dashboard. Every action here is a 1Claw SDK call on the server side,
// the Activity list names the call so the page never looks like magic.

const $ = (id) => document.getElementById(id);

const params = new URLSearchParams(location.search);
const TOKEN = params.get("t") ?? "";
if (params.has("t")) history.replaceState(null, "", location.pathname);

let STATE = null;

// What this agent's key may do. The server sends null when it could not read
// the grants, and the demo backend sends nothing at all; both mean "assume it
// can", because hiding a control on a guess is worse than letting the vault
// refuse. A read-only pairing is the case this exists for.
const can = (permission) => !STATE?.permissions || STATE.permissions.includes(permission);
let SELECTED = null;
let VERSIONS = null;
let FILTER = "all";
let QUERY = "";
let SORT = "name";
let revealTimer = null;

/* ── icons ───────────────────────────────────────────────────────────── */

const ICON = {
  eye: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8Z"/><circle cx="8" cy="8" r="2"/></svg>',
  copy: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 3.5v-1a1 1 0 0 0-1-1h-7a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h1"/></svg>',
  dots: '<svg viewBox="0 0 16 16" fill="currentColor"><circle cx="8" cy="3.5" r="1.3"/><circle cx="8" cy="8" r="1.3"/><circle cx="8" cy="12.5" r="1.3"/></svg>',
  ban: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="8" cy="8" r="5.6"/><path d="M4 12 12 4"/></svg>',
};

const icon = (name, label) => {
  const b = document.createElement("button");
  b.className = "icon-btn";
  b.type = "button";
  b.innerHTML = ICON[name];
  b.title = label;
  b.setAttribute("aria-label", label);
  return b;
};

/* ── transport ───────────────────────────────────────────────────────── */

// Two transports behind one call: the local clawkey server, or (in the hosted
// static build) the demo backend running in this page, with no server at all.
async function httpCall(path, { method = "GET", body } = {}) {
  const res = await fetch(`api/${path}`, {
    method,
    headers: {
      "x-clawkey-token": TOKEN,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

const call = document.documentElement.dataset.mode === "static"
  ? (await import("./lib/local-api.js")).localCall
  : httpCall;

async function api(path, options = {}, retried = false) {
  const { ok, status, data } = await call(path, options);
  if (Array.isArray(data.trace)) data.trace.forEach((line) => logLine(line, "call"));
  if (!ok) {
    // Only the hosted deployment ever sends this; locally and in the demo
    // nothing sets `login`, so none of the sign-in code below runs.
    if (status === 401 && data.login && !retried) {
      await signIn();
      return api(path, options, true);
    }
    const message = data.error || `request failed (${status})`;
    logLine(message, "err");
    throw new Error(message);
  }
  return data;
}

// Blocks until the password is accepted. Resolves once, then every queued call
// retries against the session cookie the server has just set.
let signInPromise = null;
function signIn() {
  return (signInPromise ??= new Promise((resolve) => {
    const wrap = document.createElement("div");
    wrap.className = "gate";
    wrap.innerHTML = `
      <form class="gate-card">
        <h2>clawkey</h2>
        <p>This dashboard is connected to a real 1Claw vault.</p>
        <label for="gate-pass">Password</label>
        <input id="gate-pass" type="password" autocomplete="current-password" required>
        <p class="gate-err" hidden></p>
        <button type="submit">Sign in</button>
      </form>`;
    document.body.append(wrap);
    const form = wrap.querySelector("form");
    const field = wrap.querySelector("#gate-pass");
    const error = wrap.querySelector(".gate-err");
    field.focus();
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      error.hidden = true;
      const button = form.querySelector("button");
      button.disabled = true;
      try {
        const res = await fetch("api/login", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ password: field.value }),
        });
        if (!res.ok) throw new Error("that password was not accepted");
        wrap.remove();
        signInPromise = null;
        resolve();
      } catch (err) {
        error.textContent = err.message;
        error.hidden = false;
        field.select();
      } finally {
        button.disabled = false;
      }
    });
  }));
}

function logLine(text, kind) {
  const li = document.createElement("li");
  const time = document.createElement("time");
  time.textContent = new Date().toLocaleTimeString([], { hour12: false });
  const span = document.createElement("span");
  span.textContent = text;
  if (kind === "err") span.className = "err";
  else if (/\[simulated\]/.test(text)) span.className = "sim";
  else if (kind === "call") span.className = "ok";
  li.append(time, span);
  const log = $("log");
  log.prepend(li);
  while (log.children.length > 200) log.lastElementChild.remove();
}

let toastTimer = null;
function toast(message, kind = "ok") {
  const el = $("toast");
  el.textContent = message;
  el.className = `toast ${kind === "err" ? "err" : ""}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add("hidden"), 4200);
}

/* ── formatting ──────────────────────────────────────────────────────── */

const plural = (n, word) => `${n} ${Math.abs(n) === 1 ? word : word + "s"}`;

function ago(iso) {
  const sec = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (!Number.isFinite(sec)) return "unknown";
  if (sec < 90) return "just now";
  const mins = Math.round(sec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 36) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

const stamp = (iso) =>
  new Date(iso).toLocaleString([], { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

function rotationPill(rotation) {
  const span = document.createElement("span");
  span.className = `pill ${rotation.state === "none" ? "" : rotation.state}`;
  const dot = document.createElement("span");
  dot.className = "dot";
  span.append(dot, document.createTextNode(rotationLabel(rotation)));
  return span;
}

function rotationLabel(rotation) {
  if (rotation.state === "none") return "No policy";
  if (rotation.state === "overdue") return `${plural(Math.abs(rotation.dueInDays), "day")} overdue`;
  if (rotation.state === "soon") return `Due in ${plural(rotation.dueInDays, "day")}`;
  return `${plural(rotation.dueInDays, "day")} left`;
}

/* ── sidebar ─────────────────────────────────────────────────────────── */

const BUCKETS = [
  { id: "all", label: "All credentials", dot: "" },
  { id: "overdue", label: "Overdue", dot: "overdue" },
  { id: "soon", label: "Due soon", dot: "soon" },
  { id: "ok", label: "On schedule", dot: "ok" },
  { id: "none", label: "No policy", dot: "" },
];

const bucketOf = (entry) => entry.rotation.state;

function renderSidebar() {
  const mode = $("mode");
  const readOnly = STATE.mode !== "demo" && !can("write");
  mode.textContent = STATE.mode === "demo" ? "Demo" : readOnly ? "Read only" : "Live";
  mode.className = `badge ${STATE.mode === "demo" ? "demo" : readOnly ? "ro" : "live"}`;
  $("add-btn").hidden = !can("write");

  const card = $("vault-card");
  card.replaceChildren();
  const name = document.createElement("b");
  name.textContent = STATE.vault.name;
  const folder = document.createElement("code");
  folder.textContent = STATE.prefix;
  card.append(name, folder);

  const nav = $("filters");
  nav.querySelectorAll(".filter").forEach((el) => el.remove());
  for (const bucket of BUCKETS) {
    const n = bucket.id === "all" ? STATE.entries.length : STATE.entries.filter((e) => bucketOf(e) === bucket.id).length;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "filter";
    button.dataset.filter = bucket.id;
    button.setAttribute("aria-current", String(FILTER === bucket.id));
    const dot = document.createElement("span");
    dot.className = `dot ${bucket.dot}`;
    const label = document.createElement("span");
    label.textContent = bucket.label;
    const count = document.createElement("span");
    count.className = "n";
    count.textContent = String(n);
    button.append(dot, label, count);
    button.addEventListener("click", () => {
      FILTER = bucket.id;
      render();
    });
    nav.append(button);
  }

  const agent = $("health-btn");
  agent.replaceChildren();
  const who = document.createElement("b");
  who.textContent = STATE.mode === "demo" ? "Demo agent" : "This agent";
  const id = document.createElement("span");
  id.textContent = STATE.agent.id;
  const host = document.createElement("span");
  host.textContent = STATE.base_url.replace(/^https?:\/\//, "");
  agent.append(who, id, host);
}

/* ── table ───────────────────────────────────────────────────────────── */

function visibleEntries() {
  const q = QUERY.trim().toLowerCase();
  let list = STATE.entries.filter((entry) => {
    if (FILTER !== "all" && bucketOf(entry) !== FILTER) return false;
    if (!q) return true;
    return (entry.name + " " + (entry.service ?? "") + " " + (entry.metadata.note ?? "")).toLowerCase().includes(q);
  });
  if (SORT === "rotation") {
    const rank = { overdue: 0, soon: 1, ok: 2, none: 3 };
    list = list.slice().sort((a, b) =>
      rank[a.rotation.state] - rank[b.rotation.state] ||
      (a.rotation.dueInDays ?? 1e9) - (b.rotation.dueInDays ?? 1e9) ||
      a.name.localeCompare(b.name));
  } else if (SORT === "rotated") {
    list = list.slice().sort((a, b) => new Date(b.rotated_at) - new Date(a.rotated_at));
  }
  return list;
}

function renderTable() {
  const body = $("rows");
  body.replaceChildren();
  const list = visibleEntries();

  for (const entry of list) {
    const tr = document.createElement("tr");
    tr.tabIndex = 0;
    tr.dataset.name = entry.name;
    tr.setAttribute("aria-selected", String(SELECTED === entry.name));

    // name + vault path
    const name = document.createElement("td");
    name.className = "cell-name";
    const title = document.createElement("b");
    const [service, ...rest] = entry.name.split("/");
    if (rest.length) {
      const prefix = document.createElement("i");
      prefix.textContent = service + "/";
      title.append(prefix, document.createTextNode(rest.join("/")));
    } else {
      title.textContent = entry.name;
    }
    const path = document.createElement("small");
    path.textContent = entry.path;
    name.append(title, path);

    // masked secret with reveal + copy, as every key console does
    const secret = document.createElement("td");
    secret.className = "cell-secret";
    const box = document.createElement("div");
    box.className = "secret";
    const masked = document.createElement("code");
    masked.textContent = "•".repeat(10);
    const eye = icon("eye", `Reveal ${entry.name}`);
    const copy = icon("copy", `Copy ${entry.name}`);
    eye.addEventListener("click", (e) => { e.stopPropagation(); select(entry.name, { reveal: true }); });
    copy.addEventListener("click", (e) => { e.stopPropagation(); copyValue(entry); });
    box.append(masked, eye, copy);
    secret.append(box);

    const ver = document.createElement("td");
    ver.className = "ver cell-ver";
    ver.append(document.createTextNode(`v${entry.version}`));
    if (entry.versions > 1) {
      const old = document.createElement("span");
      old.className = "old";
      old.textContent = `  +${entry.versions - 1}`;
      ver.append(old);
    }

    const rot = document.createElement("td");
    rot.className = "cell-rot";
    rot.append(rotationPill(entry.rotation));

    const when = document.createElement("td");
    when.className = "cell-when when";
    when.textContent = ago(entry.rotated_at);

    const menuCell = document.createElement("td");
    menuCell.className = "cell-menu";
    const dots = icon("dots", `Actions for ${entry.name}`);
    dots.addEventListener("click", (e) => { e.stopPropagation(); openMenu(e.currentTarget, entry); });
    menuCell.append(dots);

    tr.append(name, secret, ver, rot, when, menuCell);
    tr.addEventListener("click", () => select(entry.name));
    tr.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(entry.name); }
    });
    body.append(tr);
  }

  const empty = $("empty");
  empty.classList.toggle("hidden", list.length > 0);
  if (!list.length) {
    empty.textContent = STATE.entries.length
      ? "Nothing matches that filter."
      : `No credentials in ${STATE.prefix} yet. Add one with “New credential”, or run clawkey add on the command line.`;
  }
}

/* ── detail pane ─────────────────────────────────────────────────────── */

function field(parent, label, value, mono) {
  if (value === undefined || value === null || value === "") return;
  const row = document.createElement("div");
  row.className = "field-row";
  const dt = document.createElement("dt");
  dt.textContent = label;
  const dd = document.createElement("dd");
  if (mono) dd.className = "mono";
  dd.textContent = value;
  row.append(dt, dd);
  parent.append(row);
}

function section(parent, heading) {
  const el = document.createElement("section");
  el.className = "detail-section";
  const h = document.createElement("h3");
  h.textContent = heading;
  el.append(h);
  parent.append(el);
  return el;
}

function renderDetail() {
  const pane = $("detail");
  pane.replaceChildren();
  const entry = STATE?.entries.find((e) => e.name === SELECTED);
  document.querySelector(".app").classList.toggle("has-selection", Boolean(entry));

  if (!entry) { pane.append(explainer()); return; }

  const head = document.createElement("div");
  head.className = "detail-head";
  const title = document.createElement("div");
  title.className = "detail-title";
  const h2 = document.createElement("h2");
  const [service, ...rest] = entry.name.split("/");
  if (rest.length) {
    const i = document.createElement("i");
    i.textContent = service + "/";
    h2.append(i, document.createTextNode(rest.join("/")));
  } else h2.textContent = entry.name;
  const close = document.createElement("button");
  close.className = "close";
  close.type = "button";
  close.textContent = "×";
  close.title = "Close";
  close.addEventListener("click", () => select(null));
  title.append(h2, close);
  head.append(title, rotationPill(entry.rotation));

  if (entry.rotation.state !== "none") {
    const meter = document.createElement("div");
    meter.className = `meter ${entry.rotation.state}`;
    const bar = document.createElement("i");
    const pct = Math.max(0, Math.min(100, ((entry.rotation.every - entry.rotation.dueInDays) / entry.rotation.every) * 100));
    bar.style.setProperty("--pct", `${pct.toFixed(1)}%`);
    meter.append(bar);
    const note = document.createElement("p");
    note.className = "meter-note";
    note.textContent = `${plural(entry.rotation.ageDays, "day")} old · rotates every ${plural(entry.rotation.every, "day")}`;
    head.append(meter, note);
  }
  pane.append(head);

  const actions = document.createElement("div");
  actions.className = "detail-actions";
  const rotate = document.createElement("button");
  rotate.className = "btn primary small";
  rotate.textContent = "Rotate";
  rotate.hidden = !can("write");
  rotate.addEventListener("click", () => openRotate(entry));
  const reveal = document.createElement("button");
  reveal.className = "btn small";
  reveal.textContent = "Reveal";
  reveal.addEventListener("click", () => doReveal(entry));
  const copy = document.createElement("button");
  copy.className = "btn small";
  copy.textContent = "Copy";
  copy.addEventListener("click", () => copyValue(entry));
  actions.append(rotate, reveal, copy);
  pane.append(actions);

  const revealSlot = document.createElement("div");
  revealSlot.id = "reveal-slot";
  revealSlot.className = "reveal-slot";
  pane.append(revealSlot);

  const fields = document.createElement("dl");
  fields.className = "fields";
  field(fields, "Vault path", entry.path, true);
  field(fields, "Type", entry.type, true);
  field(fields, "Live version", `v${entry.version}${entry.versions > 1 ? ` · ${entry.versions - 1} older kept` : ""}`);
  field(fields, "Last rotated", `${stamp(entry.rotated_at)} (${ago(entry.rotated_at)})`);
  field(fields, "Added", stamp(entry.added_at));
  field(fields, "Rotation policy", entry.rotation.every ? `every ${plural(entry.rotation.every, "day")}` : "none set");
  field(fields, "Owner", entry.metadata.owner);
  field(fields, "Note", entry.metadata.note);
  field(fields, "Console", entry.metadata.url);
  pane.append(fields);

  const cli = section(pane, "Use it without copying");
  const code = document.createElement("p");
  code.className = "reveal-box";
  code.textContent = `clawkey exec -s ${entry.name} -- your-command`;
  const hint = document.createElement("p");
  hint.className = "meter-note";
  hint.textContent = "Injects the value as an environment variable for one command. It never touches a file.";
  cli.append(code, hint);

  const history = section(pane, "Version history");
  const list = document.createElement("ol");
  list.className = "versions";
  list.id = "versions";
  history.append(list);
  renderVersions(entry);

  if (can("delete")) {
    const danger = section(pane, "Danger zone");
    const del = document.createElement("button");
    del.className = "btn danger small";
    del.textContent = "Delete credential";
    del.addEventListener("click", () => openDelete(entry));
    danger.append(del);
  }
}

function renderVersions(entry) {
  const list = $("versions");
  if (!list) return;
  list.replaceChildren();
  if (!VERSIONS) {
    const li = document.createElement("li");
    li.className = "dim";
    li.textContent = "loading…";
    list.append(li);
    return;
  }
  for (const version of VERSIONS) {
    const li = document.createElement("li");
    const v = document.createElement("span");
    v.className = "v";
    v.textContent = `v${version.version}`;
    const tag = document.createElement("span");
    const isLive = version.version === entry.version;
    tag.className = `tag ${isLive ? "" : "off"}`;
    tag.textContent = isLive ? "Live" : version.disabled ? "Disabled" : "Retained";
    const time = document.createElement("time");
    time.textContent = ago(version.created_at);
    time.title = stamp(version.created_at);
    li.append(v, tag, time);
    if (!isLive && !version.disabled && can("write")) {
      const off = icon("ban", `Disable v${version.version}`);
      off.addEventListener("click", async () => {
        try {
          await api("disable", { method: "POST", body: { name: entry.name, version: version.version } });
          toast(`v${version.version} disabled. It can no longer be read`);
          await loadVersions(entry.name);
          await refresh(true);
        } catch (err) { toast(err.message, "err"); }
      });
      li.append(off);
    }
    list.append(li);
  }
}

async function loadVersions(name) {
  VERSIONS = null;
  renderVersions({ version: -1 });
  const { versions } = await api(`history?name=${encodeURIComponent(name)}`);
  VERSIONS = versions;
  const entry = STATE.entries.find((e) => e.name === name);
  if (entry) renderVersions(entry);
}

function explainer() {
  const box = document.createElement("div");
  box.className = "explainer";
  const h = document.createElement("h2");
  h.textContent = "What this page is";
  const p = document.createElement("p");
  p.textContent = STATE?.mode === "demo"
    ? "A self-contained demo. Nothing here touches a real vault, and the Activity list marks every call [simulated]."
    : "A window onto one folder of your 1Claw vault. clawkey never stores a secret itself; it asks the vault each time.";
  const ol = document.createElement("ol");
  for (const step of [
    "Each row is one credential, kept at a path in the vault folder shown on the left.",
    "Secrets are versioned. Rotating adds a new version; the old one stays readable until you disable it.",
    "A rotation policy is just metadata. The age bar and the Overdue count come from it.",
    "Values are fetched only when you press Reveal or Copy, and are never written to disk.",
    "Everything here is also a CLI command: list, add, rotate, exec, history, rm.",
  ]) {
    const li = document.createElement("li");
    li.textContent = step;
    ol.append(li);
  }
  const foot = document.createElement("p");
  foot.className = "explainer-foot";
  foot.textContent = "Pick a credential to see its versions and metadata.";
  box.append(h, p, ol, foot);
  return box;
}

/* ── selection ───────────────────────────────────────────────────────── */

function select(name, { reveal = false } = {}) {
  SELECTED = name;
  VERSIONS = null;
  clearTimeout(revealTimer);
  renderTable();
  renderDetail();
  if (!name) return;
  const entry = STATE.entries.find((e) => e.name === name);
  loadVersions(name).catch((err) => toast(err.message, "err"));
  if (reveal && entry) doReveal(entry);
}

/* ── overflow menu ───────────────────────────────────────────────────── */

function openMenu(anchor, entry) {
  const menu = $("menu");
  menu.replaceChildren();
  const items = [
    ...(can("write") ? [["Rotate…", () => openRotate(entry)]] : []),
    ["Reveal value", () => select(entry.name, { reveal: true })],
    ["Copy value", () => copyValue(entry)],
    ["Version history", () => select(entry.name)],
    ...(can("delete") ? [[null], ["Delete…", () => openDelete(entry), "danger"]] : []),
  ];
  for (const [label, action, cls] of items) {
    if (!label) { menu.append(document.createElement("hr")); continue; }
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    if (cls) b.className = cls;
    b.addEventListener("click", () => { closeMenu(); action(); });
    menu.append(b);
  }
  const box = anchor.getBoundingClientRect();
  menu.classList.remove("hidden");
  const width = menu.offsetWidth;
  menu.style.setProperty("top", `${Math.min(box.bottom + 4, innerHeight - menu.offsetHeight - 8)}px`);
  menu.style.setProperty("left", `${Math.max(8, box.right - width)}px`);
}

const closeMenu = () => $("menu").classList.add("hidden");
document.addEventListener("click", (e) => { if (!$("menu").contains(e.target)) closeMenu(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenu(); });

/* ── values ──────────────────────────────────────────────────────────── */

async function doReveal(entry) {
  const slot = $("reveal-slot");
  if (!slot) return;
  try {
    const result = await api("reveal", { method: "POST", body: { name: entry.name } });
    slot.replaceChildren();
    const pre = document.createElement("p");
    pre.className = "reveal-box";
    pre.textContent = result.value;
    const note = document.createElement("p");
    note.className = "meter-note";
    slot.append(pre, note);
    let left = 20;
    const tick = () => {
      note.textContent = `v${result.version} · held in this tab only · hides in ${left}s`;
      if (left-- <= 0) { slot.replaceChildren(); return; }
      revealTimer = setTimeout(tick, 1000);
    };
    clearTimeout(revealTimer);
    tick();
  } catch (err) {
    toast(err.message, "err");
  }
}

async function copyValue(entry) {
  try {
    const result = await api("reveal", { method: "POST", body: { name: entry.name } });
    await navigator.clipboard.writeText(result.value);
    toast(`${entry.name} v${result.version} copied to the clipboard`);
  } catch (err) {
    toast(err.message.includes("clipboard") ? "the browser refused clipboard access" : err.message, "err");
  }
}

/* ── dialogs ─────────────────────────────────────────────────────────── */

function sheet({ title, subtitle, build, confirm, confirmClass = "primary", onConfirm }) {
  const dialog = $("dialog");
  dialog.replaceChildren();

  const head = document.createElement("div");
  head.className = "sheet-head";
  const h2 = document.createElement("h2");
  h2.textContent = title;
  head.append(h2);
  if (subtitle) {
    const p = document.createElement("p");
    p.textContent = subtitle;
    head.append(p);
  }

  const body = document.createElement("div");
  body.className = "sheet-body";
  build(body);

  const foot = document.createElement("div");
  foot.className = "sheet-foot";
  const cancel = document.createElement("button");
  cancel.className = "btn";
  cancel.type = "button";
  cancel.textContent = "Cancel";
  cancel.addEventListener("click", () => dialog.close());
  const go = document.createElement("button");
  go.className = `btn ${confirmClass}`;
  go.type = "button";
  go.textContent = confirm;
  go.addEventListener("click", async () => {
    go.disabled = true;
    try {
      await onConfirm(body);
      dialog.close();
    } catch (err) {
      toast(err.message, "err");
    } finally {
      go.disabled = false;
    }
  });
  foot.append(cancel, go);

  dialog.append(head, body, foot);
  dialog.showModal();
  body.querySelector("input, select, textarea")?.focus();
}

function input(parent, { label, name, type = "text", value = "", placeholder = "", help, options }) {
  const wrap = document.createElement("div");
  wrap.className = "field";
  const id = `f-${name}`;
  const el = document.createElement(options ? "select" : type === "textarea" ? "textarea" : "input");
  if (!options && type !== "textarea") el.type = type;
  el.id = id;
  el.name = name;
  el.placeholder = placeholder;
  if (options) {
    for (const option of options) {
      const o = document.createElement("option");
      o.value = option.value;
      o.textContent = option.label;
      el.append(o);
    }
  }
  if (value !== "" || !options) el.value = value;
  const lab = document.createElement("label");
  lab.htmlFor = id;
  lab.textContent = label;
  wrap.append(lab, el);
  if (help) {
    const small = document.createElement("div");
    small.className = "help";
    small.textContent = help;
    wrap.append(small);
  }
  parent.append(wrap);
  return el;
}

function check(parent, { label, name, checked = false }) {
  const wrap = document.createElement("label");
  wrap.className = "check";
  const el = document.createElement("input");
  el.type = "checkbox";
  el.name = name;
  el.checked = checked;
  const span = document.createElement("span");
  span.textContent = label;
  wrap.append(el, span);
  parent.append(wrap);
  return el;
}

const row = (parent) => {
  const el = document.createElement("div");
  el.className = "row";
  parent.append(el);
  return el;
};
const valueOf = (scope, name) => scope.querySelector(`[name="${name}"]`)?.value ?? "";
const checkedOf = (scope, name) => Boolean(scope.querySelector(`[name="${name}"]`)?.checked);

const SOURCE = [
  { value: "generate", label: "Generate a new random value" },
  { value: "paste", label: "Paste a value I already have" },
];

function openAdd() {
  sheet({
    title: "New credential",
    subtitle: `Stored at ${STATE.prefix}<name> in vault "${STATE.vault.name}".`,
    confirm: "Add to vault",
    build(body) {
      input(body, {
        label: "Name",
        name: "name",
        placeholder: "stripe/live",
        help: "service/purpose. Letters, numbers, dashes, underscores and slashes.",
      });
      const source = input(body, { label: "Value", name: "mode", options: SOURCE, value: "generate" });
      const genRow = row(body);
      input(genRow, { label: "Length", name: "length", type: "number", value: "40" });
      input(genRow, {
        label: "Alphabet",
        name: "charset",
        options: ["alphanumeric", "hex", "base64", "ascii"].map((v) => ({ value: v, label: v })),
        value: "alphanumeric",
      });
      const paste = input(body, { label: "Paste the value", name: "value", type: "textarea", placeholder: "sk-…" });
      paste.parentElement.classList.add("hidden");
      source.addEventListener("change", () => {
        const generating = source.value === "generate";
        genRow.classList.toggle("hidden", !generating);
        paste.parentElement.classList.toggle("hidden", generating);
      });
      const meta = row(body);
      input(meta, { label: "Rotate every (days)", name: "every", type: "number", placeholder: "90" });
      input(meta, { label: "Owner", name: "owner", placeholder: "optional" });
      input(body, { label: "Note", name: "note", placeholder: "what this key is for" });
      const note = document.createElement("p");
      note.className = "note";
      note.textContent = "A generated value is made on the machine running clawkey and sent straight to the vault. Nothing is written to disk.";
      body.append(note);
    },
    async onConfirm(body) {
      const mode = valueOf(body, "mode");
      const result = await api("add", {
        method: "POST",
        body: {
          name: valueOf(body, "name"),
          mode,
          value: mode === "paste" ? valueOf(body, "value") : undefined,
          length: valueOf(body, "length"),
          charset: valueOf(body, "charset"),
          every: valueOf(body, "every"),
          owner: valueOf(body, "owner"),
          note: valueOf(body, "note"),
        },
      });
      toast(`${result.name} added as v${result.version}, ${result.origin}`);
      await refresh(true);
      select(result.name);
    },
  });
}

function openRotate(entry) {
  sheet({
    title: `Rotate ${entry.name}`,
    subtitle: `Live version is v${entry.version}, ${ago(entry.rotated_at)}. Rotating adds v${entry.version + 1}.`,
    confirm: "Rotate",
    build(body) {
      const source = input(body, { label: "New value", name: "mode", options: SOURCE, value: "generate" });
      const genRow = row(body);
      input(genRow, { label: "Length", name: "length", type: "number", value: "40" });
      input(genRow, {
        label: "Alphabet",
        name: "charset",
        options: ["alphanumeric", "hex", "base64", "ascii"].map((v) => ({ value: v, label: v })),
        value: "alphanumeric",
      });
      const paste = input(body, { label: "Paste the new value", name: "value", type: "textarea" });
      paste.parentElement.classList.add("hidden");
      source.addEventListener("change", () => {
        const generating = source.value === "generate";
        genRow.classList.toggle("hidden", !generating);
        paste.parentElement.classList.toggle("hidden", generating);
      });
      check(body, { label: `Disable v${entry.version} once the new one is live`, name: "disableOld" });
      input(body, {
        label: "Change the rotation period (days)",
        name: "every",
        type: "number",
        placeholder: entry.rotation.every ? String(entry.rotation.every) : "leave blank to keep",
      });
      const note = document.createElement("p");
      note.className = "note";
      note.textContent = "Generating without changing metadata uses secrets.rotateGenerate. The new value is made inside the vault and never crosses the network.";
      body.append(note);
    },
    async onConfirm(body) {
      const mode = valueOf(body, "mode");
      const result = await api("rotate", {
        method: "POST",
        body: {
          name: entry.name,
          mode,
          value: mode === "paste" ? valueOf(body, "value") : undefined,
          length: valueOf(body, "length"),
          charset: valueOf(body, "charset"),
          every: valueOf(body, "every"),
          disableOld: checkedOf(body, "disableOld"),
        },
      });
      toast(`${result.name} v${result.from} → v${result.to}, ${result.origin}`);
      await refresh(true);
      if (SELECTED === entry.name) await loadVersions(entry.name);
    },
  });
}

function openDelete(entry) {
  sheet({
    title: `Delete ${entry.name}?`,
    subtitle: `Every version goes, including the ${entry.versions} already stored. This cannot be undone.`,
    confirm: "Delete for good",
    confirmClass: "danger",
    build(body) {
      input(body, { label: `Type ${entry.name} to confirm`, name: "confirm", placeholder: entry.name });
    },
    async onConfirm(body) {
      await api("remove", { method: "POST", body: { name: entry.name, confirm: valueOf(body, "confirm") } });
      toast(`${entry.name} deleted from the vault`);
      SELECTED = null;
      await refresh(true);
    },
  });
}

async function openHealth() {
  const health = await api("health");
  sheet({
    title: "Connection",
    subtitle: "Who this page is talking to, and what it is allowed to do.",
    confirm: "Done",
    build(body) {
      const dl = document.createElement("dl");
      dl.className = "fields flush";
      field(dl, "Agent", health.agent.error ?? `${health.agent.name}${health.agent.active ? "" : " (inactive)"}`);
      field(dl, "Agent id", health.agent.id, true);
      field(dl, "Vault", `${health.vault.name} · ${health.vault.id}`, true);
      field(dl, "Folder", health.prefix, true);
      body.append(dl);
      const policies = document.createElement("div");
      const h = document.createElement("div");
      h.className = "help";
      h.textContent = "Policies granted to this agent";
      policies.append(h);
      const list = document.createElement("ol");
      list.className = "versions";
      if (health.policies.error) {
        const li = document.createElement("li");
        li.className = "dim";
        li.textContent = health.policies.error;
        list.append(li);
      } else for (const policy of health.policies) {
        const li = document.createElement("li");
        const v = document.createElement("span");
        v.className = "v";
        v.textContent = policy.pattern;
        const tag = document.createElement("span");
        tag.className = "tag";
        tag.textContent = policy.permissions.join(" · ");
        li.append(v, tag);
        list.append(li);
      }
      policies.append(list);
      body.append(policies);
    },
    onConfirm() {},
  });
}

/* ── wiring ──────────────────────────────────────────────────────────── */

function render() {
  renderSidebar();
  renderTable();
  renderDetail();
}

async function refresh(quiet = false) {
  STATE = await api("state");
  $("reset").classList.toggle("hidden", STATE.mode !== "demo");
  $("page-lede").textContent = STATE.mode === "demo"
    ? "Demo data. No vault, no network. Every call below is marked [simulated]."
    : `Credentials clawkey keeps in ${STATE.prefix} of your 1Claw vault. Values are read from the vault only when you ask, and are never written to disk.`;
  render();
  if (!quiet) toast(`${STATE.entries.length} credentials loaded`);
}

$("search").addEventListener("input", (e) => { QUERY = e.target.value; renderTable(); });
$("sort").addEventListener("change", (e) => { SORT = e.target.value; renderTable(); });
$("add-btn").addEventListener("click", openAdd);
$("health-btn").addEventListener("click", () => openHealth().catch((err) => toast(err.message, "err")));
$("refresh").addEventListener("click", () => refresh().catch((err) => toast(err.message, "err")));
$("reset").addEventListener("click", async () => {
  await api("reset", { method: "POST" });
  SELECTED = null;
  await refresh(true);
  toast("demo data restored");
});
$("activity-toggle").addEventListener("click", (e) => {
  const open = e.currentTarget.getAttribute("aria-expanded") === "true";
  e.currentTarget.setAttribute("aria-expanded", String(!open));
});

logLine("loading vault folder…");
refresh(true).catch((err) => {
  $("mode").textContent = "offline";
  $("empty").classList.remove("hidden");
  $("empty").textContent = err.message;
  toast(err.message, "err");
});
