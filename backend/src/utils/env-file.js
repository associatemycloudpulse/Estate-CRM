/**
 * Sets `KEY=value` in the text of a .env file and returns the new text. An existing `KEY=` line is replaced where it is
 * (comments and every other line stay exactly as they were); a missing key is added at the end. Values with spaces,
 * quotes, `#` or `$` are wrapped in single quotes so dotenv reads them back unchanged.
 */
export function setEnvValue(text, key, value) {
  if (/[\r\n]/.test(value)) throw new Error('An .env value cannot contain a line break');
  const needsQuotes = /[\s"'#$\\`]/.test(value);
  if (needsQuotes && value.includes("'")) throw new Error("A value with a single quote cannot be stored safely in .env; choose a password without '");
  const line = `${key}=${needsQuotes ? `'${value}'` : value}`;
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const at = lines.findIndex((l) => new RegExp(`^\\s*${key}\\s*=`).test(l));
  if (at >= 0) {
    lines[at] = line;
    return lines.join(eol);
  }
  const body = text.endsWith('\n') || text === '' ? text : `${text}${eol}`;
  return `${body}${line}${eol}`;
}
