/** Offset (ms) of `timeZone` from UTC at the given instant. */
function offsetMs(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date);
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** Start (inclusive) and end (exclusive) of the calendar day containing `date` in `timeZone`. */
export function dayBounds(date = new Date(), timeZone = 'Asia/Kolkata') {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(date)
    .split('-')
    .map(Number);
  const [y, m, d] = parts;
  const guess = Date.UTC(y, m - 1, d);
  const start = new Date(guess - offsetMs(new Date(guess), timeZone));
  const nextGuess = Date.UTC(y, m - 1, d + 1);
  const end = new Date(nextGuess - offsetMs(new Date(nextGuess), timeZone));
  return { start, end };
}
