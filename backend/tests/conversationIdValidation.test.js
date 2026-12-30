const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')

function createMockResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code
      return this
    },
    json(payload) {
      this.body = payload
      return this
    },
  }
}

function loadMessageControllerWithPoolStub() {
  const controllerPath = path.resolve(__dirname, '../src/controllers/core/message.controller.js')
  const dbPath = path.resolve(__dirname, '../src/config/db.js')
  const prevController = require.cache[controllerPath]
  const prevDb = require.cache[dbPath]

  let dbCalls = 0
  const connection = {
    async execute() {
      dbCalls += 1
      throw new Error('Unexpected SQL execute on invalid conversationId')
    },
    release() {},
  }

  require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: {
      pool: {
        async getConnection() {
          return connection
        },
        async execute() {
          dbCalls += 1
          throw new Error('Unexpected SQL execute on invalid conversationId')
        },
      },
    },
  }
  delete require.cache[controllerPath]

  const controller = require(controllerPath)

  const restore = () => {
    delete require.cache[controllerPath]
    if (prevController) require.cache[controllerPath] = prevController
    if (prevDb) require.cache[dbPath] = prevDb
    else delete require.cache[dbPath]
  }

  return {
    controller,
    getDbCalls: () => dbCalls,
    restore,
  }
}

const INVALID_IDS = ['xxxxx', '0', '-1', '1.5', '012', '1e5', '99999999999999999999999', '']
const VALID_IDS = ['1', '42', '9007199254740991']

describe('conversationId validation', () => {
  it('conversation.routes.js param middleware rejects invalid IDs with 400 and allows positive safe integers', () => {
    const routes = require('../src/routes/core/conversation.routes')
    const paramHandlers = routes.params?.conversationId || []
    assert.ok(paramHandlers.length > 0, 'Expected router.param("conversationId") handler')
    const paramHandler = paramHandlers[0]

    for (const invalidId of INVALID_IDS) {
      const response = createMockResponse()
      let nextCalled = false
      paramHandler({}, response, () => {
        nextCalled = true
      }, invalidId)

      assert.equal(nextCalled, false, `Expected ${JSON.stringify(invalidId)} to be rejected`)
      assert.equal(response.statusCode, 400)
      assert.equal(response.body?.message, 'Đường dẫn hội thoại không hợp lệ')
    }

    for (const validId of VALID_IDS) {
      const response = createMockResponse()
      let nextCalled = false
      paramHandler({}, response, () => {
        nextCalled = true
      }, validId)

      assert.equal(nextCalled, true, `Expected ${validId} to pass`)
      assert.equal(response.body, null)
    }
  })

  it('message.controller.js getMessages and createMessage return 400 without querying DB on invalid conversationId', async () => {
    const { controller, getDbCalls, restore } = loadMessageControllerWithPoolStub()

    try {
      for (const invalidId of ['xxxxx', '0', '-5', '1.5', '99999999999999999999999']) {
        const reqGet = { user: { id: 1 }, params: { conversationId: invalidId }, query: {} }
        const resGet = createMockResponse()
        await controller.getMessages(reqGet, resGet, (err) => {
          throw err
        })
        assert.equal(resGet.statusCode, 400)
        assert.equal(resGet.body?.message, 'Đường dẫn hội thoại không hợp lệ')

        const reqPost = { user: { id: 1 }, params: { conversationId: invalidId }, body: { text: 'hello' } }
        const resPost = createMockResponse()
        await controller.createMessage(reqPost, resPost, (err) => {
          throw err
        })
        assert.equal(resPost.statusCode, 400)
        assert.equal(resPost.body?.message, 'Đường dẫn hội thoại không hợp lệ')
      }

      assert.equal(getDbCalls(), 0)
    } finally {
      restore()
    }
  })
})
