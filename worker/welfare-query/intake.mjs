// Only the sync job interprets Korean deadlines. validUntil is also capped by
// source freshness, so it is a cache boundary and never a public deadline.
export function currentIntake(row, now = Date.now()/1000) {
  if (!Number.isSafeInteger(row?.validUntil) || row.validUntil <= now ||
      typeof row.period !== "string" || !row.period.trim()) return false;
  if (row.startsAt !== undefined && (!Number.isSafeInteger(row.startsAt) || row.startsAt < 0 ||
      row.startsAt > 253402214400)) return false;
  if (row.status === "upcoming") {
    return (row.intakeBasis === "dated" || row.intakeBasis === "verify") &&
      row.startsAt > now && row.validUntil <= row.startsAt;
  }
  if (row.startsAt > now) return false;
  if (row.intakeBasis === "event" || row.intakeBasis === "verify") return row.status === "conditional";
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

// These names have an exact route in the catalogue. Keep spelling and identifiers intact.
export function noticePlatform(question) {
  const q = question.toLowerCase().replace(/\s/g, "");
  if (/(?:^|[^a-z])lh(?![a-z])|엘에이치|한국토지주택공사/.test(q)) return "lh";
  if (q.includes("온통청년")) return "youth";
  return null;
}

export function useSourceSchedule(row) {
  return row.source === "lh" || row.source === "youth" || row.status === "upcoming" ||
    row.intakeBasis === "verify" || row.gov24?.status === "upcoming" || row.gov24?.intakeBasis === "verify";
}
