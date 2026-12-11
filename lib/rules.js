/**
 * dsh-become-human — 出口检查的正文预处理
 *
 * 只管两件事：
 *  · 送进规则表引擎之前，把不是人话的部分剥掉（`stripForCheck`）；
 *  · 正文发出去之前，把 `banned[...]` 转义的壳剥掉（`stripBannedEscape`）。
 *
 * 判定本身在 `rule-engine.js`：规则表、编译、评估都在那边。
 * 旧版的硬编码规则表已随 0.20.3 删除，规则全部来自 `rule-model.js` 的默认表与用户配置。
 *
 * @module dsh-become-human/rules
 */

/**
 * 引用禁用词时用的转义：必须提到这些词本身的时候写成 banned[词]。
 * 检查之前先把这整段摘掉，不然汇报「刚加了 xxx」这种正经话都发不出去。
 */
const BANNED_ESCAPE_RE = /banned\[[^\]\n]{0,40}\]/g

/** 围栏代码块的开头：三个以上反引号或波浪号，后面那一串是语言名。 */
const FENCE_OPEN_RE = /^[ \t]*(`{3,}|~{3,})(.*)$/
/** 围栏的收尾：同一种字符、至少和开头一样长，行尾不能再有别的东西。 */
const FENCE_CLOSE_RE = /^[ \t]*(`{3,}|~{3,})[ \t]*$/
/** 表格的分隔行，必须有竖线才算：| --- | :---: | 一路排下去。 */
const TABLE_DELIM_RE = /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/
/** 行内代码：一对反引号夹起来的一段，反引号数目要成对。 */
const INLINE_CODE_RE = /(`{1,2})(?!`)[\s\S]{0,200}?\1/g

/** 这一行长得像不像表格的分隔行（必须带竖线，光一条横杠是分割线不是表格）。 */
function isTableDelimiter(line) {
  if (!line.includes('|')) return false
  if (!line.includes('-')) return false
  return TABLE_DELIM_RE.test(line)
}

/**
 * 把 markdown 里「不是人话」的那些块整段摘掉再拿去审。
 *
 * 摘三种：
 *  · 围栏代码块，从开围栏那行一直摘到闭合围栏，代码里的破折号、注释、变量名都不算说话；
 *  · GFM 表格，从表头行加分隔行开始，一路摘到空行或者不带竖线的行为止；
 *  · 行内代码，一对反引号夹着的那几个字。
 *
 * 兜底规矩：围栏没闭合就一路摘到结尾。模型写到一半断掉是常事，宁可这半段漏判，
 * 也不能让一整套代码反过来把整篇稿子判脏。
 */
export function stripMarkdownBlocks(text) {
  const lines = String(text ?? '').split('\n')
  const kept = []
  let index = 0
  while (index < lines.length) {
    const line = lines[index]
    const open = line.match(FENCE_OPEN_RE)
    if (open) {
      const marker = open[1][0]
      const width = open[1].length
      index += 1
      while (index < lines.length) {
        const close = lines[index].match(FENCE_CLOSE_RE)
        if (close && close[1][0] === marker && close[1].length >= width) {
          index += 1
          break
        }
        index += 1
      }
      continue
    }
    const next = lines[index + 1]
    if (next !== undefined && line.includes('|') && isTableDelimiter(next)) {
      index += 2
      while (index < lines.length && lines[index].trim() && lines[index].includes('|')) index += 1
      continue
    }
    kept.push(line)
    index += 1
  }
  return kept.join('\n').replace(INLINE_CODE_RE, ' ')
}

/**
 * 正文真正放出去之前，把 banned[...] 的壳剥掉，人看到的只是词本身。
 * 壳两边常各站一个空格，剥完空格会挤成两个，所以连壳边的空格一起收拾，
 * 只留一个缝。
 */
export function stripBannedEscape(text) {
  return String(text).replace(/[ \t]*(banned\[[^\]\n]{0,40}\])[ \t]*/g, (whole, mark) => {
    const lead = /^[ \t]/.test(whole) ? ' ' : ''
    const trail = /[ \t]$/.test(whole) ? ' ' : ''
    return lead + mark.slice('banned['.length, -1) + trail
  })
}

/**
 * 送进规则引擎之前要做的预处理：先把 `banned[...]` 的壳摘掉，
 * 再把代码块、表格、行内代码整段摘掉，剩下的才当人话审。
 * 规则表引擎吃的是「已经剥干净」的正文，剥这一步挂在调用方。
 */
export function stripForCheck(text) {
  return stripMarkdownBlocks(String(text ?? '').replace(BANNED_ESCAPE_RE, ''))
}
