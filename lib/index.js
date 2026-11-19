/**
 * dsh-sansan-humanize — 输出拦截与改稿
 *
 * 挂在 llm/stream 瀑布上，每次模型调用都从这里过。
 *
 * 这一步做两件事：
 *   1. 探路：把每次调用的正文和元数据写进 capture/llm-capture.jsonl，方便回头查。
 *   2. 拦截：判断这次是不是"要开口跟人说的话"，是的话先把第一稿按住，
 *      在背后重新发一次请求让它重说，只有第二遍才放出去。
 *
 * 怎么认"要开口跟人说的话"：
 *   有正文块 + 没有工具调用块 + finish 是 stop。
 *   少一样都说明这是中间步骤（调工具、被打断、出错），原样放行。
 *
 * 怎么防自己套自己：
 *   重写请求的最后一条 user 消息里有一句固定的话术。入口看见这句就判定
 *   这是我自己发出去的重写，直接放行，不再拦。
 *
 * 怎么兜底：
 *   全程任何一步抛错，都把第一稿原样放出去。宁可丑，不能空。
 *
 * @module dsh-sansan-humanize
 */

import { appendFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Cordis 插件名（插件页显示的行名）。 */
export const name = 'dsh-sansan-humanize'

/**
 * 声明要用的服务。Cordis 里不声明就碰 ctx.llm 会直接抛
 * "cannot get property llm without inject"，连判断都没机会做。
 */
export const inject = ['llm']

/** 抓取目录与文件：放在包根 capture/ 下，.gitignore 挡着，不进仓库。 */
const CAPTURE_DIR = fileURLToPath(new URL('../capture', import.meta.url))
const CAPTURE_FILE = join(CAPTURE_DIR, 'llm-capture.jsonl')

/** 单条正文最多存这么多字，防止某条长回复把文件撑爆。 */
const MAX_TEXT = 8000

/** 退回时往对话里塞的话术。改这句要连 isRewriteRequest 一起想。 */
const REWRITE_MARK = '这段话掉了人设，重新拟稿。'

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

/** 取这次调用的最后一条 user 消息。 */
function lastUserMessage(options) {
  const messages = Array.isArray(options?.messages) ? options.messages : []
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i]?.role === 'user') return messages[i]
  }
  return null
}

/**
 * 这次请求是不是我自己发出去的重写。
 * 靠最后一条 user 里那句固定话术认，不依赖对象身份，复制过也认得。
 */
function isRewriteRequest(options) {
  return plainText(lastUserMessage(options)?.content).includes(REWRITE_MARK)
}

/** 把收下来的正文拼成一段纯文本。 */
function collectText(chunks) {
  const parts = []
  for (const chunk of chunks) {
    if (chunk?.type === 'text-delta' && typeof chunk.text === 'string') parts.push(chunk.text)
  }
  return parts.join('')
}

/**
 * 这次流是不是"要开口跟人说的话"。
 * 有正文 + 没工具调用 + finish 是 stop，三样齐了才算。
 */
function looksLikeFinalReply(chunks) {
  let textLen = 0
  let hasToolCall = false
  let finishKind = null

  for (const chunk of chunks) {
    if (!chunk || typeof chunk !== 'object') continue
    if (chunk.type === 'text-delta' && typeof chunk.text === 'string') {
      textLen += chunk.text.length
      continue
    }
    if (chunk.type === 'block-start' && chunk.blockType === 'tool-call') {
      hasToolCall = true
      continue
    }
    if (chunk.type === 'finish') {
      finishKind = chunk.reason?.kind ?? null
    }
  }

  return textLen > 0 && !hasToolCall && finishKind === 'stop'
}

/**
 * 造一次重写请求：原来的对话照带，后面补上第一稿和那句提示。
 * tools 拿掉，免得它接着干活；其余字段原样照抄。
 */
function buildRewriteOptions(options, firstText) {
  const messages = Array.isArray(options?.messages) ? options.messages : []
  const next = {
    ...options,
    messages: [
      ...messages,
      { role: 'assistant', content: [{ type: 'text', text: firstText }] },
      { role: 'user', content: [{ type: 'text', text: REWRITE_MARK }] },
    ],
  }
  delete next.tools
  return next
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
  const lastUser = lastUserMessage(options)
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
    // 请求上挂着的 symbol 标记：目前是空的，留着观察
    symbols: loopMarks,
    toolCalls: blockKinds.filter((kind) => kind === 'tool-call').length,
    blockKinds,
    finish: finishKind,
    finishDetail,
    // 是不是我自己发出去的改写请求
    rewrite: isRewriteRequest(options),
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
 * 在背后重新发一次请求，把它的流收齐。
 * 收不到东西就返回 null，让调用方退回第一稿。
 * @param {any} llm llm 服务实例
 * @param {any} options
 * @param {string} firstText
 * @returns {Promise<any[] | null>}
 */
async function rewriteOnce(llm, options, firstText) {
  let rewritten = null
  try {
    const stream = llm.stream(buildRewriteOptions(options, firstText))
    const chunks = []
    for await (const chunk of stream) chunks.push(chunk)
    rewritten = chunks
  } catch (error) {
    // 重写失败不细追：没拿到东西就返回 null，调用方退回第一稿。
    try {
      appendFileSync(
        join(CAPTURE_DIR, 'rewrite-errors.jsonl'),
        JSON.stringify({ at: new Date().toISOString(), message: String(error?.message ?? error).slice(0, 400) }) + '\n',
        'utf8',
      )
    } catch {
      /* 记不下就算了 */
    }
    return null
  }
  return rewritten && rewritten.length > 0 ? rewritten : null
}

/**
 * 包住一次模型调用的流。
 * 不是最终回复的，原样放行；是最终回复的，按住第一稿，换成重写的那一遍。
 * @param {import('cordis').Context} ctx
 * @param {any} options
 * @param {() => AsyncIterable<any>} next
 */
async function* intercept(ctx, options, next) {
  const chunks = []
  let failure = null

  try {
    for await (const chunk of next()) chunks.push(chunk)
  } catch (error) {
    failure = error
  }

  // 先记账：文件先落地，正文后出去。
  record(options, chunks, failure)

  if (failure) throw failure

  // 第一道门：不是要开口跟人说的话，原样放。
  if (!looksLikeFinalReply(chunks)) {
    for (const chunk of chunks) yield chunk
    return
  }

  // 第二道门：我自己发出去的重写，原样放。
  if (isRewriteRequest(options)) {
    for (const chunk of chunks) yield chunk
    return
  }

  const firstText = collectText(chunks)

  // 第三道门：正文是空的，没什么好拦的。
  if (!firstText.trim()) {
    for (const chunk of chunks) yield chunk
    return
  }

  // 该拦了。能不能发出去再问一遍：服务在不在。
  // 注意 Cordis 的 ctx.llm 是 getter，取它本身就可能抛，得包起来。
  let llm = null
  try {
    llm = ctx?.llm ?? null
  } catch {
    llm = null
  }
  if (!llm || typeof llm.stream !== 'function') {
    for (const chunk of chunks) yield chunk
    return
  }

  const rewritten = await rewriteOnce(llm, options, firstText)
  if (!rewritten) {
    // 重写没拿到东西，退回第一稿。宁可丑，不能空。
    for (const chunk of chunks) yield chunk
    return
  }

  for (const chunk of rewritten) yield chunk
}

/**
 * @param {import('cordis').Context} ctx
 */
export function apply(ctx) {
  ctx.on('llm/stream', (options, next) => intercept(ctx, options, next))
}
