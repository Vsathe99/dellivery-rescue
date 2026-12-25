import { metrics, by, rate, duration, positive } from "./metrics.js";
const $ = (id) => document.getElementById(id);
const el = (tag, cls = "", text = "") => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.textContent = text;
  return e;
};
const div = (cls, ...nodes) => {
  const d = el("div", cls);
  d.append(...nodes);
  return d;
};
const small = (t) => el("small", "", t),
  bold = (t) => el("strong", "", t),
  push = () => div("push");
const paths = {
  tray: "M3 14 6 4h12l3 10v6H3zm0 0h6l1 3h4l1-3h6",
  bars: "M4 20V9m8 11V4m8 16v-7M2 20h20",
  external: "M12 5H4v15h15v-8M11 13 21 3m-8 0h8v8",
  sliders: "M3 7h5m4 0h9M3 17h10m4 0h4M8 4v6m9 4v6",
  search: "M17 10a7 7 0 1 0-14 0 7 7 0 0 0 14 0m-2 5 6 6",
  close: "M5 5l14 14M19 5 5 19",
  send: "M3 3l18 9-18 9 3-9-3-9zm3 9h15",
  message: "M3 5q0-2 2-2h14q2 0 2 2v11q0 2-2 2H9l-6 4zM7 9h10m-10 4h6",
  check: "M22 12A10 10 0 1 1 2 12a10 10 0 1 1 20 0M7 12l3 3 7-7",
  package: "m3 7 9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5m-9 5v10m-4-17 9 5v4",
  time: "M22 12A10 10 0 1 1 2 12a10 10 0 1 1 20 0M12 6v6l4 3",
  user: "M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21v-2c0-6 16-6 16 0v2",
  bot: "M5 7h14q2 0 2 2v9q0 2-2 2H5q-2 0-2-2V9q0-2 2-2zM12 7V3m-1 0h2M8 12v2m8-2v2",
  web: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2q-9 10 0 20 9-10 0-20",
  back: "M21 12H4l7-7m-7 7 7 7",
  arrow: "M4 12h16m-7-7 7 7-7 7",
  edit: "M4 16 17 3l4 4-13 13-5 1zm10-10 4 4",
  alert: "M12 3 2 21h20zM12 9v5m0 3v.1",
  lock: "M6 10h12q2 0 2 2v8H4v-8q0-2 2-2zm1 0V7a5 5 0 0 1 10 0v3m-5 4v2",
  repeat: "M3 4v7h7M3 11a9 9 0 1 1 3 8",
  info: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v5m0-9v.5",
};
function icon(k) {
  const i = el("i");
  i.setAttribute("aria-hidden", "true");
  i.innerHTML =
    '<svg viewBox="0 0 24 24"><path d="' +
    (paths[k] || paths.message) +
    '"/></svg>';
  return i;
}
document
  .querySelectorAll("[data-icon]")
  .forEach((n) => n.prepend(icon(n.dataset.icon)));
function btn(text, action, cls = "", ic) {
  const b = el("button", cls, text);
  b.type = "button";
  if (ic) b.prepend(icon(ic));
  b.onclick = action;
  return b;
}
const labels = {
  en: "English",
  hi: "Hindi",
  ta: "Tamil",
  hinglish: "Hinglish",
  web: "Web chat",
  local: "Sample account",
  sandbox: "TMS sandbox",
  waiting: "Awaiting reply",
  confirm: "Confirming",
  collect: "In progress",
  done: "Resolved",
  closed: "Closed",
  suppressed: "Opted out",
  writing: "Verifying",
  archived: "Archived",
  reattempt: "Rescheduled",
  address: "Address updated",
  rto: "Return confirmed",
  "payment-mode": "Payment pending",
  CUSTOMER_NOT_REACHABLE: "Unreachable",
  CUSTOMER_REFUSED: "Parcel refused",
  FUTURE_DELIVERY_REQUESTED: "Later delivery",
  COD_NOT_READY: "Cash unavailable",
  ADDRESS_ISSUE: "Address issue",
};
const fmt = (v) => labels[v] || v?.replaceAll("_", " ") || "—";
const badge = (txt, k = "") => el("span", "badge " + k, txt);
const stamp = (v, sec = false) =>
  new Date(v).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    ...(sec ? { second: "2-digit" } : {}),
    timeZone: "Asia/Kolkata",
  });
const date = (v) =>
  new Date(v).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "Asia/Kolkata",
  });
const age = (v) =>
  Date.now() - v < 60000
    ? "Now"
    : Date.now() - v < 3600000
      ? Math.floor((Date.now() - v) / 60000) + "m"
      : date(v) === date(Date.now())
        ? stamp(v)
        : date(v);
const awb = (x) => "••• " + x.ref;
const art = (x) => div("art a" + (x.mode === "local" ? x.index : 5));
const status = (x) =>
  x.ended && !x.replied && x.status === "closed"
    ? "No reply"
    : x.status === "done"
      ? fmt(x.outcome)
      : fmt(x.status);
const open = (x) =>
  ["confirm", "waiting", "collect", "writing"].includes(x.status);
const query = new URLSearchParams(location.search);
let sandbox = query.get("source") !== "web",
  visibleCount = 75;
let revision = "",
  rows = [],
  reasons = {},
  selected = query.get("shipment") || "",
  detail = null,
  tab = "all",
  filters = {},
  busy = false,
  network = false,
  expanded = false,
  analytics = false,
  replay = false,
  samples = [],
  slices = {},
  groupBy = "reason",
  viewEpoch = 0;
let toastTimer;
function toast(t) {
  $("toast").textContent = t;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("toast").hidden = true), 4500);
}
async function api(path, data) {
  const r = await fetch("/ops/" + path, {
    method: "POST",
    headers: { "X-Desk": "1", "Content-Type": "application/json" },
    body: JSON.stringify({ ...data, source: sandbox ? "sandbox" : "web" }),
    signal: AbortSignal.timeout(24000),
  });
  const body = await r.json();
  if (!r.ok) throw Error(body.error);
  return body;
}
function modal(title, fields, apply, clear, submit = "Apply") {
  $("modalTitle").textContent = title;
  $("fields").replaceChildren(...fields);
  $("bottom").hidden = !apply;
  $("clear").hidden = !clear;
  $("clear").onclick = clear || null;
  $("apply").textContent = submit;
  $("panel").onsubmit = (e) => {
    e.preventDefault();
    $("dialog").close();
    apply?.();
  };
  $("dialog").showModal();
}
$("cancel").onclick = () => $("dialog").close();
function select(title, items, value, cb, any = "All") {
  const label = el("label", "field", title),
    s = el("select");
  if (any) s.add(new Option(any, ""));
  for (const [k, v] of Object.entries(items)) s.add(new Option(v, k));
  s.value = value || "";
  s.onchange = () => cb(s.value);
  label.append(s);
  return label;
}
function distinct(data, key) {
  return Object.fromEntries(
    [...new Set(data.map((x) => x[key]))]
      .sort()
      .map((v) => [v, key === "reason" ? reasons[v] : fmt(v)]),
  );
}
function resetList() {
  visibleCount = 75;
  selected = "";
  detail = null;
  viewEpoch++;
  list();
  void refresh(true);
}
$("filters").onclick = () => {
  const next = { ...filters };
  const fields = Object.entries({
    brand: "Brand",
    channel: "Channel",
    lang: "Language",
    issue: "Courier report",
    status: "Status",
    mode: "Data source",
    reason: "Customer reason",
  }).map(([key, name]) =>
    select(name, distinct(rows, key), filters[key], (v) => (next[key] = v)),
  );
  fields.push(periodSelect(next));
  modal(
    "Filter conversations",
    fields,
    () => {
      filters = next;
      resetList();
    },
    () => {
      $("dialog").close();
      filters = {};
      resetList();
    },
  );
};
function matchesFilters(x, f) {
  return Object.entries(f).every(
    ([k, v]) =>
      !v ||
      (k === "period"
        ? x.started >= Date.now() - Number(v) * 86400000
        : x[k] === v),
  );
}
function periodSelect(f, cb) {
  return select(
    "Opened in",
    { 1: "Last 24 hours", 7: "Last 7 days", 30: "Last 30 days" },
    f.period,
    (v) => {
      f.period = v;
      cb?.();
    },
    "All time",
  );
}
function filtered() {
  const q = $("search").value.toLowerCase().trim();
  return rows.filter(
    (x) =>
      matchesFilters(x, filters) &&
      [x.brand, x.ref, x.product, x.issue].join(" ").toLowerCase().includes(q),
  );
}
function cards(id, values) {
  $(id).replaceChildren(
    ...values.map(([name, value, caption, key]) =>
      div(
        "metric",
        div("tile " + key, icon(key)),
        div(
          "metricText",
          small(name),
          bold(value),
          el("span", "caption", caption),
        ),
      ),
    ),
  );
}
function list() {
  const all = filtered(),
    m = metrics(all);
  cards("metrics", [
    ["Contacted", m.contacted, m.responded + " replied", "message"],
    [
      "Resolved",
      m.resolved,
      m.rto + (m.rto === 1 ? " confirmed return" : " confirmed returns"),
      "check",
    ],
    [
      "Rescued · provisional",
      rate(m.positive, m.n),
      m.positive + " of " + m.n + " positive actions",
      "package",
    ],
    [
      "Median resolution",
      duration(m.median),
      "From first chat to action",
      "time",
    ],
  ]);
  $("total").textContent = all.length;
  const applied = Object.values(filters).filter(Boolean).length;
  $("applied").hidden = !applied;
  $("applied").replaceChildren(
    btn(
      applied + " filters · Clear",
      () => {
        filters = {};
        resetList();
      },
      "link",
      "close",
    ),
  );
  const counts = {
    all: all.length,
    open: all.filter(open).length,
    done: all.filter((x) => x.resolved).length,
  };
  for (const b of $("tabs").children) {
    const k = b.dataset.tab;
    b.setAttribute("aria-pressed", String(k === tab));
    b.title = String(counts[k]);
  }
  const visible = all.filter(
    (x) =>
      tab === "all" ||
      (tab === "open" && open(x)) ||
      (tab === "done" && x.resolved),
  );
  if (!visible.some((x) => x.id === selected)) {
    selected = visible[0]?.id || "";
    detail = null;
  }
  const items = visible.slice(0, visibleCount).map((x) => {
    const b = btn(
      "",
      () => {
        document.body.classList.add("reading");
        if (selected !== x.id) {
          selected = x.id;
          viewEpoch++;
          detail = null;
          list();
          void refresh(true);
        }
      },
      "row",
    );
    b.setAttribute("aria-current", String(x.id === selected));
    const body = div(
      "row-body",
      div("line", bold(x.brand), push(), small(age(x.latest))),
      el("span", "preview", x.preview || x.issue),
      div(
        "line meta",
        icon(x.channel),
        small(awb(x)),
        push(),
        badge(status(x), x.status),
      ),
    );
    b.append(art(x), body);
    return b;
  });
  if (visible.length > visibleCount)
    items.push(
      btn(
        "Show more · " + (visible.length - visibleCount) + " remaining",
        () => {
          visibleCount += 75;
          list();
        },
        "btn more",
      ),
    );
  $("rows").replaceChildren(
    ...(items.length
      ? items
      : [
          div(
            "empty",
            icon("tray"),
            bold("No conversations here"),
            small(
              rows.length
                ? "Try a different filter."
                : sandbox
                  ? "The next automatic sync will load sandbox shipments."
                  : "Open Web chat to start a sample delivery.",
            ),
          ),
        ]),
  );
  if (!detail) {
    $("chathead").replaceChildren();
    $("transcript").replaceChildren(
      div(
        "empty",
        icon("message"),
        bold(selected ? "Opening conversation…" : "Select a conversation"),
      ),
    );
    for (const key of ["control", "summary", "events"])
      $(key).replaceChildren();
  }
}
$("search").oninput = resetList;
for (const b of $("tabs").children)
  b.onclick = () => {
    tab = b.dataset.tab;
    for (const x of $("tabs").children)
      x.setAttribute("aria-pressed", String(x === b));
    resetList();
  };
function showDetail(x) {
  if (x.id !== selected) return;
  const changed = !detail || detail.id !== x.id || detail.version !== x.version;
  detail = x;
  const back = btn(
    "",
    () => document.body.classList.remove("reading"),
    "tool mobile",
    "back",
  );
  back.ariaLabel = "Conversations";
  const info = btn(
    "Timeline",
    () => document.body.classList.add("tracking"),
    "link compact",
  );
  info.ariaLabel = "Shipment timeline";
  const head = div("line name", bold(x.brand), badge(status(x), x.status));
  $("chathead").replaceChildren(
    back,
    art(x),
    div(
      "chat-title",
      head,
      div(
        "line meta",
        icon(x.channel),
        small(fmt(x.channel) + " · " + fmt(x.lang)),
      ),
    ),
    push(),

    info,
  );
  if (changed) {
    const transcript = $("transcript"),
      bottom =
        transcript.scrollHeight -
          transcript.scrollTop -
          transcript.clientHeight <
        100;
    const old = transcript.dataset.id;
    transcript.dataset.id = x.id;
    const lines = x.lines.map((m) => {
      const label = {
        agent: "Assistant",
        customer: "Customer",
      }[m.side];
      const line = div(
        "msg " + m.side,
        div(
          "by",
          bold(label),
          small((m.source ? fmt(m.source) + " · " : "") + stamp(m.at)),
        ),
        el("div", "text", m.text),
      );
      return line;
    });
    transcript.replaceChildren(
      div("day", small(date(x.started) + " · IST")),
      ...lines,
    );
    if (old !== x.id || bottom) transcript.scrollTop = transcript.scrollHeight;
  }
  $("control").replaceChildren(
    icon("bot"),
    small("AI support · Read-only transcript"),
  );
  if (x.mode === "sandbox") {
    const statusText = x.locked
      ? "Private to another visitor"
      : x.superseded
        ? "Newer delivery attempt received"
        : x.status === "suppressed"
          ? "Opted out"
          : x.ended && !x.replied
            ? "No reply · follow-up ended"
            : x.reminder && !x.replied
              ? "Reminder sent · " + stamp(x.reminder) + " IST"
              : x.due
                ? "Reminder at " + stamp(x.due) + " IST"
                : "TMS sandbox · AI support";
    $("control").replaceChildren(icon("bot"), small(statusText), push());
    if (x.locked)
      $("transcript").replaceChildren(
        div(
          "empty",
          icon("lock"),
          bold("Private conversation"),
          small("Choose another shipment to try the customer chat."),
        ),
      );
    else if (!x.superseded && x.status !== "suppressed") {
      const link = el("a", "primary", "Open customer chat");
      link.href = "/?shipment=" + encodeURIComponent(x.id);
      link.target = "_blank";
      link.rel = "noopener";
      $("control").append(link);
    }
  }
  const fields = [
    ["AWB", awb(x)],
    [
      "Payment",
      (x.payment === "COD" ? "COD" : "Payment pending") +
        " · ₹" +
        x.amount.toLocaleString("en-IN"),
    ],
    ["Courier report", x.issue],
    ["Source", fmt(x.mode)],
  ];
  if (x.proposal) fields.push(["Proposal", x.slot || fmt(x.proposal)]);
  if (x.outcome) fields.push(["TMS outcome", fmt(x.outcome)]);
  const reason = div(
    "cause",
    div("line", small("Customer reason"), push()),
    bold(reasons[x.reason]),
    small(
      x.reason === "unknown"
        ? x.possibleReason
          ? "AI estimate · " + reasons[x.possibleReason]
          : "No reason captured"
        : "From customer message",
    ),
  );
  const extra = x.causes.filter((v) => v !== x.reason);
  if (extra.length)
    reason.append(
      small("Also mentioned · " + extra.map((v) => reasons[v]).join(", ")),
    );
  const close = btn(
    "",
    () => document.body.classList.remove("tracking"),
    "tool compact",
    "close",
  );
  close.ariaLabel = "Close timeline";
  $("summary").replaceChildren(
    div("line", el("h2", "", "Shipment details"), push(), close),
    ...fields.map(([k, v]) => div("pair", small(k), bold(v))),
    reason,
  );
  timeline();
}
const eventNames = {
  ingested: "NDR imported from TMS",
  reminder: "One reminder sent",
  no_reply: "Follow-up ended · no reply",
  shipment_checked: "Shipment checked in TMS",
  superseded: "New delivery attempt",
  delivery_failed: "Failed delivery attempt",
  opened: "Conversation opened",
  customer_turn: "Customer replied",
  asked: "Assistant asked for details",
  proposed: "Confirmation requested",
  consent_recorded: "Customer confirmed",
  dispatch: "Submitted to TMS",
  verified: "TMS change verified",
  possible_reason: "Possible reason · AI estimate",
  model_response: "Gemini interpretation",
  turn_complete: "Assistant replied",
  identity_matched: "Sender matched to shipment",
  assistance: "Assistant answered",
  boundary: "Automated safety check",
  customer_reason: "Reason captured",

  proposal_revoked: "Proposal withdrawn",
  slot_offered: "Slot proposed",
  slot_booked: "Slot booked",
  opt_out_verified: "Opt-out verified",
  suppression_requested: "Messages blocked",

  inbound_channel: "Message received",
  demo_replaced: "Sample archived",
  operation_retired: "Request closed without retry",
  reconcile_only: "Checking TMS without resubmitting",
  retry_cancelled: "Retries stopped",
  write_unverified: "Verification pending",
  reconciled: "Change recovered",
};
function timeline() {
  if (!detail) return;
  $("technical").textContent = expanded ? "Key events" : "Full log";
  const rows = detail.events
    .slice()
    .sort((a, b) => a.at - b.at)
    .filter(
      (e) =>
        expanded || !/^tms_|^(local_prediction|inbound_channel)$/.test(e.event),
    )
    .reverse();
  $("events").replaceChildren(
    ...rows.map((e) => {
      const good = ["verified", "slot_booked", "reconciled"].includes(e.event);
      const title =
        eventNames[e.event] ||
        fmt(e.event)
          .replace(/^tms /, "TMS ")
          .replace(/^./, (v) => v.toUpperCase());
      const tag =
        e.event === "customer_reason"
          ? reasons[e.tag] || "Original tag"
          : fmt(e.tag);
      return div(
        "event" + (good ? " verified" : ""),
        div("marker"),
        div(
          "event-body",
          div(
            "line",
            bold(title),
            push(),
            small(
              (date(e.at) !== date(Date.now()) ? date(e.at) + " · " : "") +
                stamp(e.at, true),
            ),
          ),
          ...(e.tag ? [small(tag)] : []),
        ),
      );
    }),
  );
}
$("technical").onclick = () => {
  expanded = !expanded;
  timeline();
};
function view(insight) {
  analytics = insight;
  $("analysis").hidden = !analytics;
  $("inbox-page").hidden = analytics;
  $("inbox").setAttribute("aria-pressed", String(!analytics));
  $("insights").setAttribute("aria-pressed", String(analytics));
  document.body.classList.remove("reading", "tracking");
  if (analytics) report();
  else resetList();
}
$("inbox").onclick = () => view(false);
$("insights").onclick = () => view(true);
$("observed").onclick = () => {
  replay = false;
  slices = {};
  report();
};
$("samples").onclick = async () => {
  try {
    if (!samples.length) samples = await (await fetch("/pilot.json")).json();
    replay = true;
    slices = {};
    report();
  } catch {
    toast("Pilot replay unavailable");
  }
};
function report() {
  const base = replay ? samples : rows;
  $("observed").setAttribute("aria-pressed", String(!replay));
  $("samples").setAttribute("aria-pressed", String(replay));
  const opts = {
    brand: "Brand",
    lang: "Language",
    ...(replay ? {} : { channel: "Channel", mode: "Source" }),
    issue: "Courier report",
    reason: "Customer reason",
  };
  $("slicers").replaceChildren(
    ...Object.entries(opts).map(([k, v]) =>
      select(v, distinct(base, k), slices[k], (value) => {
        slices[k] = value;
        report();
      }),
    ),
    btn(
      "Reset",
      () => {
        slices = {};
        report();
      },
      "link",
      "repeat",
    ),
  );
  if (!replay) $("slicers").prepend(periodSelect(slices, report));
  const data = base.filter((x) => matchesFilters(x, slices));
  const m = metrics(data);
  $("cohort").textContent =
    (replay
      ? "Offline replay · No live messages included"
      : "Web chat · Includes previous demo sessions") +
    " · " +
    m.n +
    " of " +
    base.length +
    " cases";
  cards("figures", [
    ["Confirmed returns", m.rto, rate(m.rto, m.n) + " of all cases", "repeat"],
    [
      "Specific reasons",
      rate(m.known, m.rto),
      m.known + " of " + m.rto + " returns",
      "message",
    ],
    ["No specific reason", m.unknown, "Confirmed returns", "alert"],
    ["Positive actions", m.positive, "Awaiting delivery proof", "package"],
  ]);
  const barCard = div(
    "report-card",
    el("h2", "", "Why customers returned parcels"),
    small("Primary reason · Share of confirmed returns"),
  );
  const split = by(data, "reason").filter((x) => x.rto);
  if (!split.length)
    barCard.append(
      div(
        "empty",
        icon("bars"),
        bold("No confirmed returns"),
        small(
          replay
            ? "Try a broader filter."
            : "Explore Pilot replay to see all 300 scripts.",
        ),
      ),
    );
  for (const r of split) {
    const meter = el("progress", r.key === "unknown" ? "missing" : "");
    meter.value = r.rto;
    meter.max = m.rto;
    const line = btn(
      "",
      () => {
        slices.reason = slices.reason === r.key ? "" : r.key;
        report();
      },
      "bar",
    );
    line.append(
      div(
        "line",
        bold(reasons[r.key]),
        push(),
        small(r.rto + " · " + rate(r.rto, m.rto)),
      ),
      meter,
    );
    barCard.append(line);
  }
  if (split.length) {
    const broad = data.filter(
      (x) => x.outcome === "rto" && x.reason === "changed_mind",
    ).length;
    const unknown = m.unknown - broad;
    const details = [];
    if (broad)
      details.push(
        broad +
          " said they no longer wanted the parcel without explaining why.",
      );
    if (unknown) details.push(unknown + " gave no reason.");
    if (details.length) barCard.append(el("p", "interpret", details.join(" ")));
  }
  const resultCard = div(
    "report-card",
    el("h2", "", "Outcomes by shipment"),
    small("One latest action per shipment"),
  );
  const actions = [
    ["reattempt", "Re-attempt booked"],
    ["address", "Address updated"],
    ["payment-mode", "Payment link issued"],
    ["rto", "Return confirmed"],
    ["", "No verified change"],
  ];
  const donut = div("donut");
  const breakdown = div("legend");
  let offset = 0;
  actions.forEach(([key, label], i) => {
    const count = data.filter((x) => (x.outcome || "") === key).length;
    if (m.n && count) {
      const radius = 46,
        ns = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(ns, "svg");
      svg.setAttribute("viewBox", "0 0 110 110");
      const circle = document.createElementNS(ns, "circle");
      for (const [k, v] of Object.entries({
        cx: 55,
        cy: 55,
        r: radius,
        fill: "none",
        pathLength: 100,
        "stroke-width": 12,
        "stroke-dasharray": (count / m.n) * 100 + " 100",
        "stroke-dashoffset": -offset,
      }))
        circle.setAttribute(k, String(v));
      svg.classList.add("tone" + i);
      svg.append(circle);
      donut.append(svg);
      offset += (count / m.n) * 100;
    }
    breakdown.append(
      div(
        "line",
        div("dot tone" + i),
        el("span", "", label),
        push(),
        bold(count),
      ),
    );
  });
  donut.append(bold(m.n), small("cases"));
  resultCard.append(div("outcomes", donut, breakdown));
  const table = div("report-card full");
  if (replay && groupBy === "channel") groupBy = "reason";
  const choice = select(
    "Group by",
    {
      reason: "Customer reason",
      issue: "Courier report",
      brand: "Brand",
      lang: "Language",
      ...(replay ? {} : { channel: "Channel" }),
    },
    groupBy,
    (k) => {
      groupBy = k;
      report();
    },
    null,
  );
  table.append(div("line", el("h2", "", "Return breakdown"), push(), choice));
  const grid = el("table"),
    head = el("tr");
  for (const key of [
    "Segment",
    "Cases",
    "Positive actions",
    "Returns",
    "Return share",
    "Specific reasons",
    "Est. freight",
  ])
    head.append(el("th", "", key));
  grid.append(head);
  for (const r of by(data, groupBy)) {
    const tr = el("tr"),
      cell = el("td");
    cell.append(
      btn(
        groupBy === "reason" ? reasons[r.key] : fmt(r.key),
        () => {
          slices[groupBy] = r.key;
          report();
        },
        "link",
      ),
    );
    tr.append(cell);
    for (const n of [
      r.n,
      r.positive,
      r.rto,
      rate(r.rto, r.n),
      rate(r.known, r.rto),
      r.rto
        ? "₹" +
          (r.rto * 150).toLocaleString("en-IN") +
          "–" +
          (r.rto * 200).toLocaleString("en-IN")
        : "—",
    ])
      tr.append(el("td", "", n));
    grid.append(tr);
  }
  table.append(div("scroll", grid));
  const drill = btn(
    "View matching conversations",
    () => {
      filters = { ...slices };
      tab = "all";
      $("search").value = "";
      view(false);
    },
    "link",
    "arrow",
  );
  if (!replay) table.append(drill);
  $("charts").replaceChildren(barCard, resultCard, table);
  $("notes").textContent =
    (replay
      ? "Pilot replay uses the supplied conversation scripts and simulated TMS outcomes. "
      : sandbox
        ? "TMS sandbox includes all imported NDRs. The queue uses synthetic shipments and real sandbox write-backs. "
        : "Live cases count each chat shipment once, including previous demo sessions. ") +
    "Freight assumes ₹150–200 per confirmed return and is an estimate. Return share uses the cases in each segment. Specific reasons exclude missing feedback and “no longer wanted” without further explanation. Positive actions include bookings, address corrections and payment links. Final delivery data is unavailable, so these are provisional recoveries. No reason is inferred from a courier report.";
}
function sourceView() {
  $("sandboxSource").setAttribute("aria-pressed", String(sandbox));
  $("webSource").setAttribute("aria-pressed", String(!sandbox));
  $("createNdr").hidden = !sandbox;
  $("feedState").textContent = sandbox
    ? "Checking the NDR feed…"
    : "Private to this browser · simulated shipments";
}
function selectSource(use) {
  if (sandbox === use) return;
  sandbox = use;
  history.replaceState(
    null,
    "",
    "/ops?source=" + (sandbox ? "sandbox" : "web"),
  );
  viewEpoch++;
  revision = "";
  selected = "";
  rows = [];
  detail = null;
  tab = "all";
  filters = {};
  slices = {};
  visibleCount = 75;
  $("search").value = "";
  document.body.classList.remove("reading", "tracking");
  sourceView();
  list();
  refresh(true);
}
$("sandboxSource").onclick = () => selectSource(true);
$("webSource").onclick = () => selectSource(false);
$("createNdr").onclick = async () => {
  if (busy) return;
  busy = true;
  viewEpoch++;
  $("createNdr").disabled = true;
  try {
    const data = await api("create", {});
    if (!sandbox) return;
    selected = data.id;
    revision = "";
    detail = null;
    filters = {};
    tab = "all";
    $("search").value = "";
    visibleCount = 75;
    toast("New sandbox NDR received");
    document.body.classList.add("reading");
  } catch (e) {
    toast(
      e.message === "creation_limit"
        ? "One new test shipment every 30 seconds. Try again shortly."
        : "Unable to create a test shipment. Please try again.",
    );
  } finally {
    busy = false;
    $("createNdr").disabled = false;
    refresh(true);
  }
};
sourceView();
if (selected) document.body.classList.add("reading");
async function refresh(force = false) {
  if (busy || (!force && (network || document.hidden))) return;
  const epoch = ++viewEpoch;
  network = true;
  try {
    const data = await api("list", { revision });
    if (epoch !== viewEpoch || busy) return;
    $("live").textContent = "Live";
    $("live").className = "online";
    $("connected").replaceChildren(
      icon("lock"),
      small(
        sandbox
          ? "Synthetic TMS data · private chats"
          : "Private demo workspace",
      ),
    );
    if (sandbox) {
      const sync = data.sync || {};
      const count = (data.rows || rows).length;
      const label = !sync.ready
        ? "Waiting for the sandbox connection"
        : sync.error
          ? "Sync paused · retrying automatically"
          : sync.updated
            ? "Synced " + stamp(sync.updated, true) + " IST"
            : "Importing shipments…";
      $("feedState").textContent =
        count.toLocaleString("en-IN") +
        " NDRs · " +
        label +
        (sync.page > 1 ? " · Page " + sync.page + " next" : "");
      $("createNdr").disabled = !sync.ready;
      if (!sync.ready || sync.error) {
        $("live").textContent = sync.error ? "Retrying" : "Connecting";
        $("live").className = "";
      }
    }
    if (data.reasons) reasons = data.reasons;
    if (data.rows) {
      rows = data.rows;
      revision = data.revision;
      list();
      if (analytics) report();
    }
    if (selected && !analytics && (data.rows || !detail || force)) {
      const x = await api("detail", { id: selected });
      if (epoch === viewEpoch && !busy) showDetail(x);
    }
  } catch (e) {
    $("live").textContent = "Reconnecting";
    $("live").className = "";
    if (force)
      toast(
        e.message === "local_only"
          ? "Reload your demo."
          : "Unable to refresh. Check your connection.",
      );
  } finally {
    network = false;
  }
}
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) refresh(true);
});
refresh(true);
setInterval(() => refresh(), 4500);
