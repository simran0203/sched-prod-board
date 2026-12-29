// An incident's time in the viewer's zone and order (R5).
const EU = new Set(
  'AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE'.split(' '),
);

/** Day before month: always for EU regions, otherwise as the locale writes it. */
export function dayFirst(locale) {
  if (EU.has(new Intl.Locale(locale).maximize().region)) return true;
  const order = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'numeric' })
    .formatToParts(0)
    .map((p) => p.type);
  return order.indexOf('day') < order.indexOf('month');
}

/** "29/12 20:26" for Berlin, "12/29 11:26 AM" for Los Angeles. `timeZone` defaults to the viewer's own. */
export function localTime(iso, locale = navigator.language, timeZone) {
  const at = new Date(iso);
  const parts = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: '2-digit', timeZone }).formatToParts(at);
  const day = parts.find((p) => p.type === 'day').value;
  const month = parts.find((p) => p.type === 'month').value;
  const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', timeZone }).format(at);
  return `${dayFirst(locale) ? `${day}/${month}` : `${month}/${day}`} ${time}`;
}
