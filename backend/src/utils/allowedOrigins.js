const productionDefaultOrigins = [
  'https://tduyymessage.netlify.app',
  'https://inboxsystem.netlify.app',
]

const devDefaultOrigins = [
  'http://127.0.0.1:5173',
  'http://localhost:5173',
]

function normalizeOrigin(origin) {
  return String(origin || '').trim().replace(/\/+$/, '')
}

function getAllowedOrigins() {
  const envOrigins = [
    process.env.CLIENT_ORIGIN,
    process.env.CLIENT_ORIGINS,
  ]
    .filter(Boolean)
    .flatMap((value) => value.split(','))
    .map(normalizeOrigin)
    .filter(Boolean)

  const defaults = process.env.NODE_ENV === 'production'
    ? productionDefaultOrigins
    : [...productionDefaultOrigins, ...devDefaultOrigins]

  return [...new Set([...envOrigins, ...defaults.map(normalizeOrigin)])]
}

module.exports = {
  getAllowedOrigins,
  normalizeOrigin,
}
