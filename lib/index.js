/**
 * dsh-sansan-humanize — 输出拦截与改稿（探路版 0.1.0）
 *
 * 这一步只做一件事：证明"能在正文出去之前拿到正文"。
 *
 * 做法：
 *   挂在 llm/stream 这个瀑布外面，每一次模型调用都会经过这里。
 *   整段流先收进内存，一个字都不往外送；等流结束、把这一条的正文和
 *   元数据写进 capture/llm-capture.jsonl 之后，才把攒下的分片按原顺序
 *   一次性放出去。
 *
 * 所以看到的效果是：正文出现在屏幕上时，文件里已经有它了。
 *
 * 这一版不改、不拦、不重发。缓冲本身会让回复晚一点显示，
 * 因为要等整段生成完；这是探路版的家常便饭。
 *
 * 任何一步出错都不许拦路：记录失败就静默跳过，流照常放出去。
 *
 * @module dsh-sansan-humanize
 */

import { appendFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Cordis 插件名（插件页显示的行名）。 */
export const name = 'dsh-sansan-humanize'

/** 抓取目录与文件：放在包根 capture/ 下，.gitignore 挡着，不进仓库。 */
const CAPTURE_DIR = fileURLToPath(new URL('../capture', import.meta.url))
const CAPTURE_FILE = join(CAPTURE_DIR, 'llm-capture.jsonl')

/** 单条正文最多存这么多字，防止某条长回复把文件撑爆。 */
const MAX_TEXT = 8000

/** 启动时把目录建好；建不出来也不炸，到时候记录失败就跳过。 */
try {
  mkdirSync(CAPTURE_DIR, { recursive: true })
} catch {
  /* 目录建不出来，后面记录时再兜 */
}

/**
 * 从一条消息的 content 里抠出纯文本，结构不对就当没有。
 * @param {unknown} content
 * @returns {string}
 */
function plainText(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  const parts = []
  for (const part of content) {
    if (part && part.type === 'text' && typeof part.text === 'string') parts.push(part.text)
  }
  return parts.join('\n')
}

/**
 * 把一次调用的流整理成一条记录。
 * @param {any} options 这次请求的入参
 * @param {any[]} chunks 收下来的分片
 * @param {unknown} failure 流里抛出的错（没有就是 null）
 * @returns {object}
 */
function buildRecord(options, chunks, failure) {
  const texts = []
  const reasoning = []
  /** 块类型序列：text / reasoning / tool-call …，看这一步到底干了啥。 */
  const blockKinds = []
  let finishKind = null
  let finishDetail = null

  for (const chunk of chunks) {
    if (!chunk || typeof chunk !== 'object') continue
    if (chunk.type === 'text-delta') {
      if (typeof chunk.text === 'string') texts.push(chunk.text)
      continue
    }
    if (chunk.type === 'reasoning-delta') {
      if (typeof chunk.text === 'string') reasoning.push(chunk.text)
      continue
    }
    if (chunk.type === 'block-start') {
      blockKinds.push(chunk.blockType ?? 'unknown')
      continue
    }
    if (chunk.type === 'finish') {
      finishKind = chunk.reason?.kind ?? null
      if (chunk.reason?.failure?.message) finishDetail = String(chunk.reason.failure.message).slice(0, 300)
    }
  }

  const messages = Array.isArray(options?.messages) ? options.messages : []
  const lastUser = [...messages].reverse().find((m) => m?.role === 'user')
  let loopMarks = []
  try {
    loopMarks = Object.getOwnPropertySymbols(options ?? {}).map((s) => String(s))
  } catch {
    /* 读不到就算了 */
  }

  const text = texts.join('')

  return {
    at: new Date().toISOString(),
    sessionId: options?.sessionId ?? null,
    provider: options?.provider ?? null,
    model: options?.model ?? null,
    purpose: options?.purpose ?? null,
    messages: messages.length,
    // 请求上挂着的 symbol 标记：用来认这是不是 agent loop 自己构造的那次调用
    symbols: loopMarks,
    toolCalls: blockKinds.filter((kind) => kind === 'tool-call').length,
    blockKinds,
    finish: finishKind,
    finishDetail,
    // 正文和思考分开记：这一步要验证的是正文
    text,
    textLen: text.length,
    textClipped: text.length > MAX_TEXT,
    reasoningLen: reasoning.join('').length,
    lastUser: plainText(lastUser?.content).slice(0, 120),
    failed: failure ? String(failure?.message ?? failure).slice(0, 300) : null,
  }
}

/** 追加一条记录；写不进去就算了，绝不因为记录失败打断对话。 */
function record(options, chunks, failure) {
  try {
    const entry = buildRecord(options, chunks, failure)
    appendFileSync(CAPTURE_FILE, JSON.stringify(entry) + '\n', 'utf8')
  } catch {
    /* 记录是旁路，坏了不影响正文 */
  }
}

/**
 * 包住一次模型调用的流：先收齐，再记账，最后原样放出。
 * @param {any} options
 * @param {() => AsyncIterable<any>} next
 */
async function* capture(options, next) {
  const stream = next()
  const chunks = []
  let failure = null

  try {
    for await (const chunk of stream) chunks.push(chunk)
  } catch (error) {
    failure = error
  }

  // 先记账：文件先落地，正文后出去。
  record(options, chunks, failure)

  if (failure) throw failure

  // 原样放出，顺序、分片一个不动。
  for (const chunk of chunks) yield chunk
}

/**
 * @param {import('cordis').Context} ctx
 */
export function apply(ctx) {
  ctx.on('llm/stream', (options, next) => capture(options, next))
}
