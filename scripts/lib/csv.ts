/**
 * Leitura de CSV sem dependências: detecta encoding (UTF-8 ou Windows-1252)
 * e separador (vírgula, ponto e vírgula ou tab), e respeita aspas (RFC 4180).
 */
import { readFileSync } from 'node:fs'

export type CsvRow = Record<string, string>

export function readCsv(path: string): { rows: CsvRow[]; encoding: string; delimiter: string } {
  const bytes = readFileSync(path)
  let encoding = 'utf-8'
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    encoding = 'windows-1252'
    text = new TextDecoder('windows-1252').decode(bytes)
  }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)

  const firstNewline = text.indexOf('\n')
  const delimiter = detectDelimiter(firstNewline === -1 ? text : text.slice(0, firstNewline))
  const records = parse(text, delimiter)
  const header = (records.shift() ?? []).map((h) => h.trim())

  const rows: CsvRow[] = []
  for (const rec of records) {
    if (rec.length === 1 && rec[0].trim() === '') continue // linha vazia
    const row: CsvRow = {}
    header.forEach((h, i) => {
      if (h) row[h] = (rec[i] ?? '').trim()
    })
    rows.push(row)
  }
  return { rows, encoding, delimiter }
}

function detectDelimiter(headerLine: string): string {
  const candidates = [',', ';', '\t']
  const counts = candidates.map((d) => headerLine.split(d).length)
  return candidates[counts.indexOf(Math.max(...counts))]
}

function parse(text: string, delimiter: string): string[][] {
  const records: string[][] = []
  let record: string[] = []
  let field = ''
  let quoted = false

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else quoted = false
      } else field += ch
    } else if (ch === '"') quoted = true
    else if (ch === delimiter) {
      record.push(field)
      field = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      record.push(field)
      records.push(record)
      record = []
      field = ''
    } else field += ch
  }
  if (field !== '' || record.length) {
    record.push(field)
    records.push(record)
  }
  return records
}
