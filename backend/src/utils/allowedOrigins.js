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

  if (process.env.NODE_ENV === 'production') {
    const prodOrigins = envOrigins.length > 0 ? envOrigins : productionDefaultOrigins.map(normalizeOrigin)
    return [...new Set(prodOrigins)]
  }

  const defaults = [...productionDefaultOrigins, ...devDefaultOrigins]
  return [...new Set([...envOrigins, ...defaults.map(normalizeOrigin)])]
}

module.exports = {
  getAllowedOrigins,
  normalizeOrigin,
}
