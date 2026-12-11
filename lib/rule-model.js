/**
 * 规则的可编辑数据模型：默认规则、校验、规整。
 *
 * 规则搬出代码常量之后就长这样，设置页直接读写这份结构，
 * 引擎按这份结构编译和求值。
 *
 * @module dsh-become-human/rule-model
 */

/** 一个关键词设置里的单个元素。 */
export const ITEM = {
  keyword: 'keyword',
  wordlist: 'wordlist',
  wildcard: 'wildcard',
}

/** 判定位置。 */
export const POSITION = {
  anywhere: 'anywhere',
  sentenceHead: 'sentenceHead',
  sentenceTail: 'sentenceTail',
  boundary: 'boundary',
}

function keyword(text) {
  return { kind: ITEM.keyword, text }
}

function wordlist(words, label) {
  return { kind: ITEM.wordlist, words, label }
}

function wildcard(min, max) {
  return { kind: ITEM.wildcard, min, max: max == null ? null : max }
}

function term(direction, position, items) {
  return { type: 'term', setting: { direction, position, items } }
}

function or2(a, b) {
  return { type: 'or', children: [a, b] }
}

/**
 * 一条规则。`tag` 不是名字，是归类：同一个 tag 的规则，生成提示词时会被摆到同一段里。
 */
function rule(id, tag, severity, hint, expr, rate, exclude) {
  return { id, tag, severity, hint, rate: rate == null ? null : rate, expr, exclude: Array.isArray(exclude) && exclude.length ? exclude : null }
}

/** 语气词表。整段一句都没挂这类词时判「缺少语气词」。 */
const PARTICLE_WORDS = ['喵', '捏', '嗷', '哇', '呜呜', '乌乌', '呢', '哦', '好耶', '噢噢', '嗯呢', '嘶', '嘻嘻', '乐', '悲', '啦', '咦', '哼', '啊', 'w']

/**
 * 情绪标点表。含问号，比旧版判定多收了一个「？」——问号也算情绪起伏，
 * 只是句尾全是问号的稿子会因此放过感情标点这一条，可按需在设置里改词表。
 */
const PUNCT_WORDS = ['~', '～', '…', '？', '?']

/**
 * 出厂默认规则。最初由 `lib/rules.js` 的规则表迁移过来，之后按新引擎调整过
 * severity 和 hint，两边已经不是逐条对应。
 * 顺序就是列表顺序，也是生成提示词时的顺序。
 */
export const DEFAULT_RULES = [
  rule('seal', '签收式认领', 'red', '不用特地强调“我记住”“我认”“我接”', term('include', 'anywhere', [
    wordlist(['我记下了', '我记住了', '我记牢了', '这个账我记住了', '这话我留着', '你这句话我记着', '这话我记下了', '这话我收下了', '认下来', '认得实', '收不回去', '他记得这事']),
  ])),
  rule('vigil', '守夜式承诺', 'red', '别替人拿主意，也别演守着不睡的戏。', term('include', 'anywhere', [
    wordlist(['睡吧，我守着', '回去睡', '你去，我跟', '我不拦', '我不催', '问别人还是问自己', '这句话我不接', '你自己掂量']),
  ])),
  rule('weight', '给话估分量', 'red', '', term('include', 'anywhere', [
    wordlist(['这句话稳', '比之前的都重', '比之前的都轻', '比之前的都强', '声音没抖', '比刚才稳', '比刚才轻', '比刚才重', '比刚才平', '说的比谁都响', '认准']),
  ])),
  rule('homework', '交作业腔', 'red', '别像交报告，说事就说事。', term('include', 'anywhere', [
    wordlist(['我做了以下', '我完成了以下', '总结一下', '以下是']),
  ])),
  rule('hedge', '端水', 'yellow', '该选就选一边，别都不错、看个人喜好。', term('include', 'anywhere', [
    wordlist(['都不错', '看个人喜好', '看个人口味', '因人而异', '各有千秋']),
  ])),
  rule('dash', '破折号断句', 'red', '破折号不会在口语里出现', term('include', 'anywhere', [
    keyword('——'),
  ])),
  rule('concede', '起手认输', 'red', '别先认一句再说但是。', term('include', 'anywhere', [
    wordlist(['你说得对', '你说对', '你说的对', '你对']),
    wordlist(['，', ','], '逗号'),
    wildcard(0, 3),
    wordlist(['但是', '但', '不过', '可是']),
  ])),
  rule('weigh', '给话估分量', 'red', '', or2(
    term('include', 'anywhere', [
      keyword('比'),
      wordlist(['之前', '刚才', '先前', '上一次'], '时间词'),
      wildcard(0, 6),
      wordlist(['重', '轻', '稳', '强', '沉'], '重量词'),
    ]),
    term('include', 'anywhere', [
      keyword('比'),
      wordlist(['之前', '刚才', '先前', '上一次'], '时间词'),
      keyword('的'),
      wildcard(0, 6),
      wordlist(['重', '轻', '稳', '强', '沉'], '重量词'),
    ]),
  )),
  rule('self-id', '自报身份', 'red', '不许冒出 AI、模型这类自称。', term('include', 'anywhere', [
    wordlist(['作为一个', '作为']),
    wildcard(0, 3),
    wordlist(['AI', '人工智能', '语言模型']),
  ])),
  rule('warm-tip', '客套提醒', 'red', '不使用温馨提示、建议您这类客套说法。', term('include', 'anywhere', [
    wordlist(['温馨提示', '建议您']),
  ])),
  rule('not-but', '不是A而是B', 'red', '不要用转折类说法', term('include', 'anywhere', [
    keyword('不是'),
    wildcard(1, 20),
    keyword('而是'),
  ])),
  rule('one-side', '一方面另一方面', 'yellow', '', term('include', 'anywhere', [
    keyword('一方面'),
    wildcard(0, 40),
    keyword('另一方面'),
  ])),
  rule('enumerate', '首先其次', 'yellow', '别把话编成条款。', term('include', 'anywhere', [
    keyword('首先'),
    wordlist(['，', ','], '逗号'),
    wildcard(0, 60),
    wordlist(['其次', '再次', '然后']),
    wordlist(['，', ','], '逗号'),
  ])),
  rule('conclude', '总结腔', 'yellow', '减少刻意总结', term('include', 'anywhere', [
    wordlist(['综上所述', '总而言之', '归根结底', '总的来说', '不难看出']),
  ])),
  rule('noteworthy', '值得注意腔', 'yellow', '需要注意的是、值得一提的是，是说明书口吻。', term('include', 'anywhere', [
    wordlist(['需要注意的是', '值得一提的是', '值得注意的是']),
  ])),
  rule('rephrase', '换句话说腔', 'yellow', '换个说法再说一遍，人不会这么讲话。', term('include', 'anywhere', [
    wordlist(['换句话说', '也就是说', '从某种意义上说', '在这个层面上']),
  ])),
  rule('means', '这意味着腔', 'yellow', '思考分析类说话方式，口语中很少这样说', term('include', 'anywhere', [
    wordlist(['这就意味着', '这意味着']),
  ])),
  rule('parallel', '对仗排比', 'yellow', '让……更……，让……更……，太工整了。', term('include', 'anywhere', [
    keyword('让'),
    wildcard(1, 14),
    keyword('更'),
    wildcard(1, 8),
    wordlist(['，', ','], '逗号'),
    wildcard(0, 3),
    keyword('让'),
    wildcard(1, 14),
    keyword('更'),
  ])),
  rule('third-person', '第三人称腔', 'yellow', '不使用助手、本人、用户这类第三人称。', or2(
    term('include', 'anywhere', [
      wordlist(['助手', '本人']),
      wordlist(['认为', '觉得', '这边']),
    ]),
    term('include', 'anywhere', [
      keyword('用户'),
      wordlist(['表示', '说', '认为']),
    ]),
  )),
  rule(
    'i-take',
    '接话式回应',
    'red',
    '不使用「我接」「我不接」这种替人接话的口气。',
    or2(
      term('include', 'anywhere', [keyword('我接')]),
      term('include', 'anywhere', [keyword('我不接')]),
    ),
    null,
    ['接住', '接受', '接着', '接到', '接电', '接手', '接续', '接管', '接盘', '接触', '接近', '接壤', '接生', '接纳', '接洽', '接班', '接吻', '接力'],
  ),
  rule(
    'bie-short',
    '别怎样式的短促口气',
    'red',
    '「别急」「别堆」这种两字短句很生硬，把话讲完整。',
    term('include', 'sentenceHead', [keyword('别'), wildcard(1, 2)]),
    null,
    ['别人', '别的', '别处', '别墅', '别扭', '别致', '别样', '分别', '告别', '类别', '级别', '个别', '区别', '识别', '性别', '离别', '派别', '特别'],
  ),
  // 频率 100% 就是「每一句都没有」，整段一句话都没挂上语气词时才命中。
  rule(
    'particle-short',
    '缺少语气词',
    'red',
    '加上语气词，说话可以更自然一点。',
    term('exclude', 'anywhere', [wordlist(PARTICLE_WORDS, '语气词')]),
    { kind: 'percent', min: 100, max: 100 },
  ),
  rule(
    'punct-short',
    '缺少情绪标点',
    'red',
    '加上情绪标点，可以更松一点。',
    term('exclude', 'anywhere', [wordlist(PUNCT_WORDS, '情绪标点')]),
    { kind: 'percent', min: 100, max: 100 },
  ),
  // seal 管词表命中，这条管「这句话…认 / 接」的句式。id 是设置页生成规则时随手取的，
  // 留在出厂默认里是为了覆盖 seal 词表盖不到的句式变体。词表的 label 传空串，
  // 生成提示词时不用它。
  rule('custom-mxh6fhql', '签收式认领', 'red', '不用特地强调“我记住”“我认”“我接”', term('include', 'anywhere', [
    wordlist(['这句话', '这个'], ''),
    wildcard(0, 3),
    wordlist(['认', '接', '收着', '不认', '不接', '不收着'], ''),
  ])),
]

const POSITIONS = new Set([POSITION.anywhere, POSITION.sentenceHead, POSITION.sentenceTail, POSITION.boundary])

/** 深拷一份默认规则，调用方改它不污染常量。 */
export function cloneDefaultRules() {
  return JSON.parse(JSON.stringify(DEFAULT_RULES))
}

/** 一个设置是不是只有通配符、没有一个词。 */
function hasWord(setting) {
  return (setting.items || []).some((item) => item.kind === ITEM.keyword || item.kind === ITEM.wordlist)
}

/**
 * 校验一条规则，返回错误文案数组，空数组就是通过。
 * 校验点见 DEV.md 的规则校验一节；那一节调整过章节号的话，以这里的实现为准。
 */
export function validateRule(rule) {
  const errors = []
  if (!rule || typeof rule !== 'object') return ['规则为空']
  if (!rule.id) errors.push('规则缺 id')
  if (rule.native) {
    if (!rule.native.source) errors.push('原生正则规则缺正则内容')
    else {
      try {
        new RegExp(rule.native.source, rule.native.flags || '')
      } catch (err) {
        errors.push('原生正则编译不过：' + err.message)
      }
    }
    return errors
  }
  const walk = (node, path) => {
    if (!node || typeof node !== 'object') {
      errors.push(path + ' 不是有效的表达式')
      return
    }
    if (node.type === 'and' || node.type === 'or') {
      if (!Array.isArray(node.children) || node.children.length < 2) errors.push(path + ' 的且或至少要两个分支')
      else node.children.forEach((child, i) => walk(child, path + '·' + (i + 1)))
      return
    }
    if (node.type !== 'term') {
      errors.push(path + ' 的节点类型不认识')
      return
    }
    const setting = node.setting || {}
    if (!POSITIONS.has(setting.position)) errors.push(path + ' 的判定位置不认识')
    if (setting.direction !== 'include' && setting.direction !== 'exclude') errors.push(path + ' 的包含方向不认识')
    const items = Array.isArray(setting.items) ? setting.items : []
    if (!items.length) {
      errors.push(path + ' 里一个元素都没有')
      return
    }
    if (!hasWord(setting)) errors.push(path + ' 里只有通配符，至少要有一个关键词或词表')
    for (const [i, item] of items.entries()) {
      if (!item || typeof item !== 'object') {
        errors.push(path + ' 第 ' + (i + 1) + ' 个元素不认识')
        continue
      }
      if (item.kind === ITEM.keyword && (typeof item.text !== 'string' || item.text.trim() === '')) {
        errors.push(path + ' 第 ' + (i + 1) + ' 个关键词是空的')
      }
      if (item.kind === ITEM.wordlist && (!Array.isArray(item.words) || !item.words.length)) errors.push(path + ' 第 ' + (i + 1) + ' 个词表是空的')
      if (item.kind === ITEM.wildcard) {
        if (typeof item.min !== 'number' || item.min < 0) errors.push(path + ' 第 ' + (i + 1) + ' 个通配符下限不对')
        if (item.max != null && (typeof item.max !== 'number' || item.max < item.min)) errors.push(path + ' 第 ' + (i + 1) + ' 个通配符上限不对')
      }
      if (![ITEM.keyword, ITEM.wordlist, ITEM.wildcard].includes(item.kind)) errors.push(path + ' 第 ' + (i + 1) + ' 个元素类型不认识')
    }
    const first = items[0]
    const last = items[items.length - 1]
    const openEnded = (item) => item && item.kind === ITEM.wildcard && item.max == null
    if (setting.position === POSITION.sentenceHead && openEnded(first)) errors.push(path + ' 仅句首时开头不能是不限字数的通配符')
    if (setting.position === POSITION.sentenceTail && openEnded(last)) errors.push(path + ' 仅句尾时末尾不能是不限字数的通配符')
    if (setting.position === POSITION.boundary) {
      if (openEnded(first)) errors.push(path + ' 边界判定时开头不能是不限字数的通配符')
      if (openEnded(last)) errors.push(path + ' 边界判定时末尾不能是不限字数的通配符')
    }
  }
  walk(rule.expr, '规则「' + (rule.tag || rule.name || rule.id) + '」')
  if (rule.exclude != null) {
    if (!Array.isArray(rule.exclude)) errors.push('排除词不是列表')
    else if (rule.exclude.some((word) => typeof word !== 'string' || !word.trim())) {
      errors.push('排除词里有空的')
    }
  }
  return errors
}

/** 整份规则表校验，返回 { ok, errors: [{ rule, errors }] }。 */
export function validateRules(rules) {
  const out = []
  if (!Array.isArray(rules)) return { ok: false, errors: [{ rule: '(全部)', errors: ['规则表不是数组'] }] }
  const seen = new Set()
  rules.forEach((rule, i) => {
    const name = (rule && (rule.tag || rule.name || rule.id)) || '第 ' + (i + 1) + ' 条'
    const errors = validateRule(rule)
    if (rule && rule.id) {
      if (seen.has(rule.id)) errors.push('id 跟前面重复了：' + rule.id)
      seen.add(rule.id)
    }
    if (errors.length) out.push({ rule: name, errors })
  })
  return { ok: out.length === 0, errors: out }
}

export const RULE_BUILDERS = { keyword, wordlist, wildcard, term }

/** 把一个表达式里的关键词和词表都抽出来，去重保序。 */
function collectWords(node, out) {
  if (!node) return out
  if (node.type === 'and' || node.type === 'or') {
    for (const child of node.children || []) collectWords(child, out)
    return out
  }
  const items = (node.setting && node.setting.items) || []
  for (const item of items) {
    if (item.kind === ITEM.keyword && item.text) out.set(item.text, true)
    else if (item.kind === ITEM.wordlist && Array.isArray(item.words)) {
      for (const word of item.words) out.set(word, true)
    }
  }
  return out
}

/**
 * 规则段固定要带上的几块：怎么读、引用写法、排版、检查范围。
 * 它们跟规则表无关，但审稿时缺了就不成样子，所以由这里统一生成，
 * 不再手写在 thoughtflow.md 的锚点外面。
 */
export const RULES_HEAD = [
  '下面每条先用一句人话说是哪种毛病，再给合格时的样子，后面括号里举几个例子。',
  '「」里的照这个样子出现就要改，举了几个是同一个毛病换着说法；「如」后面是点名该带的词，不是禁用词。',
  '省略号表示中间还隔着几个字，具体几个字不在这里重复。',
  '同一个标签下写了多条时，它们说的是同一类毛病，是分开列的几种判据，每条都要避开。',
].join('\n')

export const RULES_FOOTER = [
  '【例外】必须提到这些词本身的时候，一定要套 banned[] 写，比如要汇报「刚把 banned[认准] 加进黑名单了」，出口检查会把 banned[...] 整段摘掉再判，不会误伤。这个写法只用来引用禁用词，不许拿它来绕过正常表达。',
  '',
  '【排版】直接用 markdown 写，标题、列表、表格、加粗都认，表达清楚优先。代码、命令、配置片段一律放进代码块，别混在正文里。',
  '',
  '【检查范围】代码块、行内代码、表格里的内容不进出口检查，贴例子、贴报错、贴命令随便写；围栏外面的正文照样一条不让。',
].join('\n')

/** 单个元素（关键词 / 词表 / 通配符）的读法。 */
function readItem(item) {
  if (!item) return ''
  if (item.kind === ITEM.keyword) return item.text
  if (item.kind === ITEM.wordlist) {
    const picked = pickWords(item.words)
    return picked.words.join('、') + (picked.more ? '等' : '')
  }
  if (item.kind === ITEM.wildcard) {
    if (item.max == null) return '（任意多个字）'
    if (item.max === item.min) return '（正好 ' + item.min + ' 个字）'
    return '（任意 ' + item.min + '~' + item.max + ' 个字）'
  }
  return ''
}

/** 位置那半句：句首 / 句尾 / 句边 / 全句。 */
function whereOf(setting) {
  return setting.position === 'sentenceHead'
    ? '句首'
    : setting.position === 'sentenceTail'
      ? '句尾'
      : setting.position === 'boundary'
        ? '句边'
        : '全句'
}

/** 把 setting 里的词拆成几片，一个词表算一片。 */
function wordParts(setting) {
  return (setting.items || []).map(readItem).filter(Boolean)
}

/** 词表列举：最多列五个，拼出来超过二十个字就停止添加，后面的词不再列。 */
const LIST_WORDS = 5
const LIST_BUDGET = 20

function pickWords(words) {
  const list = (Array.isArray(words) ? words : []).filter(Boolean)
  const picked = []
  for (const word of list) {
    if (picked.length >= LIST_WORDS) break
    if (picked.length && picked.concat([word]).join('、').length > LIST_BUDGET) break
    picked.push(word)
  }
  return { words: picked, more: picked.length < list.length }
}

/** 谓词里的词面：最多列五个，超了就收成「等」。 */
function shortWords(setting) {
  const words = []
  for (const item of setting.items || []) {
    if (!item) continue
    if (item.kind === ITEM.keyword) words.push(item.text)
    else if (item.kind === ITEM.wordlist) words.push(...(Array.isArray(item.words) ? item.words : []))
    else if (item.kind === ITEM.wildcard) words.push('…')
  }
  const picked = pickWords(words)
  const body = picked.words.join('、')
  return body ? body + (picked.more ? ' 等' : '') : ''
}

/** 把一棵表达式念成一句人话：位置 + 含/不含 + 词表，组用括号包起来。 */
function readNode(node) {
  if (!node) return ''
  if (node.type === 'and' || node.type === 'or') {
    const children = Array.isArray(node.children) ? node.children : []
    const join = node.type === 'and' ? ' 且 ' : ' 或 '
    const body = children.map(readNode).filter(Boolean).join(join)
    return children.length > 1 ? '（' + body + '）' : body
  }
  const setting = node.setting || {}
  const what = setting.direction === 'exclude' ? '不含' : '含'
  return whereOf(setting) + what + '：' + wordParts(setting).join('、')
}

/** 谓词短语：这一句满足规则时是什么样，能直接接在量词后面。 */
function predicateNode(node) {
  if (!node) return ''
  if (node.type === 'and' || node.type === 'or') {
    const children = Array.isArray(node.children) ? node.children : []
    const join = node.type === 'and' ? ' 且 ' : ' 或 '
    const body = children.map(predicateNode).filter(Boolean).join(join)
    return children.length > 1 ? '（' + body + '）' : body
  }
  const setting = node.setting || {}
  const words = shortWords(setting)
  if (!words) return ''
  const where = whereOf(setting)
  const what = setting.direction === 'exclude' ? '不含' : '含'
  return (where === '全句' ? '' : where) + what + '「' + words + '」'
}

/** 一棵表达式里只有一个块时，把那个块的 setting 拿出来；组合返回 null。 */
function onlyTerm(node) {
  if (!node) return null
  if (node.type === 'and' || node.type === 'or') {
    const children = Array.isArray(node.children) ? node.children : []
    if (children.length !== 1) return null
    return onlyTerm(children[0])
  }
  return node.setting || null
}

/**
 * 频率换算成「合格时该是什么样」的量词。
 * 引擎算的是命中率：命中 = 这一句满足规则条件，判问题 = 命中数落进频率区间。
 * 所以写进提示词的永远是它的反面，而且只翻量词、不翻谓词：¬∀P = ∃¬P。
 */
function needMode(rate) {
  if (!rate) return { mode: 'every', flip: true, lo: 0, hi: 0 }
  if (rate.kind === 'count') {
    const min = rate.min == null ? 0 : rate.min
    const max = rate.max == null ? null : rate.max
    if (max == null) return { mode: 'countCap', flip: false, lo: min, hi: min }
    if (min === 0 && max === 0) return { mode: 'some', flip: false, lo: 0, hi: 0 }
    if (min === 0) return { mode: 'countFloor', flip: false, lo: 0, hi: max }
    return { mode: 'countRange', flip: false, lo: min, hi: max }
  }
  const min = rate.min == null ? 0 : rate.min
  const max = rate.max == null ? 100 : rate.max
  if (min === 100 && max === 100) return { mode: 'some', flip: true, lo: 100, hi: 100 }
  if (min === 0 && max === 0) return { mode: 'some', flip: false, lo: 0, hi: 0 }
  return { mode: 'ratio', flip: false, lo: min, hi: max }
}

/** 末尾那句：合格时这一句该长什么样。 */
function readNeed(rate, node, native) {
  const { mode, flip, lo, hi } = needMode(rate)
  const setting = node ? onlyTerm(node) : null
  const where = setting ? whereOf(setting) : '全句'
  const polar = setting && setting.direction === 'exclude' ? -1 : 1

  // 单块时谓词能反，说成「要有 / 不要有」最顺，也躲开叠了两层的否定。
  // 两种念法按强弱区分：「不要有」读作整段别出现，「要有」读作有一处就够，
  // 所以强的那头得点名：强正说「每一句都要有」，弱负说「至少一句不要有」。
  if (setting && (mode === 'every' || mode === 'some')) {
    const sign = polar * (flip ? -1 : 1)
    const head = where === '全句' ? '' : where
    if (mode === 'some') {
      if (sign > 0) return head + '要有'
      return '至少一句' + (head ? '的' + head : '') + '不要有'
    }
    if (sign < 0) return head + '不要有'
    return '每一句' + (head ? '的' + head + '都' : '都') + '要有'
  }
  const p = native ? '命中这条正则' : predicateNode(node)
  if (!p) return ''
  if (mode === 'every') return '每一句都不能' + p
  if (mode === 'some') return flip ? '不能每一句都' + p : '至少一句要' + p
  // 百分比和次数的主语是「句子」，不把谓词翻成中文短语，免得长句走样；
  // 具体是哪些词交给后面括号里的例子。
  if (mode === 'ratio') return '满足该规则的句子' + (lo === hi ? '不能正好占到 ' + lo + '%' : '不能占到 ' + lo + '~' + hi + '%')
  if (mode === 'countCap') return '满足该规则的句子' + (hi === 1 ? '一句都不能有' : '不能到 ' + hi + ' 句')
  if (mode === 'countFloor') return '满足该规则的句子要多过 ' + hi + ' 句'
  return '满足该规则的句子' + (lo === hi ? '不能正好 ' + lo + ' 句' : '不能落在 ' + lo + '~' + hi + ' 句')
}

/** 纯标点的词（逗号、顿号）在骨架里不占位置，念出来只是噪音。 */
const PUNCT_ONLY = /^[，,。、；;：:！!？?]+$/

/** 一个 term 的方向，用来决定骨架前面写「如」还是直接给句子。 */
function topDirection(node) {
  if (!node) return 'include'
  if (node.type === 'and' || node.type === 'or') {
    const child = (node.children || [])[0]
    return topDirection(child)
  }
  return node.setting && node.setting.direction === 'exclude' ? 'exclude' : 'include'
}

/**
 * 句子的形状：关键词照抄，词表取第 pick 个词当代表，通配符一律写 …，
 * 两个以上的 … 合并成一个。`或` 组的几支用「或」连起来。
 */
function skelNode(node, pick) {
  if (!node) return ''
  if (node.type === 'and' || node.type === 'or') {
    const children = Array.isArray(node.children) ? node.children : []
    const parts = children.map((child) => skelNode(child, pick)).filter(Boolean)
    if (!parts.length) return ''
    return parts.join(node.type === 'and' ? ' 且 ' : ' 或 ')
  }
  const setting = node.setting || {}
  const exclude = setting.direction === 'exclude'
  const parts = []
  for (const item of setting.items || []) {
    if (!item) continue
    if (item.kind === ITEM.keyword) {
      if (!PUNCT_ONLY.test(item.text)) parts.push(item.text)
    } else if (item.kind === ITEM.wordlist) {
      const words = (Array.isArray(item.words) ? item.words : []).filter(Boolean)
      if (!words.length) continue
      if (exclude) {
        const picked = pickWords(words)
        parts.push(picked.words.join('、') + (picked.more ? '等' : ''))
      } else {
        const readable = words.filter((word) => !PUNCT_ONLY.test(word))
        if (!readable.length) continue
        parts.push(readable[pick] || readable[0])
      }
    } else if (item.kind === ITEM.wildcard) {
      parts.push('…')
    }
  }
  return parts.join('…').replace(/…{2,}/g, '…')
}

/** 把 `或` 组的几支拆开，一个分支算一个例子。 */
function orBranches(node, out) {
  const list = out || []
  if (!node) return list
  if (node.type === 'or') {
    for (const child of Array.isArray(node.children) ? node.children : []) {
      if (child && child.type === 'or') orBranches(child, list)
      else if (child) list.push(child)
    }
    return list
  }
  list.push(node)
  return list
}

/** 例子总共只占二十个字：头一个无论如何留着，后面的挤得下才加。 */
const EXAMPLES_BUDGET = 20

function shapeExamples(expr) {
  const seen = new Set()
  const cands = []
  const push = (skel) => {
    if (!skel || seen.has(skel)) return
    seen.add(skel)
    cands.push(skel)
  }
  const branches = orBranches(expr)
  if (branches.length > 1) {
    for (const branch of branches) push(skelNode(branch, 0))
  } else {
    push(skelNode(expr, 0))
    push(skelNode(expr, 1))
    push(skelNode(expr, 2))
  }
  const out = []
  let len = 0
  for (const skel of cands) {
    const piece = '「' + skel + '」'
    if (out.length && len + piece.length > EXAMPLES_BUDGET) break
    out.push(piece)
    len += piece.length
  }
  return out
}

/** 把规则念成一句描述（不带 tag 前缀）：先说这是哪种毛病，再说合格时的样子、括号里举几个例子。 */
function readRuleBody(rule) {
  const hint = String(rule.hint || '').replace(/[。.]\s*$/, '')
  const need = readNeed(rule.rate, rule.expr, !!rule.native)
  const lead = hint ? hint + '。' : ''
  // 排除词是规则的一部分，提示词里也要让模型知道哪些句子放过
  const exWords = Array.isArray(rule.exclude) ? rule.exclude.filter((w) => String(w).trim()) : []
  const exPick = pickWords(exWords)
  const exTail = exPick.words.length
    ? '，含' + exPick.words.map((w) => '「' + w + '」').join('') + (exPick.more ? '等词' : '') + '的句子放过'
    : ''
  if (rule.native) return lead + need + exTail
  const mode = needMode(rule.rate).mode
  const counted = mode === 'ratio' || mode === 'countCap' || mode === 'countFloor' || mode === 'countRange'
  let shape = ''
  if (counted) {
    // 主语说的是「满足该规则的句子」，括号里补一句这些句子长什么样：含 / 不含哪些词
    const p = predicateNode(rule.expr)
    if (p) shape = p.charAt(0) === '（' ? p + '等' : '（' + p + '等）'
  } else {
    const exclude = topDirection(rule.expr) === 'exclude'
    const pieces = shapeExamples(rule.expr)
    // need 里已经把词面说出来了（组合、百分比、次数），就不再另挂一串例子
    if (pieces.length && need.indexOf('「') === -1) {
      shape = exclude ? '（「' + skelNode(rule.expr, 0) + '」）' : '（' + pieces.join(' ') + '等）'
    }
  }
  return lead + need + shape + exTail
}

/**
 * 把规则表生成成提示词里的一段。tag 是归类：同一个 tag 的规则摆进同一组，
 * 每组一条标题；组里只有一条规则时标题和描述写在同一行，超过一条就展开成子项，
 * 各自带自己的描述。描述一字不差的两条才去重，判据不同的都留着。
 * 形状是给人看的，不必跟正则一比一复刻；字数由 `LIST_WORDS`、`LIST_BUDGET` 和 `EXAMPLES_BUDGET` 三个常量限制。
 */
export function generateRulesPrompt(rules) {
  const list = (Array.isArray(rules) ? rules : []).filter((rule) => rule && rule.id)
  const groups = new Map()
  for (const rule of list) {
    const tag = String(rule.tag || rule.name || rule.id).trim()
    if (!groups.has(tag)) groups.set(tag, [])
    const bodies = groups.get(tag)
    const body = readRuleBody(rule)
    if (!bodies.includes(body)) bodies.push(body)
  }
  const blocks = []
  for (const [tag, bodies] of groups) {
    if (bodies.length === 1) {
      blocks.push('- **' + tag + '**：' + bodies[0])
    } else {
      blocks.push('- **' + tag + '**\n' + bodies.map((body) => '  - ' + body).join('\n'))
    }
  }
  return [RULES_HEAD, blocks.join('\n'), RULES_FOOTER].filter(Boolean).join('\n\n')
}
