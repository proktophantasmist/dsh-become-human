/**
 * 旁路改稿的离线自检：只验数据形状，不碰真模型。
 * 跑法：node .temp/test-bypass.mjs
 */
import assert from 'node:assert/strict'
import {
  pickBypassContext,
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

// 1. 只取 system 段和本轮那句话：历史里的回复、思考、工具结果一概不进。
const picked = pickBypassContext(messages)
assert.equal(picked.length, 2, 'system + 本轮 user')
assert.equal(picked[0].role, 'system')
assert.equal(picked[1].id, 'u2', '取的是最后一条 user，不是更早那条')
assert.ok(!picked.some((m) => m.role === 'assistant'), '历史回复不进来')
assert.ok(!picked.some((m) => m.role === 'tool'), '工具结果不进来')
assert.ok(!picked.some((m) => m.content?.some?.((b) => b.type === 'reasoning')), '思考块不进来')

// 1a. 提示词分段时整份带上：两条 system 都进，别只取开头一条。
const twoSystems = [
  messages[0],
  { role: 'system', content: [{ type: 'text', text: '记忆提示' }] },
  ...messages.slice(1),
]
const pickedSys = pickBypassContext(twoSystems)
assert.equal(pickedSys.length, 3, '两条 system + 本轮 user')
assert.ok(pickedSys.some((m) => m.content?.some?.((b) => b.text === '记忆提示')), '第二段 system 也要在')

// 1b. 最后一条是插件自己贴的提醒时，跳过它，取再往前主人说的那句。
const withReminder = [
  ...messages,
  { role: 'user', source: { kind: 'dsh-become-human' }, content: [{ type: 'text', text: '插件提醒' }] },
]
const picked2 = pickBypassContext(withReminder)
assert.equal(picked2.length, 2, 'system + 还是那句 user')
assert.equal(picked2[1].id, 'u2', '插件提醒不算主人说的话')

// 1c. 本轮消息带图：图剥掉，字留着。
const withImage = [
  ...messages.slice(0, -1),
  {
    role: 'user',
    id: 'u3',
    content: [
      { type: 'text', text: '看看这张' },
      { type: 'image', data: 'AAAA', mimeType: 'image/png' },
    ],
  },
]
const picked3 = pickBypassContext(withImage)
assert.equal(picked3.length, 2)
assert.equal(picked3[1].id, 'u3', '还是取最后那条 user')
assert.equal(picked3[1].content.length, 1, '只剩文字块')
assert.equal(picked3[1].content[0].type, 'text')
assert.equal(picked3[1].content[0].text, '看看这张')

// 1d. 只剩图、没有字：跳过它只带 system，不往前翻旧话。
const imageOnly = [
  ...messages.slice(0, -1),
  { role: 'user', id: 'u4', content: [{ type: 'image', data: 'AAAA', mimeType: 'image/png' }] },
]
const picked4 = pickBypassContext(imageOnly)
assert.equal(picked4.length, 1, '只剩 system，不拿旧话充数')
assert.equal(picked4[0].role, 'system')

// 1e. 带最近几轮：turns=0 只带本轮，turns=1 连上一轮的问答一起带，工具和思考不进。
const twoRounds = [
  { role: 'user', id: 'p1', content: [{ type: 'text', text: '上一轮问的' }] },
  {
    role: 'assistant',
    id: 'p1a',
    source: { kind: 'model', provider: 'deepseek', model: 'x' },
    content: [
      { type: 'reasoning', text: '盘一下' },
      { type: 'text', text: '上一轮回的' },
      { type: 'tool-call', id: 'c9', name: 'read', arguments: '{}' },
    ],
  },
  { role: 'tool', id: 't9', content: [{ type: 'tool-result', id: 'c9', content: '结果' }] },
  { role: 'user', id: 'u5', content: [{ type: 'text', text: '这一轮问的' }] },
]
const noneTurn = pickBypassContext(twoRounds, 0)
assert.equal(noneTurn.length, 1, 'turns=0 只带本轮')
assert.equal(noneTurn[0].id, 'u5')
const oneTurn = pickBypassContext(twoRounds, 1)
assert.deepEqual(oneTurn.map((m) => m.id), ['p1', 'p1a', 'u5'], '带上一轮的问答')
assert.ok(!oneTurn.some((m) => m.content.some((b) => b.type === 'reasoning')), '思考不进')
assert.ok(!oneTurn.some((m) => m.content.some((b) => b.type === 'tool-call')), '工具调用不进')
const manyTurns = pickBypassContext(twoRounds, 9)
assert.equal(manyTurns.length, 3, '要的轮数比有的多就全带上')

// 2. 拼改稿请求：system、本轮 user、插件指令，三笔；待改稿在最后一条里。
const built = buildBypassMessages(
  { messages, provider: 'deepseek', model: 'x' },
  '主人说了一句话',
  '缺少语气词',
  1,
  0,
)
assert.equal(built.length, 3, 'system + 本轮 user + 指令')
assert.equal(built[0].role, 'system')
assert.equal(built[1].role, 'user')
assert.equal(built[2].role, 'user')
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

console.log('OK 旁路改稿五组自检全过')
