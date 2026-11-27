export function toCsv(rows: Record<string, string>[], columns: string[]): string {
  const escapeCell = (val: string | undefined): string => {
    let s = val ?? '';
    // Prevent spreadsheet formula injection: =, +, -, @
    if (/^[=+\-@]/.test(s)) {
      s = `'${s}`;
    }
    // Quote if contains comma, quote, or newline
    if (/[",\r\n]/.test(s)) {
      s = `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const header = columns.map(escapeCell).join(',');
  const lines = [header];

  for (const row of rows) {
    const line = columns.map((col) => escapeCell(row[col])).join(',');
    lines.push(line);
  }

  return lines.join('\r\n');
}

export function downloadText(
  filename: string,
  text: string,
  type = 'text/csv;charset=utf-8',
): void {
  if (typeof window === 'undefined') return;
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
