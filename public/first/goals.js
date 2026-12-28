function month(date) {
  const [year, number] = date.split("-").map(Number);
  return year * 12 + number;
}

export function goal({ amount, saved, by }, today) {
  const left = amount == null || saved == null ? null : Math.max(0, amount - saved);
  const distance = by == null ? null : month(by) - month(today);
  const months = distance == null ? null : Math.max(0, distance);
  const in_time = distance == null ? null : distance >= 0;
  const a_month = in_time && left != null ? Math.round(left / Math.max(1, months)) : null;
  return { months, left, a_month, in_time };
}
