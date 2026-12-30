const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const path = require('node:path')

const backendRoot = path.resolve(__dirname, '..')

describe('realtime circular dependency guard', () => {
  it('loads realtime/socket and app without circular dependency warnings', () => {
    const stderrProbe = execFileSync(
      process.execPath,
      [
        '--trace-warnings',
        '-e',
        [
          'const warnings = []',
          "process.on('warning', (w) => warnings.push(`${w.name}: ${w.message}`))",
          "require('./src/realtime/socket')",
          "require('./src/app')",
          'process.nextTick(() => { console.log(JSON.stringify(warnings)) })',
        ].join('; '),
      ],
      {
        cwd: backendRoot,
        encoding: 'utf8',
      },
    )

    const warnings = JSON.parse(stderrProbe.trim())
    const circularWarnings = warnings.filter((msg) => /circular dependency/i.test(msg))
    assert.deepEqual(circularWarnings, [], `Unexpected circular dependency warnings: ${circularWarnings.join('\n')}`)
  })

  it('keeps emitToUsers callable from emitConversationChanged when socket is required first', () => {
    const probe = execFileSync(
      process.execPath,
      [
        '-e',
        [
          "const Module = require('module')",
          'const origLoad = Module._load',
          'Module._load = function (request) {',
          "  if (request === '../schemaReadiness.service' || request === './schemaReadiness.service') {",
          '    return { assertSchemaReady: async () => true }',
          '  }',
          '  return origLoad.apply(this, arguments)',
          '}',
          "require('./src/realtime/socket')",
          "const socketEmitters = require('./src/realtime/socketEmitters')",
          "const { emitConversationChanged } = require('./src/services/conversations/conversationMembership.service')",
          "const logger = require('./src/utils/logger')",
          'const errors = []',
          'logger.error = (...args) => errors.push(args.map(String).join(" "))',
          'const emitted = []',
          'socketEmitters.setIO({ to: (rooms) => ({ emit: (event, payload) => emitted.push({ rooms, event, payload }) }) })',
          'const fakeConn = { execute: async () => [[{ user_id: 7, public_id: "pub-7" }]] }',
          'emitConversationChanged(fakeConn, 42, 7, "message:new").then(() => {',
          '  socketEmitters.setIO(null)',
          '  console.log(JSON.stringify({ errors, emitted }))',
          '})',
        ].join('\n'),
      ],
      {
        cwd: backendRoot,
        encoding: 'utf8',
      },
    )

    const result = JSON.parse(probe.trim())
    assert.deepEqual(result.errors, [])
    assert.equal(result.emitted.length, 1)
    assert.equal(result.emitted[0].event, 'conversation:changed')
    assert.deepEqual(result.emitted[0].rooms, ['user:7'])
    assert.equal(result.emitted[0].payload.conversationId, '42')
  })
})
