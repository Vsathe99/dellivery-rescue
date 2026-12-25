const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const x = document.createElement(tag);
  x.className = cls;
  x.textContent = text;
  return x;
};
const shipment = new URLSearchParams(location.search).get("shipment");
if (shipment) {
  $("reset").hidden = true;
  document.querySelector(".demo").textContent = "TMS sandbox";
  document.querySelector('a[href="/ops"]').href =
    "/ops?source=sandbox&shipment=" + encodeURIComponent(shipment);
} else document.querySelector('a[href="/ops"]').href = "/ops?source=web";
let data,
  busy = false;
const dialog = document.querySelector("dialog");
const closed = () => data && ["closed", "suppressed"].includes(data.phase);
function lock(yes) {
  busy = yes;
  $("text").disabled = !!closed() || !data;
  $("send").disabled = yes || closed() || !data || !$("text").value.trim();
  $("reset").disabled = yes || !data?.lines.length;
  $("status").textContent = yes
    ? data
      ? "Typing…"
      : "Connecting…"
    : !data
      ? "Offline"
      : closed()
        ? "Closed"
        : "Online";
}
async function api(path, b = {}) {
  const r = await fetch("/chat/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Chat": "1" },
    body: JSON.stringify(shipment ? { ...b, shipment } : b),
    signal: AbortSignal.timeout(22000),
  });
  const json = await r.json();
  if (!r.ok) throw Error(json.error);
  return json;
}
function add(line) {
  const box = el("div", "bubble " + line.side, line.text);
  const meta = el(
    "div",
    "meta",
    new Date(line.at).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    }),
  );
  if (line.side === "customer") meta.append(el("i", "", "✓✓"));
  box.append(meta);
  $("log").append(box);
}
function bottom() {
  $("scroll").scrollTop = $("scroll").scrollHeight;
}
function draw(d) {
  data = d;
  $("assistant").textContent =
    d.responseMode === "gemini" ? "Gemini assisted" : "AI assistant";
  $("sender").textContent = shipment
    ? "Sandbox shipment"
    : "+91 ••••• •" + d.suffix;
  $("welcome").hidden = !!d.lines.length;
  $("order").hidden = !d.shipment;
  if (d.shipment) {
    const s = d.shipment;
    document.querySelector(".art").className = "art product" + s.index;
    $("item").textContent = s.item;
    $("ref").textContent = s.brand + " · ••" + s.ref + " · " + s.city;
    $("badge").textContent =
      {
        rto: "Return confirmed",
        reattempt: "Rescheduled",
        address: "Address updated",
        "payment-mode": "Payment pending",
      }[d.result] || "Delivery attempted";
    $("badge").classList.toggle("ok", !!d.result);
  }
  $("log").replaceChildren();
  let day;
  for (const l of d.lines) {
    const current = new Date(l.at).toLocaleDateString([], {
      day: "numeric",
      month: "short",
    });
    if (day !== current) {
      day = current;
      $("log").append(
        el(
          "span",
          "date",
          new Date(l.at).toDateString() === new Date().toDateString()
            ? "Today"
            : current,
        ),
      );
    }
    add(l);
  }
  if (d.phase === "confirm" && d.proposal) {
    const controls = el("div", "actions", "");
    const labels = {
      en: ["Yes", "No"],
      hi: ["हाँ", "नहीं"],
      ta: ["ஆம்", "இல்லை"],
      hinglish: ["Haan", "Nahi"],
    }[d.lang];
    for (const l of labels) {
      const b = el("button", "", l);
      b.onclick = () => {
        if (!$("text").value.trim()) submit(l);
        else $("text").focus();
      };
      controls.append(b);
    }
    $("log").append(controls);
  }
  $("compose").hidden = !!closed();
  $("ended").hidden = !closed();
  $("ended").textContent =
    d.phase === "suppressed"
      ? "Messages stopped for this demo account."
      : "This chat has ended.";
  lock(false);
  bottom();
}
function error(msg) {
  $("error").textContent = msg;
  $("error").hidden = !msg;
}
async function submit(text, route = "send") {
  if (busy || !data || (!text && route === "send")) return;
  const previous = data,
    original = $("text").value;
  error("");
  lock(true);
  if (text) {
    $("text").value = "";
    $("welcome").hidden = true;
    $("log").querySelector(".actions")?.remove();
    add({
      text: /(?:\d[\s()+-]*){10}|otp|cvv|upi pin|card number|@\S+/i.test(text)
        ? "[Sensitive message hidden]"
        : text,
      at: Date.now(),
      side: "customer",
    });
    bottom();
  }
  try {
    const d = await api(route, {
      text,
      version: previous.version,
      account: previous.suffix,
    });
    if (route === "new") $("text").value = "";
    draw(d);
  } catch (e) {
    let latest;
    try {
      latest = await api("status");
    } catch {}
    if (!latest?.version) {
      error("Couldn’t load your chat. Refresh to reconnect.");
      draw(previous);
      return;
    }
    if (previous.version === latest.version && !$("text").value)
      $("text").value = original;
    draw(latest);
    error(
      e.message === "demo_limit"
        ? "Demo limit reached. Start a new session in a private window."
        : e.message === "stale"
          ? "The chat changed in another tab. Check the latest messages."
          : "Check the latest chat before trying again.",
    );
  }
  if (!closed() && window.innerWidth > 640) $("text").focus();
}
$("text").oninput = () => lock(busy);
$("text").onkeydown = (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    $("compose").requestSubmit();
  }
};
$("compose").onsubmit = (e) => {
  e.preventDefault();
  submit($("text").value.trim());
};
$("reset").onclick = () => dialog.showModal();
$("cancel").onclick = () => dialog.close();
$("restart").onclick = () => {
  dialog.close();
  submit("", "new");
};
document.addEventListener("visibilitychange", async () => {
  if (busy || document.hidden || !data) return;
  const prior = data;
  try {
    const next = await api("status");
    if (!busy && data === prior && next.version !== prior.version) draw(next);
  } catch {}
});
if (shipment)
  setInterval(async () => {
    if (document.hidden || busy || !data || closed()) return;
    const prior = data;
    try {
      const next = await api("status");
      if (
        !busy &&
        data === prior &&
        (next.version !== prior.version || next.phase !== prior.phase)
      )
        draw(next);
    } catch {}
  }, 8000);
lock(true);
api("open")
  .then(draw)
  .catch(() => {
    lock(false);
    error(
      shipment
        ? "This sandbox case is busy, private or unavailable. Refresh or choose another in Operations."
        : "Unable to connect. Allow cookies and refresh this page.",
    );
  });
