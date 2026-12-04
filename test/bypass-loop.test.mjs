/**
 * 旁路改稿主循环的离线自检：mock 掉 llm.stream，只看它怎么退、怎么认。
 * 跑法：node .temp/test-bypass-loop.mjs
 */
import assert from 'node:assert/strict'
import { rewriteBypass } from '../lib/index.js'

/** 造一个能按剧本吐正文的假 ctx。 */
function fakeCtx(scripts) {
  let i = 0
  return {
    llm: {
      async *stream(request) {
        assert.deepEqual(request.tools, [], '改稿请求不能带工具')
        // 剥干净的对话里不许再有思考块和工具调用，工具结果也不许跟着。
        for (const message of request.messages) {
          assert.notEqual(message.role, 'tool', '工具结果消息要整条丢掉')
          if (!Array.isArray(message.content)) continue
          assert.ok(
            !message.content.some((block) => block.type === 'reasoning' || block.type === 'tool-call'),
            '改稿请求里不能带思考块或调用块',
          )
        }
        const script = scripts[i++] ?? { chunks: [], finish: 'stop' }
        for (const text of script.chunks) {
          yield { type: 'text-delta', index: 0, text }
        }
        yield { type: 'finish', reason: { kind: script.finish ?? 'stop' } }
      },
    },
    seen: () => i,
  }
}

const options = {
  provider: 'deepseek',
  model: 'x',
  sessionId: 's1',
  messages: [
    { role: 'system', content: [{ type: 'text', text: '系统提示' }] },
    {
      role: 'assistant',
      id: 'a0',
      source: { kind: 'model', provider: 'deepseek', model: 'x' },
      content: [
        { type: 'reasoning', text: '想过一下' },
        { type: 'tool-call', id: 'c0', name: 'read', arguments: '{}' },
      ],
    },
    { role: 'tool', id: 't0', content: [{ type: 'tool-result', id: 'c0', content: '结果' }] },
    { role: 'user', id: 'u1', content: [{ type: 'text', text: '主人问了一句' }] },
  ],
}

// 1. 第一遍脏、第二遍干净：两遍收工。
{
  const ctx = fakeCtx([
    { chunks: ['我记下了。'] },
    { chunks: ['好耶喵～三三记着呢！'] },
  ])
  const result = await rewriteBypass(ctx, options, '我记下了。', '命中签收式认领：少用「记下了」')
  assert.equal(result.ok, true)
  assert.equal(result.attempts, 2)
  assert.equal(result.forced, undefined)
  assert.ok(result.text.includes('喵'), '放出去的要是第二遍那份')
  assert.equal(ctx.seen(), 2)
}

// 2. 三遍都脏：认最后一版，标 forced。
{
  const ctx = fakeCtx([
    { chunks: ['我记下了。'] },
    { chunks: ['我记下了呢。'] },
    { chunks: ['我记下了捏。'] },
  ])
  const result = await rewriteBypass(ctx, options, '我记下了。', '命中签收式认领')
  assert.equal(result.ok, true)
  assert.equal(result.attempts, 3)
  assert.equal(result.forced, true)
  assert.equal(result.text, '我记下了捏。', '第三遍的稿子原样认')
  assert.equal(ctx.seen(), 3)
}

// 3. 第一遍就报错：一次都不放，退回原稿。
{
  const ctx = fakeCtx([{ chunks: [], finish: 'error' }])
  const result = await rewriteBypass(ctx, options, '原稿', '命中签收式认领')
  assert.equal(result.ok, false)
  assert.equal(result.attempts, 1)
  assert.equal(result.text, '原稿')
}

// 4. 模型想调工具（tool-calls 收尾）：不算改成。
{
  const ctx = fakeCtx([{ chunks: ['我去查一下'], finish: 'tool-calls' }])
  const result = await rewriteBypass(ctx, options, '原稿', '命中签收式认领')
  assert.equal(result.ok, false)
}

console.log('OK 旁路改稿主循环四组自检全过')
