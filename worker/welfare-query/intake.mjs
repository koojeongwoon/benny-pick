// Only the sync job interprets Korean deadlines. validUntil is also capped by
// source freshness, so it is a cache boundary and never a public deadline.
export function currentIntake(row, now = Date.now()/1000) {
  if (!Number.isSafeInteger(row?.validUntil) || row.validUntil <= now ||
      typeof row.period !== "string" || !row.period.trim()) return false;
  if (row.intakeBasis === "event") return row.status === "conditional";
  return (row.intakeBasis === "dated" || row.intakeBasis === "standing") && row.status === "open";
}

export function currentPolicy(row, now = Date.now()/1000) {
  if (!currentIntake(row, now)) return null;
  if (row.gov24 && !currentIntake(row.gov24, now)) {
    if (row.source === "gov24") return null;
    const {gov24, ...independent} = row;
    return independent;
  }
  return row;
}

export function currentResults(result, now = Date.now()/1000) {
  const items = Array.isArray(result.items)
    ? result.items.map(row => currentPolicy(row, now)).filter(Boolean) : [];
  const output = {...result, items};
  if (output.reply && !items.some(row => row.id === output.reply.evidenceId)) delete output.reply;
  return output;
}
