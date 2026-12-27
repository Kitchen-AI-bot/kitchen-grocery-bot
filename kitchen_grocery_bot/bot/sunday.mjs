// The optional Docker fallback shares a claim with the existing Sunday trigger.
// Never retry an interrupted fill automatically.
export function sundayState(clock, prefs, started, receipt) {
  const date = new Date(clock.date+'T12:00:00Z');
  const sunday = date.getUTCDay() === 0;
  date.setUTCDate(date.getUTCDate()+8-(date.getUTCDay()||7));
  const week = date.toISOString().slice(0,10);
  const claimed = started?.week===week || receipt?.week_start===week;
  const paused = prefs.pause_week===week;
  const due = prefs.sunday_backup===true && sunday && clock.mins>=795 && clock.mins<855 && !claimed && !paused;
  return {week,claimed,paused,due,sunday};
}
