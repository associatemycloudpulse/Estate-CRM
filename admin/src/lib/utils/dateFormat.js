// The company's date format (Settings > General). The default keeps the look the app always had.
export const DATE_FORMATS = [
  { value: 'DD MMM YYYY', label: '20 Nov 2026' },
  { value: 'DD/MM/YYYY', label: '20/11/2026' },
  { value: 'MM/DD/YYYY', label: '11/20/2026' },
  { value: 'YYYY-MM-DD', label: '2026-11-20' },
];

let current = 'DD MMM YYYY';

export function setDateFormat(format) {
  if (DATE_FORMATS.some((f) => f.value === format)) current = format;
}

export const getDateFormat = () => current;

const MONTHS = new Intl.DateTimeFormat('en-GB', { month: 'short' });

/** The date part (no time) of a Date, written in the company's format. */
export function datePart(date, format = current) {
  const d = String(date.getDate()).padStart(2, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const y = date.getFullYear();
  switch (format) {
    case 'DD/MM/YYYY':
      return `${d}/${m}/${y}`;
    case 'MM/DD/YYYY':
      return `${m}/${d}/${y}`;
    case 'YYYY-MM-DD':
      return `${y}-${m}-${d}`;
    default:
      return `${d} ${MONTHS.format(date)} ${y}`;
  }
}
