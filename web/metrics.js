export const rate = (count, total) =>
  total ? ((100 * count) / total).toFixed(1).replace(/\.0$/, "") + "%" : "—";
export function duration(ms) {
  if (ms === undefined) return "—";
  if (ms < 1000) return "<1s";
  if (ms < 60000) return Math.floor(ms / 1000) + "s";
  if (ms < 3600000) return Math.floor(ms / 60000) + "m";
  return (
    Math.floor(ms / 3600000) + "h " + Math.floor((ms % 3600000) / 60000) + "m"
  );
}
export const positive = (c) =>
  ["reattempt", "address", "payment-mode"].includes(c.outcome);
export function metrics(rows) {
  const n = rows.length,
    count = (fn) => rows.filter(fn).length;
  const times = rows
    .filter((x) => x.resolved && x.resolvedAt != null)
    .map((x) => Math.max(0, x.resolvedAt - x.started))
    .sort((a, b) => a - b);
  const rto = rows.filter((x) => x.outcome === "rto");
  const known = rto.filter(
    (x) => !["unknown", "changed_mind"].includes(x.reason),
  ).length;
  return {
    n,
    contacted: count((x) => x.contacted),
    responded: count((x) => x.replied),
    resolved: count((x) => x.resolved),
    positive: count(positive),
    rto: rto.length,
    known,
    unknown: rto.length - known,
    median: times.length
      ? (times[Math.floor(times.length / 2)] +
          times[Math.floor((times.length - 1) / 2)]) /
        2
      : undefined,
  };
}
export function by(rows, key) {
  const groups = new Map();
  for (const row of rows) {
    const v = row[key];
    if (!groups.has(v)) groups.set(v, []);
    groups.get(v).push(row);
  }
  return [...groups]
    .map(([key, group]) => ({ key, ...metrics(group) }))
    .sort(
      (a, b) =>
        b.rto - a.rto ||
        b.n - a.n ||
        String(a.key).localeCompare(String(b.key)),
    );
}
