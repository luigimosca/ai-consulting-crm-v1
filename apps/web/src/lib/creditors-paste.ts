/** Lettura di una tabella di creditori incollata da Google Fogli o Excel (colonne separate da tab). */


const HEADER_MAP: Array<[RegExp, string]> = [
  [/^creditore|^nome/i, 'name'],
  [/^categoria/i, 'category'],
  [/^oggi|attuale|ultimo dato \(|residuo/i, 'amountCurrent'],
  [/^alla |iniziale|partenza/i, 'amountStart'],
  [/^data/i, 'amountDate'],
  [/^stato/i, 'procedureNotes'],
  [/^perch|motivo/i, 'changeReason'],
  [/^fonte/i, 'source'],
  [/^affidabil/i, 'reliability'],
  [/^da verificare|verific/i, 'toVerify'],
  [/^privileg/i, 'privilege'],
];

/** Divide un testo incollato (colonne separate da tab, celle tra virgolette con a capo). */
export function parseTsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === '\t') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

function parseEuro(s: string): number | null {
  let t = (s || '').replace(/€|\s/g, '');
  if (!t || t === '—') return null;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  const n = parseFloat(t);
  return Number.isFinite(n) ? n : null;
}

export function rowsFromPaste(text: string): { rows: Array<Record<string, unknown>>; columns: string[]; error?: string } {
  const table = parseTsv(text);
  if (table.length < 2) return { rows: [], columns: [], error: 'Incolla la tabella con la riga dei titoli in alto' };
  const header = table[0].map((h) => {
    const hit = HEADER_MAP.find(([re]) => re.test(h.trim()));
    return hit ? hit[1] : '';
  });
  if (!header.includes('name')) return { rows: [], columns: [], error: 'Manca la colonna "Creditore" nella prima riga' };
  const rows = table.slice(1).map((cells) => {
    const r: Record<string, unknown> = {};
    header.forEach((key, i) => {
      if (!key || r[key] !== undefined) return;
      r[key] = (cells[i] || '').trim();
    });
    // Debito oggi a zero = posizione chiusa; tutto il resto resta "aperto" finché non lo cambi tu
    const current = parseEuro(String(r.amountCurrent ?? ''));
    r.state = current === 0 ? 'chiuso' : 'aperto';
    return r;
  });
  return { rows: rows.filter((r) => String(r.name || '').trim()), columns: [...new Set(header.filter(Boolean))] };
}

