const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/
const CONTROL_CHARS_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g

function neutralizeSpreadsheetFormula(value) {
  const str = String(value ?? '')
  return FORMULA_PREFIX_RE.test(str) ? `'${str}` : str
}

function escapeCsvCell(value) {
  if (value === null || value === undefined) return '""'
  const raw = typeof value === 'boolean' ? (value ? 'true' : 'false') : String(value)
  const cleaned = neutralizeSpreadsheetFormula(raw.replace(CONTROL_CHARS_RE, ''))
  return `"${cleaned.replace(/"/g, '""')}"`
}

function buildCsvContent(headers, rows) {
  const headerLine = headers.map(escapeCsvCell).join(',')
  const bodyLines = (rows || []).map((row) =>
    headers.map((_, idx) => escapeCsvCell(row[idx])).join(','),
  )
  return `\uFEFF${[headerLine, ...bodyLines].join('\r\n')}`
}

function sendCsvResponse(response, filename, headers, rows) {
  const safeName = String(filename || 'export.csv')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'export.csv'
  const finalName = safeName.toLowerCase().endsWith('.csv') ? safeName : `${safeName}.csv`
  const csv = buildCsvContent(headers, rows)
  response.setHeader('Content-Type', 'text/csv; charset=utf-8')
  response.setHeader('Content-Disposition', `attachment; filename="${finalName}"`)
  response.setHeader('X-Content-Type-Options', 'nosniff')
  return response.send(csv)
}

module.exports = {
  buildCsvContent,
  escapeCsvCell,
  neutralizeSpreadsheetFormula,
  sendCsvResponse,
}
