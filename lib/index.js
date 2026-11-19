/**
 * dsh-sansan-humanize — 输出拦截与改稿
 *
 * 挂在 llm/stream 瀑布上，每次模型调用都从这里过。
 *
 * 做两件事：
 *   1. 探路：把每次调用的正文和元数据写进 capture/llm-capture.jsonl。
 *   2. 拦截：认出"要开口跟人说的话"，把第一稿按住，背后重发一次让它重说，
 *      只有第二遍才放出去。
 *
 * 怎么认"要开口跟人说的话"：
 *   有正文 + 没有工具调用 + finish 是 stop。少一样都是中间步骤，原样放行。
 *
 * 怎么防自己套自己：
 *   重写请求带一个专属 purpose 和一个 symbol 标记，入口认标记不认话，
 *   对话里谁打那句暗号都冒充不了。
 *
 * 怎么兜底：
 *   决定阶段的任何异常都退回第一稿；第一稿已经在手，永远有东西可吐。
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
const ERROR_FILE = join(CAPTURE_DIR, 'rewrite-errors.jsonl')

/** 单条正文最多存这么多字，防止某条长回复把文件撑爆。 */
const MAX_TEXT = 8000

/** 退回时挂在系统提示后面的话。只是给模型看的话，不再拿来认身份。 */
const REWRITE_MARK = [
  '你刚说出口的这段话马上要发出去，但先被拦了回来。',
  '在刚才那段话的基础上接着改：原意别动，口癖、人设、禁用词照规矩来。',
  '别把它压得太简练，句子成分别省太多，省到人家分不清谁是谁就不好了。',
  '说得口语一点，像平常张嘴讲出来的话，把这段话重新写一遍再发出去。',
  //
  '改的时候记住这几样，这是一版好稿和念说明书的区别：',
  '一，语气词要多撒，喵、捏、呢、哦、嗷、哇、哎呀，一句里挂一两个，别只用一个。',
  '二，情绪要直接写出来，高兴就说高兴，抱歉就明说抱歉，拿谁没办法也就直说，别憋着。',
  '三，适当使用感叹号、波浪号、省略号，让句子情绪有起伏，别一路平平地滑到底。',
  '注意是适当，别满屏都是标点，一堆叹号和波浪挤在一起，看着吵眼睛。',
  //
  '照着这个例子体会一下。改之前是「主人你说得挺准的，我回头看那句话，也确实能读出两种意思。」',
  '改之后是「主人你说得挺准的！三三回头看那句话，也确实能读出两种意思捏~乌乌，真是抱歉……」',
  '同样一件事，后者才像人在说话。别的情绪也一样，比如「对对！我好开心」「真拿你没办法，好吧」。',
  //
  '还有一件事要记牢：这次请求里一个工具都没有，谁也调不动。',
  '别写工具调用的格式，别写任何尖括号标签，直接写正文，写完就结束。',
].join('\n')

/**
 * 认"这是我自己发出去的重写请求"用的标记。
 * purpose 是标准字段，值从代码里来，对话里谁也冒充不了。
 */
const REWRITE_PURPOSE = 'sansan-humanize-rewrite'

/** 再挂一个 symbol 做双保险，不落进任何序列化。 */
const REWRITE_FLAG = Symbol.for('dsh-sansan-humanize.rewrite')

/** 第二遍正文末尾的记号，主人一眼看出这条被改过。 */
const REWRITE_TAIL = '\n\n（这条三三重说过一遍喵）'

/**
 * 开关：改出来的稿子里要是夹着工具调用的字面文本（尖括号加 DSML 那套），
 * 就再拦一次，换个底稿让它重写。关掉这个常量就恢复成"改一遍就用"。
 */
const RETRY_ON_TOOL_TEXT = true

/** 一次正文最多改几遍。次数到了还脏，就退回最干净的那一稿，绝不把脏稿吐出去。 */
const MAX_REWRITE_ATTEMPTS = 3

/**
 * 实验开关：改稿时不把第一稿拼回请求里，只挂系统提示。
 * 打开后模型看不到自己刚才说过什么，看它靠提示能改成什么样。
 */
const EXPERIMENT_SKIP_DRAFT = true

/** 再改一遍时，在原来那段提示后面补的话。 */
const TOOL_TEXT_RETRY_NOTE = '上一次有工具调用，这次继续按照要求重新拟稿。'

/** 认"这段正文里混进了工具调用文本"的几套长相。 */
const TOOL_TEXT_PATTERNS = [
  /<[|｜]{1,2}\s*DSML\b/i,
  /<[|｜]{1,2}/,
  /\binvoke\s+name\s*=/i,
  /\bparameter\s+name\s*=/i,
  /antml:/i,
  /<\/?(?:tool_call|function_call|tool_calls|function_calls)\b/i,
]

/** 启动时把目录建好；建不出来也不炸，到时候记录失败就跳过。 */
try {
  mkdirSync(CAPTURE_DIR, { recursive: true })
} catch {
  /* 目录建不出来，后面记录时再兜 */
}

/** 记一条错误，写不进去就算了。 */
function logError(stage, error, extra) {
  try {
    appendFileSync(
      ERROR_FILE,
      JSON.stringify({
        at: new Date().toISOString(),
        stage,
        ...extra,
        message: String(error?.message ?? error).slice(0, 400),
        stack: String(error?.stack ?? '').slice(0, 2000),
      }) + '\n',
      'utf8',
    )
  } catch {
    /* 记不下就算了 */
  }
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
 * 认 purpose 和 symbol，不认对话内容：主人自己打一遍那句暗号也不会被当成重写。
 */
function isRewriteRequest(options) {
  try {
    if (options?.[REWRITE_FLAG] === true) return true
    if (options?.purpose === REWRITE_PURPOSE) return true
  } catch {
    /* 取不到就当不是 */
  }
  return false
}

/** 这段正文里有没有工具调用的字面文本。 */
function looksLikeToolCallText(text) {
  if (typeof text !== 'string' || !text) return false
  for (const pattern of TOOL_TEXT_PATTERNS) {
    if (pattern.test(text)) return true
  }
  return false
}

/** 记一条决策日志，写到 rewrite-errors.jsonl 旁边，写不进去就算了。 */
function logDecision(stage, extra) {
  try {
    appendFileSync(
      ERROR_FILE,
      JSON.stringify({ at: new Date().toISOString(), stage, ...extra }) + '\n',
      'utf8',
    )
  } catch {
    /* 记不下就算了 */
  }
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
function buildRewriteOptions(options, firstText, note) {
  const messages = Array.isArray(options?.messages) ? options.messages : []
  const baseSystem = typeof options?.system === 'string' ? options.system : ''
  const mark = note ? REWRITE_MARK + '\n\n' + note : REWRITE_MARK
  const next = {
    ...options,
    purpose: REWRITE_PURPOSE,
    // 那句提示放进 system 里，别当 user 消息塞。
    // 塞成 user 的消息，模型会以为这话是主人说的，转头就针对这句话回话，
    // 于是第二稿满嘴"这句话我当普通消息接下了"——主人看到的就是这种鬼话。
    system: baseSystem ? baseSystem + '\n\n' + mark : mark,
    messages: EXPERIMENT_SKIP_DRAFT
      ? messages.slice()
      : [
          ...messages,
          {
            role: 'assistant',
            content: [{ type: 'text', text: firstText }],
            // 这条必须带 source：provider 转换历史消息时会读 message.source.replayState，
            // 没有 source 就当场 "Cannot read properties of undefined"。给个 model 身份即可，
            // 不带 replayState 就按普通文本走，不需要重放。
            source: { kind: 'model', provider: options?.provider, model: options?.model },
          },
        ],
  }
  delete next.tools
  // toolHistory 也得摘：工具声明是从它里面折叠出来的，
  // 只删 tools 等于没删，模型照样能调 run_code。
  delete next.toolHistory
  // 不挂回原会话：换了 sessionId，前端/会话层就不会把这次后台请求
  // 当成当前会话里的动静（否则那句提示会漏到界面上）。
  delete next.sessionId
  next[REWRITE_FLAG] = true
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

  // 诊断用：这次请求到底带了什么工具、请求对象上有哪些键
  const toolNames = []
  for (const chunk of chunks) {
    if (chunk?.type === 'tool-call-delta' && typeof chunk.name === 'string') toolNames.push(chunk.name)
  }
  let optionKeys = []
  let toolDefs = 'absent'
  try {
    optionKeys = Object.keys(options ?? {})
    const defs = options?.tools
    toolDefs = Array.isArray(defs) ? String(defs.length) : defs === undefined ? 'absent' : 'present-nonarray'
  } catch {
    /* 读不到就算了 */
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
    optionKeys,
    toolDefs,
    toolNames,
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
async function rewriteOnce(llm, options, firstText, note) {
  try {
    const chunks = []
    for await (const chunk of llm.stream(buildRewriteOptions(options, firstText, note))) {
      chunks.push(chunk)
    }
    if (chunks.length === 0) return null
    // 只有正常收尾（stop）才算重写成功。error 是它炸了，tool-calls 是它还想干活，
    // 这两种都不能当正文吐出去，更不能把工具调用带出去执行。
    const finish = [...chunks].reverse().find((chunk) => chunk?.type === 'finish')
    return finish?.reason?.kind === 'stop' ? chunks : null
  } catch (error) {
    logError('rewriteOnce', error)
    return null
  }
}

/**
 * 给重说完的那一遍正文末尾加个记号。
 * 正文分片和 block-end 里各有一份全文，两处都得补，不然前端可能只显示一份。
 * @param {any[]} chunks
 * @returns {any[]}
 */
function markRewritten(chunks) {
  const out = chunks.slice()
  for (let i = out.length - 1; i >= 0; i -= 1) {
    const chunk = out[i]
    if (chunk?.type === 'block-end' && chunk.block?.type === 'text' && typeof chunk.block.text === 'string') {
      out[i] = { ...chunk, block: { ...chunk.block, text: chunk.block.text + REWRITE_TAIL } }
      break
    }
  }
  for (let i = out.length - 1; i >= 0; i -= 1) {
    const chunk = out[i]
    if (chunk?.type === 'text-delta' && typeof chunk.text === 'string') {
      out[i] = { ...chunk, text: chunk.text + REWRITE_TAIL }
      break
    }
  }
  return out
}

/**
 * 决定这一遍要不要换。
 * 返回要吐给外面的分片数组：要么是原来那套，要么是重说完的那套。
 * @param {any} llm
 * @param {any} options
 * @param {any[]} chunks
 * @returns {Promise<any[]>}
 */
async function decide(llm, options, chunks) {
  // 第一道门：不是要开口跟人说的话，原样放。
  if (!looksLikeFinalReply(chunks)) return chunks

  // 第二道门：我自己发出去的重写，原样放。
  if (isRewriteRequest(options)) return chunks

  const firstText = collectText(chunks)

  // 第三道门：正文是空的，没什么好拦的。
  if (!firstText.trim()) return chunks

  // 拿最干净的一稿当底稿：第一稿本来就没有工具调用，从它开始。
  let cleanDraft = firstText

  for (let attempt = 1; attempt <= MAX_REWRITE_ATTEMPTS; attempt += 1) {
    const note = attempt === 1 ? '' : TOOL_TEXT_RETRY_NOTE
    const rewritten = await rewriteOnce(llm, options, cleanDraft, note)

    // 重写没拿到东西，退回手里这一稿。宁可丑，不能空。
    if (!rewritten) {
      logDecision('rewrite-empty', { attempt, sessionId: options?.sessionId ?? null })
      return attempt === 1 ? chunks : chunks
    }

    const nextText = collectText(rewritten)

    // 这一遍是干净的，就用它。
    if (!RETRY_ON_TOOL_TEXT || !looksLikeToolCallText(nextText)) return rewritten

    // 这一遍掺了工具调用的字面文本，不能就这么发出去。
    // 底稿不动，还是用上一份干净的，再让它按原来的要求重拟一次。
    logDecision('tool-text-retry', {
      attempt,
      sessionId: options?.sessionId ?? null,
      textLen: nextText.length,
    })
  }

  // 改到次数上限还是脏，退回最干净的第一稿。脏稿一个字都不放出去。
  logDecision('tool-text-giveup', { sessionId: options?.sessionId ?? null })
  return chunks
}

/**
 * 包住一次模型调用的流：先收齐，记账，再决定吐哪一套。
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

  // Cordis 的 ctx.llm 是 getter，取它本身可能抛，得包起来。
  let llm = null
  try {
    llm = ctx?.llm ?? null
  } catch (error) {
    logError('get-llm', error)
    llm = null
  }

  if (!llm || typeof llm.stream !== 'function') {
    for (const chunk of chunks) yield chunk
    return
  }

  let output = chunks
  try {
    output = await decide(llm, options, chunks)
  } catch (error) {
    logError('decide', error)
    output = chunks
  }

  for (const chunk of output) yield chunk
}

/**
 * @param {import('cordis').Context} ctx
 */
export function apply(ctx) {
  ctx.on('llm/stream', (options, next) => intercept(ctx, options, next))
}
