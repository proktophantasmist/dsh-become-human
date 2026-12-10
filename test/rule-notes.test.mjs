/**
 * 规则表引擎的提示词渲染：词表规则给句子，频率规则只给统计。
 *
 * 2026-12-10 主人定：退稿提示词要按规则自动生成，
 * 频率、次数类规则列规则和词表，不单列某一句，免得模型只改一句。
 */
import { DEFAULT_RULES, RULE_BUILDERS, generateRulesPrompt } from '../lib/rule-model.js'
import { compileRules, evaluateRuleTable, renderHitNotes } from '../lib/rule-engine.js'
import { stripForCheck } from '../lib/rules.js'

const compiled = compileRules(JSON.parse(JSON.stringify(DEFAULT_RULES)))

const cases = []
function check(name, ok, extra = '') {
  cases.push({ name, ok })
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${extra ? '：' + extra : ''}`)
}

function report(text, attempt = 0) {
  return evaluateRuleTable(stripForCheck(text), compiled, { attempt })
}

/* ---------- 一、词表规则点出原句 ---------- */

const sealNote = renderHitNotes(report('我记下了这句话，以后照办喵~'))
check('词表规则给出命中的原句', sealNote.includes('你写的是「我记下了这句话，以后照办喵」'))
check('词表规则列出词表', sealNote.includes('「我记下了」「我记住了」'))

/* ---------- 二、频率规则只给统计，不点句子 ---------- */

const freqText = '三三把清单列好了。这段话一个语气词都没有。'
const freqNote = renderHitNotes(report(freqText))
check('频率规则不给具体句子', !freqNote.includes('你写的是'))
check('频率规则给要求与现状', freqNote.includes('要求 100%–100% 的句子命中'))
check('频率规则列出词表', freqNote.includes('「喵」「捏」「嗷」'))
check('整段一句语气词都没有才命中', report(freqText).hits.some((hit) => hit.id === 'particle-short'))
check('挂了语气词就不再命中', !report('三三把清单列好了喵~').hits.some((hit) => hit.id === 'particle-short'))

/* ---------- 三、软规则：第一遍一条就脏，第二遍放过 ---------- */

const hedgeText = '两个都不错喵~'
check('第一遍一条软规则就判脏', report(hedgeText, 0).dirty)
check('第二遍软规则放过', !report(hedgeText, 1).dirty)
check('硬规则第二遍照样判脏', report('我记下了喵~', 1).dirty)

/* ---------- 四、Markdown 豁免 ---------- */

const fenced = ['说明一下喵~', '```js', '我记下了', '```'].join('\n')
check('代码块里的命中不算', report(fenced).hits.every((hit) => hit.id !== 'seal'))

/* ---------- 五、每条命中注明硬规则软规则 ---------- */

const mixedNote = renderHitNotes(report('我记下了这句话，两个都不错喵~'))
check('提示里有档位定义', mixedNote.includes('硬规则＝必须修改') && mixedNote.includes('软规则＝建议修改'))
check('硬规则那条带硬规则标', mixedNote.includes('[硬规则] 签收式认领'))
check('软规则那条带软规则标', mixedNote.includes('[软规则] 端水'))

/* ---------- 六、词表最多列五个，总字数不超过二十个 ---------- */

const promptText = generateRulesPrompt(DEFAULT_RULES)
check('语气词列五个，词表没列完挂「等」', promptText.includes('喵、捏、嗷、哇、呜呜等'))
check('情绪标点列满五个', promptText.includes('~、～、…、？、?」'))

const longWords = ['这是一个很长的词甲', '这是一个很长的词乙', '这是一个很长的词丙']
const longRule = {
  id: 'long-words',
  tag: '长词测试',
  severity: 'red',
  hint: '别这样写',
  rate: { kind: 'percent', min: 100, max: 100 },
  expr: RULE_BUILDERS.term('exclude', 'anywhere', [RULE_BUILDERS.wordlist(longWords, '长词')]),
  exclude: null,
}
const longText = generateRulesPrompt([longRule])
check(
  '超过二十个字就少列一个',
  longText.includes('这是一个很长的词甲、这是一个很长的词乙等') && !longText.includes('这是一个很长的词丙'),
)

/* ---------- 汇总 ---------- */

const failed = cases.filter((item) => !item.ok)
if (failed.length) {
  console.log(`\n${failed.length} 条没通过喵…`)
  process.exit(1)
}
console.log('\n全部通过喵')
