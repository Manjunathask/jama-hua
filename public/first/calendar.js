// A reminder for the phone's own calendar. The file is made here and goes nowhere else.
const clean = (text) => text.replace(/[\\;,]/g, (sign) => `\\${sign}`).replace(/\r?\n/g, "\\n");

// Calendar files allow at most 75 bytes in a line. Longer ones go on after a line break and a space.
function fold(line) {
  const parts = [];
  let part = "";
  let bytes = 0;
  for (const sign of line) {
    const size = new TextEncoder().encode(sign).length;
    if (bytes + size > 73) {
      parts.push(part);
      part = " ";
      bytes = 1;
    }
    part += sign;
    bytes += size;
  }
  return [...parts, part].join("\r\n");
}

/** The first time this day of the month comes after today. Day -1 is the last day. */
export function firstDate(day, today) {
  const [year, month, now] = today.split("-").map(Number);
  const at = (add) => {
    const last = new Date(Date.UTC(year, month + add, 0)).getUTCDate();
    const date = new Date(Date.UTC(year, month - 1 + add, day === -1 ? last : Math.min(day, last)));
    return date.toISOString().slice(0, 10);
  };
  return Number(at(0).slice(8)) > now ? at(0) : at(1);
}

function calendar({ id, start, rule, title, text }, today) {
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//First Salary//EN", "BEGIN:VEVENT",
    `UID:first-salary-${id}@firstsalary.vercel.app`, `DTSTAMP:${today.replaceAll("-", "")}T000000Z`,
    `DTSTART:${start.replaceAll("-", "")}T100000`, "DURATION:PT15M", rule,
    `SUMMARY:${clean(title)}`, `DESCRIPTION:${clean(text)}`,
    "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${clean(title)}`, "TRIGGER:PT0M", "END:VALARM",
    "END:VEVENT", "END:VCALENDAR",
  ];
  return lines.filter(Boolean).map(fold).join("\r\n") + "\r\n";
}

export function everyMonth({ title, text, day, times }, today) {
  const start = firstDate(day, today);
  return calendar({ id: `${start.replaceAll("-", "")}-${day}`, start, rule: `RRULE:FREQ=MONTHLY;BYMONTHDAY=${day};COUNT=${times}`, title, text }, today);
}

export const once = ({ title, text, date }, today) => calendar({ id: `once-${date}`, start: date, title, text }, today);
