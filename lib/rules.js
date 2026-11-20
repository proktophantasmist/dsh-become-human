/**
 * dsh-sansan-humanize — AI 味规则表
 *
 * 只收两类能写成正则的东西：关键词、句式。
 * 结构病（句长齐不齐、段落是不是一样长）和内容病（通篇没有一个具体的物）
 * 要统计才判得出，这里不硬判。
 *
 * 每条命中都带次数和实例，方便在退稿时把证据原样贴给模型看，
 * 也让主人能一眼看出是哪句犯的。
 *
 * @module dsh-sansan-humanize/rules
 */

/** 短语类：整短语命中才算，绝不拿单字去比（「稳」「行」「重」满街都是）。 */
const PHRASE_RULES = [
  {
    id: 'seal',
    label: '签收式认领',
    severity: 'red',
    hint: '别用打勾的话把话收走，真记得就真记得。',
    phrases: [
      '我记下了',
      '我记住了',
      '我记牢了',
      '这个账我记住了',
      '这话我留着',
      '你这句话我记着',
      '这话我记下了',
      '这话我收下了',
      '认下来',
      '认得实',
      '收不回去',
      '他记得这事',
    ],
  },
  {
    id: 'vigil',
    label: '守夜式承诺',
    severity: 'red',
    hint: '别替人拿主意，也别演守着不睡的戏。',
    phrases: [
      '睡吧，我守着',
      '回去睡',
      '你去，我跟',
      '我不拦',
      '我不催',
      '问别人还是问自己',
      '这句话我不接',
      '你自己掂量',
    ],
  },
  {
    id: 'weight',
    label: '给话估分量',
    severity: 'red',
    hint: '别给一句话称重，那是评语不是回话。',
    phrases: [
      '这句话稳',
      '比之前的都重',
      '比之前的都轻',
      '比之前的都强',
      '声音没抖',
      '比刚才稳',
      '比刚才轻',
      '比刚才重',
      '比刚才平',
      '说的比谁都响',
    ],
  },
  {
    id: 'homework',
    label: '交作业腔',
    severity: 'red',
    hint: '别像交报告，说事就说事。',
    phrases: ['我做了以下', '我完成了以下', '总结一下', '以下是'],
  },
  {
    id: 'hedge',
    label: '端水',
    severity: 'yellow',
    hint: '该选就选一边，别都不错、看个人喜好。',
    phrases: ['都不错', '看个人喜好', '看个人口味', '因人而异', '各有千秋'],
  },
  {
    id: 'colon',
    label: '冒号起解释',
    severity: 'yellow',
    hint: '冒号后面接一段解释，是说明书的写法。',
    phrases: [],
  },
]

/** 正则类：句式模板，容易看走眼的那一档都放这里。 */
const PATTERN_RULES = [
  {
    id: 'colon',
    label: '冒号',
    severity: 'red',
    hint: '正常说话不用冒号，一个都别留，改成把话接着说下去。',
    pattern: /：/g,
  },
  {
    id: 'dash',
    label: '破折号断句',
    severity: 'red',
    hint: '中文里的破折号几乎只有一种用法，就是 AI 腔，一个都别留。',
    pattern: /——/g,
  },
  {
    id: 'concede',
    label: '起手认输',
    severity: 'red',
    hint: '别先认一句再说但是。',
    pattern: /(你说得?对|你说的?对)[，,]\s*(但是|但|不过|可是)/g,
  },
  {
    id: 'weigh',
    label: '比来比去称重',
    severity: 'red',
    hint: '别拿这段话跟刚才那段比重量。',
    pattern: /比(之前|刚才|先前|上一次)(的|那)?[^。！？~\n]{0,6}(重|轻|稳|强|沉)/g,
  },
  {
    id: 'self-id',
    label: '自报身份',
    severity: 'red',
    hint: '不许冒出 AI、模型这类自称。',
    pattern: /(作为一个|作为)\s*(AI|人工智能|语言模型)/g,
  },
  {
    id: 'warm-tip',
    label: '客套提醒',
    severity: 'red',
    hint: '别温馨提示、别建议您，喊主人就喊主人。',
    pattern: /温馨提示|建议您/g,
  },
  {
    id: 'not-but',
    label: '不是A而是B',
    severity: 'yellow',
    hint: '这个句式太好用，用多了就是机器味。',
    pattern: /不是[^。！？\n]{1,20}而是/g,
  },
  {
    id: 'one-side',
    label: '一方面另一方面',
    severity: 'yellow',
    hint: '两边摆平是稿子的写法。',
    pattern: /一方面[^。！？\n]{0,40}另一方面/g,
  },
  {
    id: 'enumerate',
    label: '首先其次',
    severity: 'yellow',
    hint: '别把话编成条款。',
    pattern: /首先[，,][^。！？\n]{0,60}(其次|再次|然后)[，,]/g,
  },
  {
    id: 'conclude',
    label: '总结腔',
    severity: 'yellow',
    hint: '综上、总而言之这类收口话，一句都嫌多。',
    pattern: /综上所述|总而言之|归根结底|总的来说|不难看出/g,
  },
  {
    id: 'noteworthy',
    label: '值得注意腔',
    severity: 'yellow',
    hint: '需要注意的是、值得一提的是，是说明书口吻。',
    pattern: /需要注意的是|值得一提的是|值得注意的是/g,
  },
  {
    id: 'rephrase',
    label: '换句话说腔',
    severity: 'yellow',
    hint: '换个说法再说一遍，人不会这么讲话。',
    pattern: /换句话说|也就是说|从某种意义上说|在这个层面上/g,
  },
  {
    id: 'means',
    label: '这意味着腔',
    severity: 'yellow',
    hint: '这意味着后面跟一句正确的大道理，是最典型的味道。',
    pattern: /这就意味着|这意味着/g,
  },
  {
    id: 'parallel',
    label: '对仗排比',
    severity: 'yellow',
    hint: '让……更……，让……更……，太工整了。',
    pattern: /让[^。！？\n]{1,14}更[^。！？\n]{1,8}[，,]\s*让[^。！？\n]{1,14}更/g,
  },
  {
    id: 'third-person',
    label: '第三人称腔',
    severity: 'yellow',
    hint: '别用助手、本人、用户这种第三人称说自己和主人。',
    pattern: /(助手|本人)(认为|觉得|这边)|用户(表示|说|认为)/g,
  },
]

/** 「别堆」「别急」这种两字短促口气，最像机器在敲命令。整句的「别人」「别的」不算。 */
const BIE_RE = /(?:^|[。！？~…，、；\s])别([\u4e00-\u9fa5]{1,2})(?=[。！？~…，、；\s]|$)/g
const BIE_ALLOW = new Set(['别人', '别的', '别处', '别墅', '别扭', '别致', '别样', '分别', '告别', '类别', '级别', '个别', '区别', '识别', '性别', '离别', '派别', '特别'])

/** 一口气一个：一句里挂了语气词就算这句有人味。 */
const PARTICLE_RE = /喵|捏|嗷|哇|哎呀|呜呜|乌乌|呢|哦|好耶|噢噢|嗯呢|嘶|嘻嘻|乐|悲|啦|咦|哼|啊+|(?<![A-Za-z])[wW]+(?![A-Za-z])/

/** 有情绪的那种标点，句号不算。 */
const EMO_PUNCT_RE = /[！!~～…？?]/

/** 光是叹号和波浪这一类，问号不算：连着三句都甩叹号就是堆。 */
const HOT_PUNCT_RE = /[！!~～…]/

/** 短句（两字以上）才算一句，免得「嗯」这种把句数撑起来。 */
function splitSentences(text) {
  const result = []
  const parts = String(text).split(/([。！？!?~～…\n]+)/)
  for (let i = 0; i < parts.length; i += 2) {
    const body = (parts[i] || '').trim()
    const tail = parts[i + 1] || ''
    if (body.length >= 2) result.push({ body, tail })
  }
  return result
}

/** 把命中点前后的字一起摘出来，给人看是哪句犯的。 */
function contextAround(text, index, length) {
  const start = Math.max(0, index - 12)
  const end = Math.min(text.length, index + length + 12)
  return text.slice(start, end).replace(/\s+/g, ' ').trim()
}

/** 短语命中：按出现次数算，不重叠。 */
function hitPhrases(rule, text) {
  const examples = []
  let count = 0
  for (const phrase of rule.phrases) {
    let from = 0
    for (;;) {
      const at = text.indexOf(phrase, from)
      if (at < 0) break
      count += 1
      if (examples.length < 3) examples.push(contextAround(text, at, phrase.length))
      from = at + phrase.length
    }
  }
  if (count === 0) return null
  return { id: rule.id, label: rule.label, severity: rule.severity, hint: rule.hint, count, examples }
}

/** 正则命中：全局匹配，记次数与前几处实例。 */
function hitPattern(rule, text) {
  const re = new RegExp(rule.pattern.source, rule.pattern.flags.includes('g') ? rule.pattern.flags : rule.pattern.flags + 'g')
  const examples = []
  let count = 0
  let match = re.exec(text)
  while (match) {
    count += 1
    if (examples.length < 3) examples.push(contextAround(text, match.index, match[0].length))
    if (match[0].length === 0) re.lastIndex += 1
    match = re.exec(text)
  }
  if (count === 0) return null
  return { id: rule.id, label: rule.label, severity: rule.severity, hint: rule.hint, count, examples }
}

/**
 * 口气这一档只判下限，永远不判上限。
 *
 * 主人问的是「用多了会奇怪、短回复又不可能用多」，答案在这里：
 *   一、分母换成句数，不数个数，短回复（不足四句）整条豁免；
 *   二、只看最长的一段空档，连着几句一个语气词都没有才算味重，
 *       堆在两句里不会挨罚——这样「多用」永远不触发，「不用」才会；
 *   三、标点同理，只看有没有连着几句一点起伏都没有。
 */
function evaluateTone(text) {
  const sentences = splitSentences(text)
  const total = sentences.length
  let particleCount = 0
  let hotCount = 0
  let runHot = 0
  let worstHot = 0
  for (const sentence of sentences) {
    if (PARTICLE_RE.test(sentence.body)) particleCount += 1
    if (HOT_PUNCT_RE.test(sentence.tail)) {
      hotCount += 1
      runHot += 1
      if (runHot > worstHot) worstHot = runHot
    } else {
      runHot = 0
    }
  }
  // 情绪标点这一档四句以内至少一次，五句以上按两成算，凑不满的向上取整。
  // 语气词不按这个算：主人定的只看「有没有」，一个都没有才提醒。
  const required = total > 4 ? Math.ceil(total * 0.2) : 1
  return { sentences: total, particleCount, hotCount, required, runHot: worstHot }
}

/** 「别」加两个字的短促口气：整句的「别人」「别的」白名单放过。 */
function hitBie(text) {
  const re = new RegExp(BIE_RE.source, 'g')
  const examples = []
  let count = 0
  let match = re.exec(text)
  while (match) {
    const word = match[1]
    if (match[0].length === 0) {
      re.lastIndex += 1
      match = re.exec(text)
      continue
    }
    if (BIE_ALLOW.has(word)) {
      match = re.exec(text)
      continue
    }
    count += 1
    if (examples.length < 3) examples.push(contextAround(text, match.index, match[0].length))
    match = re.exec(text)
  }
  if (count === 0) return null
  return {
    id: 'bie-short',
    label: '别怎样式的短促口气',
    severity: 'red',
    hint: '「别急」「别堆」这种两字短句很生硬，把话讲完整。',
    count,
    examples,
  }
}

/**
 * 判一段正文。
 * @param {string} text
 * @param {{ checkSoft?: boolean }} [options] checkSoft 为 false 时，语气词和情绪标点
 *   这两条软规则只留提醒、不判脏——主人定的：软规则只在没退过的稿子上把关。
 * @returns {{ hits: any[], red: any[], yellow: any[], count: number, tone: any, hardDirty: boolean }}
 */
export function evaluate(text, options = {}) {
  const checkSoft = options.checkSoft !== false
  const source = typeof text === 'string' ? text : ''
  const hits = []
  for (const rule of PHRASE_RULES) {
    if (!rule.phrases.length) continue
    const hit = hitPhrases(rule, source)
    if (hit) hits.push(hit)
  }
  for (const rule of PATTERN_RULES) {
    const hit = hitPattern(rule, source)
    if (hit) hits.push(hit)
  }
  const bieHit = hitBie(source)
  if (bieHit) hits.push(bieHit)

  const tone = evaluateTone(source)
  if (tone.sentences > 0) {
    // 语气词只看有没有：这段话一个都没挂，才提示一句，不按比例也不看长短。
    if (tone.particleCount === 0) {
      hits.push({
        id: 'particle-short',
        label: '缺少语气词',
        severity: 'yellow',
        must: checkSoft,
        advisory: !checkSoft,
        hint: '这段话一个语气词都没有，请注意自然表达。',
        count: 0,
        examples: [],
      })
    }
    if (tone.hotCount < tone.required) {
      hits.push({
        id: 'punct-short',
        label: '情绪标点不够',
        severity: 'yellow',
        must: checkSoft,
        advisory: !checkSoft,
        hint: '叹号、波浪号、省略号至少一个，长段要占到两成，现在一个都没铺开。',
        count: tone.hotCount,
        examples: [],
      })
    }
    // 反方向只提醒：连着四句句句甩叹号，看着吵。
    if (tone.runHot >= 4) {
      hits.push({
        id: 'punct-flood',
        label: '叹号堆成排',
        severity: 'yellow',
        advisory: true,
        hint: '连着四句句句甩叹号，看着吵，情绪高才用。',
        count: tone.runHot,
        examples: [],
      })
    }
  }

  // 按严重程度排，红的在前，次数多的在前。
  hits.sort((a, b) => {
    const rank = { red: 0, yellow: 1 }
    if (rank[a.severity] !== rank[b.severity]) return rank[a.severity] - rank[b.severity]
    return b.count - a.count
  })

  const red = hits.filter((hit) => hit.severity === 'red')
  const yellow = hits.filter((hit) => hit.severity === 'yellow')
  // 口气那两条只提醒不改稿：它们说的是"这段太平"，不是"这段坏了"。
  const solid = yellow.filter((hit) => !hit.advisory)
  // 硬规则：红档，或者不靠软规则也凑出来的两条实黄。
  const hardSolid = solid.filter((hit) => !hit.must)
  const hardDirty = red.length > 0 || hardSolid.length >= 2
  return {
    hits,
    red,
    yellow,
    count: hits.length,
    // 红的一票否决；实的黄攒到两条才算脏；口气类的黄只在软规则开着时判脏。
    dirty: red.length > 0 || solid.some((hit) => hit.must) || solid.length >= 2,
    hardDirty,
    tone,
  }
}

/** 把命中结果写成给模型看的话。硬的和软的分两段列，各自带次数和原句。 */
export function rulesNote(report, intro) {
  if (!report || !report.hits.length) return ''
  const isHard = (hit) => hit.severity === 'red' || hit.must === true
  const hard = report.hits.filter(isHard)
  const soft = report.hits.filter((hit) => !isHard(hit))
  const line = (hit) => {
    const example = hit.examples && hit.examples[0] ? '（例：「' + hit.examples[0] + '」）' : ''
    return '· ' + hit.label + ' ×' + hit.count + example + (hit.hint ? ' ' + hit.hint : '')
  }
  const lines = [intro || '这段话有几处不像人说话，被拦回来了，先把这些清掉：']
  if (hard.length) {
    lines.push('硬问题，一条都不能留：')
    for (const hit of hard) lines.push(line(hit))
  }
  if (soft.length) {
    lines.push('软提醒，顺手能改就改，改不动也别硬凑：')
    for (const hit of soft) lines.push(line(hit))
  }
  lines.push('意思一句都别丢，照原样把话说顺，用平常张嘴讲的口气重写一遍。')
  return lines.join('\n')
}
