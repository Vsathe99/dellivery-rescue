const start = document.querySelector("#start");
const notice = document.querySelector("#notice");
const resume = document.querySelector("#resume");
const valid = (id) => /^[a-zA-Z0-9_-]{32}$/.test(id);
try {
  const last = sessionStorage.getItem("sandboxShipment");
  if (valid(last)) {
    resume.href = "/?shipment=" + last;
    resume.textContent = "Resume chat";
  }
} catch {}
async function post(path, data = {}) {
  const res = await fetch(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Desk": "1",
      "X-Chat": "1",
    },
    body: JSON.stringify({ source: "sandbox", ...data }),
    signal: AbortSignal.timeout(30000),
  });
  const payload = await res.json();
  if (!res.ok) throw Error(payload.error);
  return payload;
}
window.addEventListener("pageshow", (event) => {
  start.disabled = false;
  if (event.persisted) location.reload();
});
start.onclick = async () => {
  start.disabled = true;
  notice.textContent = "Connecting to the delivery sandbox…";
  try {
    let id;
    try {
      ({ id } = await post("/ops/create"));
    } catch (e) {
      if (e.message !== "creation_limit" && e.message !== "sandbox_unavailable")
        throw e;
      const { rows } = await post("/ops/list");
      const available = rows.filter(
        (r) =>
          !r.locked &&
          !r.replied &&
          !r.superseded &&
          (r.status === "waiting" || r.ended) &&
          r.reasonCode === "CUSTOMER_NOT_REACHABLE" &&
          r.lang === "en",
      );
      if (!available.length) throw Error("creation_limit");
      id = available[Math.floor(Math.random() * available.length)].id;
    }
    if (!valid(id)) throw Error("unavailable");
    await post("/chat/open", { shipment: id });
    try {
      sessionStorage.setItem("sandboxShipment", id);
    } catch {}
    notice.textContent = "Shipment ready.";
    location.assign("/?shipment=" + id);
  } catch (e) {
    notice.textContent =
      {
        creation_limit:
          "The sandbox is busy. Try again in 30 seconds or open a practice chat below.",
        waiting_for_runner:
          "The sandbox is starting. Retry in a moment or try the private simulation below.",
        reload: "Please allow cookies for this site, then refresh.",
      }[e.message] ||
      "Couldn’t open a shipment. Try again or use the private simulation below.";
    start.disabled = false;
  }
};
