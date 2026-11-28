export function safeFilename(name) {
  return String(name || 'grammar-song-maker').replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_').slice(0,100);
}
export function csvText(rows) {
  const cell = value => {
    let text = String(value ?? '');
    // Excel may evaluate formulas even in quoted CSV cells.
    if (/^[\s\uFEFF]*[=+@-]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g,'""')}"`;
  };
  return '\uFEFF' + rows.map(row => row.map(cell).join(',')).join('\r\n');
}
