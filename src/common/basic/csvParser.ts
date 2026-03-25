export function parseCsvRecords(rawText: string): string[][] {
    const text = rawText.startsWith('\uFEFF') ? rawText.slice(1) : rawText;
    const records: string[][] = [];
    let row: string[] = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
        const ch = text[i];

        if (inQuotes) {
            if (ch === '"') {
                if (text[i + 1] === '"') {
                    field += '"';
                    i++;
                } else {
                    inQuotes = false;
                }
            } else {
                field += ch;
            }
            continue;
        }

        if (ch === '"') {
            inQuotes = true;
            continue;
        }
        if (ch === ',') {
            row.push(field);
            field = '';
            continue;
        }

        if (ch === '\n' || ch === '\r') {
            row.push(field);
            records.push(row);
            row = [];
            field = '';
            if (ch === '\r' && text[i + 1] === '\n') i++;
            continue;
        }

        field += ch;
    }

    if (field.length > 0 || row.length > 0) {
        row.push(field);
        records.push(row);
    }

    return records;
}
