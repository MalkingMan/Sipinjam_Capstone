/** Prevent formula interpretation when exported cells are opened in spreadsheets. */
export function spreadsheetText(value: unknown): string {
  const text = String(value ?? '');
  return /^[\s\u0000-\u001f]*[=+\-@]/.test(text) || /^[\t\r\n]/.test(text) ? "'" + text : text;
}
