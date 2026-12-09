/**
 * 规则引擎：切句、编译、求值。
 *
 * 跟 `lib/rules.js` 的老判定并行存在一阵，等新引擎跟老引擎对拍过、
 * 设置页能编辑了再把调用点切过去。
 *
 * 编译不生成一个大正则：且是无序的，一句里先出现 A 还是先出现 B 都算命中，
 * 正则表达不了这个，所以编译成表达式树加若干子正则，运行时递归求值。
 *
 * @module dsh-sansan-humanize/rule-engine
 */

import { ITEM, POSITION } from './rule-model.js'

/** 句子结束标志。`.` 要后面跟着空白或就到头了才算。 */
const FLAG_CHARS = new Set(['。', '！', '？', '~', '～', '\n'])

/** 边界点：标点和空白。句子已经被切干净，句首句尾天然算边界。 */
const BOUNDARY_RE = /[\p{P}\s]/u

function isFlag(text, i) {
  const ch = text[i]
  if (FLAG_CHARS.has(ch)) return true
  if (ch !== '.') return false
  const next = text[i + 1]
  return next === undefined || next === ' ' || next === '\t' || next === '\n' || next === '\r'
}

/**
 * 切句。连续出现的结束标志按「第一个是上一句的结束、最后一个之后是下一句的开始」处理，
 * 标志串本身不进正文，收进 `tail` 里，好让标点类规则还能看见它。
 * @param {string} text
 * @returns {{ text: string, tail: string, start: number, end: number }[]}
 */
export function splitSentences(text) {
  const source = typeof text === 'string' ? text : ''
  const out = []
  const push = (from, to, tail) => {
    const raw = source.slice(from, to)
    const lead = raw.length - raw.trimStart().length
    const body = raw.trim()
    if (body) out.push({ text: body, tail: tail || '', start: from + lead, end: from + lead + body.length })
  }
  let start = 0
  let i = 0
  while (i < source.length) {
    if (!isFlag(source, i)) {
      i++
      continue
    }
    const runStart = i
    let runEnd = i
    i++
    while (i < source.length && isFlag(source, i)) {
      runEnd = i
      i++
    }
    push(start, runStart, source.slice(runStart, runEnd + 1))
    start = runEnd + 1
  }
  push(start, source.length, '')
  return out
}

export function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function wildcardBody(item) {
  if (item.max == null) return '.+'
  return '.{' + (item.min || 0) + ',' + item.max + '}'
}

/**
 * 一个词表词条编译成子正则。纯英文数字的词条套词边界，
 * 免得「w」把 sw 里的 w 也当成语气词。
 */
function wordBody(word) {
  const text = String(word)
  if (/^[A-Za-z0-9]+$/.test(text)) {
    return '(?<![A-Za-z0-9])' + escapeRegExp(text) + '(?![A-Za-z0-9])'
  }
  return escapeRegExp(text)
}

/** 把一个关键词设置编译成一条子正则。 */
function compileSetting(setting) {
  const parts = setting.items.map((item) => {
    if (item.kind === ITEM.keyword) return escapeRegExp(item.text)
    if (item.kind === ITEM.wordlist) return '(?:' + item.words.map(wordBody).join('|') + ')'
    if (item.kind === ITEM.wildcard) return wildcardBody(item)
    throw new Error('不认识的元素类型：' + item.kind)
  })
  return {
    re: new RegExp(parts.join(''), 'g'),
    direction: setting.direction,
    position: setting.position,
    headSlack: headSlackOf(setting.items),
    tailSlack: tailSlackOf(setting.items),
  }
}

function headSlackOf(items) {
  const first = items[0]
  return first && first.kind === ITEM.wildcard && first.max != null ? first.max : 0
}

function tailSlackOf(items) {
  const last = items[items.length - 1]
  return last && last.kind === ITEM.wildcard && last.max != null ? last.max : 0
}

function compileNode(node) {
  if (!node) return null
  if (node.type === 'or') return { type: 'or', children: node.children.map(compileNode) }
  if (node.type === 'and') return { type: 'and', children: node.children.map(compileNode) }
  if (node.type === 'term') return { type: 'term', setting: compileSetting(node.setting) }
  throw new Error('不认识的表达式节点：' + node.type)
}

/**
 * 预编译整张规则表。保存配置的时候调一次，运行时直接拿来求值。
 * @param {Array} rules
 */
export function compileRules(rules) {
  return (rules || []).map((rule) => {
    const out = { rule }
    if (rule.native) {
      try {
        out.native = new RegExp(rule.native.source, rule.native.flags || 'g')
      } catch (err) {
        out.nativeError = err
      }
    }
    if (rule.expr) out.expr = compileNode(rule.expr)
    return out
  })
}

function isBoundaryAt(text, index) {
  if (index < 0 || index >= text.length) return true
  return BOUNDARY_RE.test(text[index])
}

function positionOk(node, sentence, start, end) {
  const len = sentence.text.length
  const inTail = start >= len
  switch (node.position) {
    case POSITION.sentenceHead:
      return start <= node.headSlack
    case POSITION.sentenceTail:
      return inTail || len - end <= node.tailSlack
    case POSITION.boundary:
      return isBoundaryAt(sentence.text, start - 1) && isBoundaryAt(sentence.text, end)
    case POSITION.anywhere:
    default:
      return true
  }
}

function testSetting(node, sentence) {
  const probe = sentence.tail ? sentence.text + sentence.tail : sentence.text
  const re = node.re
  re.lastIndex = 0
  let found = false
  let match
  while ((match = re.exec(probe)) !== null) {
    if (positionOk(node, sentence, match.index, match.index + match[0].length)) {
      found = true
      break
    }
    if (match[0].length === 0) re.lastIndex++
  }
  return node.direction === 'exclude' ? !found : found
}

function testNode(node, sentence) {
  if (node.type === 'or') return node.children.some((child) => testNode(child, sentence))
  if (node.type === 'and') return node.children.every((child) => testNode(child, sentence))
  return testSetting(node.setting, sentence)
}

function rateOk(rate, hitCount, total) {
  if (!rate) return hitCount > 0
  if (rate.kind === 'count') {
    const min = rate.min == null ? 0 : rate.min
    const max = rate.max == null ? Number.POSITIVE_INFINITY : rate.max
    return hitCount >= min && hitCount <= max
  }
  if (!total) return false
  const min = rate.min == null ? 0 : rate.min
  const max = rate.max == null ? 100 : rate.max
  const pct = (hitCount / total) * 100
  return pct >= min && pct <= max
}

function example(text) {
  const clean = String(text).replace(/\s+/g, ' ').trim()
  return clean.length > 40 ? clean.slice(0, 40) + '…' : clean
}

/**
 * 跑一整张规则表。
 * @param {string} text 已经过 markdown 豁免处理的正文
 * @param {Array} compiled `compileRules()` 的结果
 * @param {{ attempt?: number }} [options] attempt 是这一轮改稿的第几次尝试
 * @returns {{ hits: any[], sentences: number, hardDirty: boolean, dirty: boolean }}
 */
export function evaluateRuleTable(text, compiled, options = {}) {
  const attempt = Number.isFinite(options.attempt) ? options.attempt : 0
  const sentences = splitSentences(text)
  const total = sentences.length
  const hits = []
  for (const entry of compiled) {
    const rule = entry.rule
    let hitCount = 0
    const examples = []
    if (entry.native) {
      entry.native.lastIndex = 0
      const exclude = Array.isArray(rule.native.exclude) ? rule.native.exclude : null
      let match
      while ((match = entry.native.exec(text)) !== null) {
        if (match[0].length === 0) {
          entry.native.lastIndex++
          continue
        }
        if (exclude && match[1] && exclude.includes(match[1])) continue
        hitCount++
        if (examples.length < 3) examples.push(example(text.slice(Math.max(0, match.index - 8), match.index + match[0].length + 8)))
      }
    } else if (entry.expr) {
      const excludes = Array.isArray(rule.exclude) ? rule.exclude : null
      for (const sentence of sentences) {
        if (!testNode(entry.expr, sentence)) continue
        if (excludes && excludes.some((word) => sentence.text.includes(word))) continue
        hitCount++
        if (examples.length < 3) examples.push(example(sentence.text))
      }
    }
    if (!rateOk(rule.rate, hitCount, total)) continue
    const isRed = rule.severity === 'red'
    hits.push({
      id: rule.id,
      label: rule.tag || rule.label || rule.name || rule.id,
      severity: rule.severity,
      hint: rule.hint || '',
      count: hitCount,
      examples,
      must: isRed || attempt === 0,
      advisory: !isRed && attempt > 0,
    })
  }
  hits.sort((a, b) => {
    const rank = { red: 0, yellow: 1 }
    if (rank[a.severity] !== rank[b.severity]) return rank[a.severity] - rank[b.severity]
    return b.count - a.count
  })
  const red = hits.filter((hit) => hit.severity === 'red')
  const yellow = hits.filter((hit) => hit.severity === 'yellow')
  return {
    hits,
    sentences: total,
    hardDirty: red.length > 0,
    dirty: red.length > 0 || yellow.some((hit) => !hit.advisory),
  }
}
