/**
 * 规则引擎：切句、编译、求值。
 *
 * 当前生效的判定引擎，`lib/index.js` 的调用点都走 `evaluateRuleTable()`；
 * `lib/rules.js` 里的旧判定只供对拍和测试。
 *
 * 编译不生成一个大正则：且是无序的，一句里先出现 A 还是先出现 B 都算命中，
 * 正则表达不了这个，所以编译成表达式树加若干子正则，运行时递归求值。
 *
 * @module dsh-become-human/rule-engine
 */

import { ITEM, POSITION } from './rule-model.js'

/**
 * 句子结束标志。`.` 要后面跟着空白或就到头了才算。
 * 只认全角标点、波浪号和换行，不认 ASCII 的 `!` `?` 和省略号：
 * 这几样在正文里多半出现在代码、版本号、网址这类内容里，切开会把一句劈成两半。
 * `lib/rules.js` 的 `splitSentences()` 认得更宽，那是旧判定留下的口径。
 */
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

/** 退稿说明里最多列几个词，再多就写成「等」。规则段提示词的列举上限另见 `rule-model.js` 的 `LIST_WORDS`。 */
const MAX_TERMS = 8

/** 把一条设置里的元素拼成人话：词、词表、中间隔字。 */
function itemsText(items) {
  const parts = []
  for (const item of items || []) {
    if (item.kind === ITEM.keyword) parts.push('「' + item.text + '」')
    else if (item.kind === ITEM.wordlist) {
      const words = item.words.slice(0, MAX_TERMS)
      const more = item.words.length > MAX_TERMS ? '等' : ''
      parts.push('「' + words.join('」「') + '」' + more)
    } else parts.push('（中间隔几个字）')
  }
  return parts.join(' + ')
}

/**
 * 把规则条件翻成一句人话，让模型知道该改什么。
 * 这里只描述条件，`hint` 不参与，由 `renderHitNotes()` 另外附加。
 */
export function ruleText(rule) {
  if (!rule) return ''
  if (rule.native) return '按句式 ' + rule.native.source + ' 匹配'
  const walk = (node) => {
    if (!node) return ''
    if (node.type === 'or') return node.children.map(walk).join('，或者 ')
    if (node.type === 'and') return node.children.map(walk).join('，还要 ')
    const setting = node.setting
    const text = itemsText(setting.items)
    return setting.direction === 'exclude' ? '每句都得带上' + text : '出现' + text + '这种组合'
  }
  return walk(rule.expr)
}

/** 频率、次数规则给「要求 + 现状」，不给具体句子。 */
function rateText(rate, hitCount, total) {
  if (!rate) return ''
  if (rate.kind === 'count') {
    const min = rate.min == null ? 0 : rate.min
    const max = rate.max == null ? '不限' : rate.max
    return '要求出现 ' + min + '–' + max + ' 次，现在是 ' + hitCount + ' 次'
  }
  const min = rate.min == null ? 0 : rate.min
  const max = rate.max == null ? 100 : rate.max
  return '要求 ' + min + '%–' + max + '% 的句子命中，现在是 ' + total + ' 句里 ' + hitCount + ' 句'
}

/**
 * 把命中结果写成给模型看的话：词表规则给例子，条件规则给条件，
 * 频率规则只给统计和词表，不点任何一句。每条前面标出硬规则还是软规则。
 */
export function renderHitNotes(report, intro) {
  if (!report || !report.hits.length) return ''
  const levelOf = (hit) => (hit.severity === 'red' ? '硬规则' : '软规则')
  const line = (hit) => {
    const rule = hit.rule
    const example = !rule?.rate && hit.examples && hit.examples[0] ? '你写的是「' + hit.examples[0] + '」。' : ''
    const condition = ruleText(rule)
    const stat = rateText(rule?.rate, hit.count, report.sentences)
    const parts = ['· [' + levelOf(hit) + '] ' + hit.label + '：']
    if (example) parts.push(example)
    if (condition) parts.push('规则是' + condition + '。')
    if (stat) parts.push(stat + '。')
    if (hit.hint) parts.push(hit.hint)
    return parts.join('')
  }
  const lines = [intro || '这段话有几处不像人说话，被拦回来了，先把这些清掉：']
  lines.push('硬规则＝必须修改，不改就还会被判脏退回来；软规则＝建议修改，必要时可以不改。')
  const ordered = [
    ...report.hits.filter((hit) => hit.severity === 'red'),
    ...report.hits.filter((hit) => hit.severity !== 'red'),
  ]
  for (const hit of ordered) lines.push(line(hit))
  lines.push('意思一句都别丢，照原样把话说顺，用平常张嘴讲的口气重写一遍。')
  lines.push('代码块、行内代码、表格里的内容不进出口检查，要贴示例、贴命令就放进代码块里写。')
  return lines.join('\n')
}

function rateOk(rate, hitCount, total) {
  if (!rate) return hitCount > 0
  if (rate.kind === 'count') {
    const min = rate.min == null ? 0 : rate.min
    const max = rate.max == null ? Number.POSITIVE_INFINITY : rate.max
    return hitCount >= min && hitCount <= max
  }
  // 零句时百分比没有分母，直接判不通过：空稿不该因为「一句都没命中」被判脏。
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
 * @returns {{ hits: any[], sentences: number, dirty: boolean }}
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
        // 原生正则的排除词只比对第一个捕获组：命中点在 match[1] 里才算数。
        if (exclude && match[1] && exclude.includes(match[1])) continue
        hitCount++
        if (!rule.rate && examples.length < 3) examples.push(example(text.slice(Math.max(0, match.index - 8), match.index + match[0].length + 8)))
      }
    } else if (entry.expr) {
      const excludes = Array.isArray(rule.exclude) ? rule.exclude : null
      for (const sentence of sentences) {
        if (!testNode(entry.expr, sentence)) continue
        // 表达式规则的排除词按整句包含来放过，只看 sentence.text，不含句尾标点。
        if (excludes && excludes.some((word) => sentence.text.includes(word))) continue
        hitCount++
        if (!rule.rate && examples.length < 3) examples.push(example(sentence.text))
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
      rule,
      // 硬规则每一遍都必须改；软规则只在第一遍判脏，之后退化成提醒。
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
    dirty: red.length > 0 || yellow.some((hit) => !hit.advisory),
  }
}
