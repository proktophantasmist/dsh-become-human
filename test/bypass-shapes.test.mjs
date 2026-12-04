/**
 * 旁路改稿的离线自检：只验数据形状，不碰真模型。
 * 跑法：node .temp/test-bypass.mjs
 */
import assert from 'node:assert/strict'
import {
  stripForRewrite,
  buildBypassMessages,
  emitRewritten,
} from '../lib/index.js'

const messages = [
  { role: 'system', content: [{ type: 'text', text: '系统提示' }] },
  { role: 'user', id: 'u1', content: [{ type: 'text', text: '主人说了一句话' }] },
  {
    role: 'assistant',
    id: 'a1',
    source: { kind: 'model', provider: 'deepseek', model: 'x' },
    content: [
      { type: 'reasoning', text: '想了想' },
      { type: 'tool-call', id: 'c1', name: 'read', arguments: '{}' },
    ],
  },
  { role: 'tool', id: 't1', content: [{ type: 'tool-result', id: 'c1', content: '结果' }] },
  {
    role: 'assistant',
    id: 'a2',
    source: { kind: 'model', provider: 'deepseek', model: 'x' },
    content: [{ type: 'text', text: '上一句回复' }],
  },
  { role: 'user', id: 'u2', content: [{ type: 'text', text: '现在这句' }] },
]

// 1. 剥上下文：思考、工具调用、工具结果全消失，人话都留着。
const stripped = stripForRewrite(messages)
assert.equal(stripped.length, 4, 'system + 两条 user + 一条 assistant 正文')
assert.ok(!stripped.some((m) => m.role === 'tool'), '工具结果消息要整条丢掉')
assert.ok(!stripped.some((m) => m.content?.some?.((b) => b.type === 'reasoning')), '思考块要摘掉')
assert.ok(!stripped.some((m) => m.content?.some?.((b) => b.type === 'tool-call')), '调用块要摘掉')
const assistantText = stripped.find((m) => m.role === 'assistant' && m.id === 'a2')
assert.equal(assistantText.content[0].text, '上一句回复')
assert.equal(assistantText.source.provider, 'deepseek', 'assistant 的 source 要原样留着')

// 2. 拼改稿请求：最后一条是插件指令，带待改稿；历史在前。
const built = buildBypassMessages(
  { messages, provider: 'deepseek', model: 'x' },
  '主人说了一句话',
  '缺少语气词',
  1,
)
const tail = built[built.length - 1]
assert.equal(tail.role, 'user')
const tailText = tail.content[0].text
assert.ok(tailText.includes('不是主人发给你的'), '身份说明要在')
assert.ok(tailText.includes('待改的正文'), '待改稿要在')
assert.ok(tailText.includes('主人说了一句话'), '待改稿原文要在')
assert.ok(tailText.includes('缺少语气词'), '这一遍没过的地方要在')

// 3. 吐正文：一进一出一块，block-end 的 block 是权威内容，尾巴接原请求的 usage/finish。
const tailChunks = [
  { type: 'usage', inputTokens: 10, outputTokens: 5 },
  { type: 'finish', reason: { kind: 'stop' } },
]
const out = [...emitRewritten({ scope: () => (c) => c }, '改好的一句话喵', tailChunks)]
const types = out.map((c) => c.type)
assert.deepEqual(types, ['block-start', 'text-delta', 'block-end', 'usage', 'finish'])
assert.equal(out[0].blockType, 'text')
assert.equal(out[1].text, '改好的一句话喵')
assert.equal(out[2].block.type, 'text')
assert.equal(out[2].block.text, '改好的一句话喵')
assert.equal(out[4].reason.kind, 'stop')

// 4. banned[...] 的壳在吐出去之前要剥掉。
const out2 = [...emitRewritten({ scope: () => (c) => c }, 'banned[认准]这句', [])]
assert.equal(out2[1].text, '认准这句')

console.log('OK 旁路改稿四组自检全过')
