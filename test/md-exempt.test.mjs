/**
 * 出口检查的 markdown 豁免：代码块、表格、行内代码里的东西不算人话。
 *
 * 用一条「我记下了」的红规则当探针（命中就脏），这样「摘没摘掉」一眼看得出来。
 * 不用默认规则表：那里还有语气词、情绪标点两条按句算的红规则，
 * 剥完只剩几个光秃秃的短句时它们也会命中，探针就分不清是谁抓的。
 */
import { RULE_BUILDERS } from '../lib/rule-model.js'
import { compileRules, evaluateRuleTable } from '../lib/rule-engine.js'
import { stripForCheck, stripMarkdownBlocks } from '../lib/rules.js'

const DIRTY = '我记下了'

const probe = {
  id: 'probe-seal',
  tag: '探针',
  severity: 'red',
  hint: '别用打勾的话把话收走。',
  rate: null,
  expr: RULE_BUILDERS.term('include', 'anywhere', [RULE_BUILDERS.wordlist([DIRTY], '探针词')]),
  exclude: null,
}
const compiled = compileRules([probe])

const cases = []
function check(name, ok, extra = '') {
  cases.push({ name, ok })
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${extra ? '：' + extra : ''}`)
}

function dirty(text) {
  return evaluateRuleTable(stripForCheck(text), compiled).dirty
}

/* ---------- 一、围栏代码块 ---------- */

check(
  '代码块里的脏话不算',
  !dirty(['说明一下：', '```js', `// ${DIRTY}`, '```', '就这样喵~'].join('\n')),
)

check(
  '代码块外的脏话照抓',
  dirty(['说明一下：', '```js', 'const a = 1', '```', `${DIRTY}`].join('\n')),
)

check(
  '围栏没闭合就一路吞到结尾',
  !dirty(['先看这段喵~', '```js', `// ${DIRTY}`, 'const a = 1'].join('\n')),
)

check(
  '波浪号围栏也认',
  !dirty(['~~~', `# ${DIRTY}`, '~~~', '好耶~'].join('\n')),
)

check(
  '短围栏收不了长围栏',
  !dirty(['````', `// ${DIRTY}`, '```', 'const a = 1', '还没收尾呢喵~'].join('\n')),
)

check('纯代码块整篇放行', !dirty(['```', `${DIRTY}`, '```'].join('\n')))

/* ---------- 二、行内代码 ---------- */

check('行内代码里的脏话不算', !dirty(['刚把 `' + DIRTY + '` 那条删了喵~'].join('\n')))
check('行内代码外照抓', dirty('说到那句 ' + DIRTY + ' 就烦'))
check('双反引号夹一段也认', !dirty(['看到 ``' + DIRTY + '`` 这种就绕开喵~'].join('\n')))

/* ---------- 三、表格 ---------- */

check(
  '表格整块不算人话',
  !dirty(['给主人看张表：', '', '| 项 | 做法 |', '| --- | --- |', `| 认领 | ${DIRTY} |`, '', '看完了捏~'].join('\n')),
)

check(
  '表格后面的脏话照抓',
  dirty(['| 项 | 做法 |', '| --- | --- |', '| a | b |', '', DIRTY].join('\n')),
)

check(
  '光一条横杠不是表格',
  dirty([DIRTY, '', '---', '', '后面还有话'].join('\n')),
)

check(
  '单列表格也认',
  !dirty(['| 项 |', '| --- |', `| ${DIRTY} |`].join('\n')),
)

/* ---------- 四、剥完还剩什么 ---------- */

const stripped = stripMarkdownBlocks(['前言', '```', 'code', '```', '| a | b |', '| --- | --- |', '| 1 | 2 |', '尾巴'].join('\n'))
check('剥完只剩正文', stripped.trim() === '前言\n尾巴', JSON.stringify(stripped))

const failed = cases.filter((c) => !c.ok).length
console.log(failed === 0 ? '\n全部通过喵' : `\n${failed} 条没过`)
process.exit(failed === 0 ? 0 : 1)
