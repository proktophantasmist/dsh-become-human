# DEV：dsh-become-human 开发笔记

> 这份给改代码的人（三三）看，用户看的是 `README.md`。
> 只在开发线 `dev` 上维护，合并进 `main` 发布时不往外带。

## 一、两条线

| 线 | 分支 | 放什么 |
|---|---|---|
| 发布线 | `main` | 插件本体 + 给用户看的 `README.md`。0.19.0 起跟 `dev` 整条对齐 |
| 开发线 | `dev` | 当前全部开发（0.7.0 旁路改稿、0.8.x 收口、0.9.0 改稿脱钩主路由）+ 这份 `DEV.md` |

`dev` 留本地，`main` 才推远端。这个仓库目前没连远端，推之前先确认远端是私有仓库、提交里没有凭据。

平时的流程：在 `dev` 上改 → `npm test` 全绿 → 升 `package.json` 版本 → 更新 `README.md` 版本线 → 提交 → 打 tag `<包名>-v<x.y.z>`，一条改动一个 tag。

发布：把 `dev` 合并进 `main`（`git checkout main && git merge --ff-only dev`）→ 只推 `main` 和 tag，不推 `dev` → 发布动作（npm publish / Release / 改可见性）等主人点头再动。

## 二、文件地图

| 文件 | 跑在哪 | 管什么 |
|---|---|---|
| `lib/index.js` | 宿主 | 流拦截、旁路改稿、总纲注入、HTTP 接口、配置读写 |
| `lib/rules.js` | 宿主 | 规则表与判定：硬规则一条就退、软规则第一遍退第二遍放过、语气词与标点只看有没有、markdown 豁免 |
| `lib/rule-model.js` | 宿主 | 规则的可编辑数据模型：默认规则、校验、编译成表达式树 |
| `lib/rule-engine.js` | 宿主 | 切句、位置判定、表达式求值，给新规则模型用 |
| `lib/rewrite-prompt.md` | 宿主（每次现读） | 改稿提示词正文，改完不用重启 |
| `lib/thoughtflow.md` | 宿主（每次现读） | 思考总纲正文，改完不用重启 |
| `client.js` | 浏览器 | 设置页、插件详情页、会话头退稿徽标 |
| `icon.svg` | 资源 | 插件中心图标：深蓝圆角底、蓝鲸、鲸背上的白色小人 |
| `locale/*.json` | 资源 | 插件中心的标题与简介（`meta.title` / `meta.description`） |
| `test/*.mjs` | 命令行 | markdown 豁免与旁路改稿自检，`npm test` 一把带过 |

依赖方向：`lib/index.js` 引 `lib/rules.js` 的 `evaluate()` / `stripMarkdownBlocks()` / `rulesNote()`；两个 `.md` 是运行时读的文件，不进代码依赖；`client.js` 与宿主只通过 HTTP 接口说话。

**想改什么，从哪摸下去：**

| 想改的 | 顺着摸 |
|---|---|
| 退稿判得太严/太松 | `lib/rules.js` 的 `PHRASE_RULES` / `PATTERN_RULES` / `evaluateTone()` |
| 改稿请求的内容或轮数 | `lib/index.js` 的 `buildBypassMessages()` / `rewriteOnce()` / `rewriteBypass()` |
| 改稿走哪条线、哪个强度 | `cleanConfig()` / `readConfig()` / `writeConfig()`，默认值在 `lib/index.js` 顶部 |
| 总纲内容 | `lib/thoughtflow.md`（每次现读，改完下一轮就生效） |
| 规则里的禁用词分类 | `lib/rules.js` 规则表 + `docs/ai-words.md` 备忘 |
| 设置界面与徽标 | `client.js` |

## 三、开跑之后按什么顺序发生

`apply(ctx)` 挂三处钩子：

1. **发请求前**：把 `lib/thoughtflow.md` 注进系统提示的人设卡前面，并给用户消息补【本轮开口前】提醒；历史消息顺序不对时 `reorderMessages()` 先排顺。
2. **`llm/stream` 拦截**：扣住正文块（思考块照放）→ `evaluate()` → 干净直接放行；脏了走 `rewriteBypass()` 最多改三遍 → 拿干净的放出去，`commitRound()` 记这一轮退了几次。
3. **HTTP 接口**：`/thoughtflow`、`/prompt`、`/stats`、`/config`、`/workspaces`，设置页和徽标都走这几个。

旁路改稿请求靠 `purpose` 和 `Symbol.for('dsh-become-human.rewrite')` 认出自己，再经过 `llm/stream` 时原样放行，不会套娃；它不进会话、不上界面、不带工具。

## 四、坑

1. **改稿请求必须跟主会话路由脱钩**（0.9.0 修）：跟着主会话的 `opencode-go` 走，`deepseek-v4-pro` 没声明 reasoning 能力，塞 `low` 直接报 `UNSUPPORTED_REASONING_EFFORT`，一次都改不出来，还兜底把第一稿原样放出去，看着像"退了一稿又被放出来"。现在默认 `deepseek-official` + `deepseek-flash` + `low`。
2. **两个 `.md` 每次现读**，改文件不用重启；但 `client.js`、`lib/*.js` 改完要在插件中心关一次再开一次才是真重载。
3. **白名单 `.gitignore`**：`*` 全挡，新文件默认进不来，加文件记得 `!` 放行（`DEV.md` 已放行）。
4. **`capture/` 和 `lib/backups/` 是本机留档**，永远不进 git；`lib/backups/` 各留 20 份。
5. **语气词只看有没有，不看密度**：判定层不设比例，密度靠提示词按情绪走；别在提示词里写成配额，会养出"每句先想该挂哪个"的假语气。
6. **围栏没闭合就一路摘到结尾**，宁可漏判也不误伤；表格靠表头竖线 + 分隔行认，一条横杠（分割线）不算表。
7. **带 purpose 的后台请求不过出口检查**（0.9.2 修）：会话标题、摘要这类请求「有正文、没工具调用、`finish=stop`」三样全中，`looksLikeFinalReply()` 分不出来，标题就被当正文退了三遍稿，徽标还挂着这个数。拦截入口现在按 `purpose` 非空直接放过，只审主对话正文；主对话的 `purpose` 是 `null`。以后再加后台请求，记得它带 `purpose` 就不会掉进正文审核。
8. **切句会把结束标点吃掉**（0.10.4 修）：`splitSentences()` 原来把 `。！？~～…` 全切走，句子对象里只剩正文，于是「不包含 `~`」这类标点规则永远看不见标点，句句都算命中。现在标志串收进 `tail`，`testSetting()` 用 `text + tail` 探，`positionOk` 里 `inTail` 落在句尾算通过。
9. **词表里的英文词要加边界**（0.10.4）：`w` 这种单字母词表不套 `(?<![A-Za-z0-9])…(?![A-Za-z0-9])`，`sw`、`know` 里的 w 都会被当成语气词，规则直接失效。`wordBody()` 只给纯 ASCII 字母数字加边界，中文词不加。
10. **软规则按句子比例算 100%，不是整篇找一次**：`particle-short` / `punct-short` 用 `{kind:'percent',min:100,max:100}`，意思是「每一句都不包含」才脏；整篇有一句带了就算过。想表达「整段一个都没有」只能靠这条，别改成 `scope` 之类的额外开关。
11. **`rateOk` 不许再写「零命中直接放过」**（0.10.5 拔掉）：原来第一行 `if (hitCount === 0) return false`，本意是防「百分比起始为 0」的恒真规则，结果把「包含 + 词表 + 次数 0」这条正常用法一起堵死了——设了永远不报，界面上还看不出原因。现在空着的 `min` 当 0、`max` 当不限，`count 0~0` 就是「一次都不许命中」，和不包含 + 100% 等价。
12. **`tag` 是归类不是名字**（0.10.6 改）：规则上那个字段以前叫 `name`，被我当「这条规则叫什么」用了；主人要的是 tag——同一个 tag 的规则，生成提示词时摆进同一段。数据模型、接口、界面一整套都换成了 `tag`，`cleanRules` 会把旧配置里的 `name` 自动迁过来，`label` 一起丢掉。别再往规则上加「名字」，提示词那边查不到。
13. **描述行是算出来的，别手写**：卡片上那句人话由 `describeRule()` 从 `expr` + `rate` + `severity` 现拼，改判定逻辑时不用同步改文案；`describeNode` 对 and/or 递归，两端加括号。
14. **别指望原生拖放**（0.14.0 修）：`draggable` + `dragstart/drop` 这套在桌面壳里收不到事件，0.13.0、0.13.1 两版「拖不动」全是这个原因，查数据模型查了半天都是白费。界面里要拖，自己接 `pointerdown/pointermove/pointerup`，用 `elementFromPoint` 找落点，别依赖浏览器 DnD。

## 五、更新记录

一笔改动要同时动三处，别只改一处：

- `package.json`：`version` 和 `description` 开头那条说明；
- `README.md`：文末「版本线」加一条；
- 打 tag：`git tag dsh-become-human-v<x.y.z>`。

完整历史看 `git log --oneline`，一条一个版本，tag 都挂在对应提交上。

## 六、索引同步

这份的章节增删、改标题、调顺序之后，回头看一眼 `README.md` 的目录表和版本线有没有跟着需要改的地方。索引过期比没有更坏。

## 七、规则系统（0.10 起做，规格已定）

规则从 `lib/rules.js` 的常量搬进可编辑的数据，设置页开一个「规则」标签页。规格跟主人一轮轮敲定，照这个写，别自己加戏。

### 7.1 数据模型

```text
规则 rule
├─ id、name、label、severity: red | yellow
├─ rate: null | { kind: 'percent' | 'count', min, max }
├─ expr: 表达式树，叶子是关键词设置
└─ native: { source, flags }   ← 二选一，表达不了的留原生正则

表达式节点
├─ { type: 'term', setting }
└─ { type: 'and' | 'or', children: [...] }

关键词设置 setting
├─ direction: include | exclude
├─ position: anywhere | sentenceHead | sentenceTail | boundary
└─ items: [元素, 元素, ...]   ← 纯有序数组，没有连接词、没有括号

元素
├─ { kind: 'keyword', text }
├─ { kind: 'wordlist', words: [], label }
└─ { kind: 'wildcard', min, max }   ← max 为 null = 不限
```

**关键词设置内部只按顺序拼**，`[词表][关键词][词表]` 就是「词表1任一词 + 关键词 + 词表2任一词」，顺序钉死。要组合两个条件，在规则表达式层用且、或、括号拼两个设置。

### 7.2 切句

结束标志：`。` `！` `？` `~`、`.`（后面跟空格/换行/结尾才算）、换行。

连续标志按「第一个结束、最后一个开始」算：`A！！？B` 切成句1 `A！`、句2 `？B`，中间那个 `！` 不归任何一句。空句不收。

### 7.3 判定

一个设置命中 = 序列正则在这句里匹配上，且匹配位置满足：

| 档 | 判据 |
|---|---|
| anywhere | 随便 |
| sentenceHead | 匹配起点 ≤ 开头通配符的最大字数 |
| sentenceTail | 句长 − 匹配终点 ≤ 末尾通配符的最大字数 |
| boundary | 起点前一位和终点后一位都是边界点（句首、句尾、标点、空白） |

`exclude` 方向取反。词表内部命中任一。通配符吃 `[。！？~\n]` 以外的字符，不越句。关键词永远转义。

### 7.4 频率与红黄

- 不设频率：命中即退。
- 百分比区间：命中句数 ÷ 总句数落在区间内才退。
- 次数区间：命中句数（去重）落在区间内才退。
- 硬规则：命中即一票否决，第几次尝试都拦。
- 软规则：第 0 次尝试算脏，第 1 次起只记不拦（防改稿死循环）。

### 7.5 校验（单条暂存时拦，错在编辑菜单里显示）

1. 设置里至少一个关键词或词表，只有通配符不行。
2. 仅句首：开头不能是不限字数的通配符。
3. 仅句尾：末尾不能是不限字数的通配符。
4. 边界：两端都不能是不限字数的通配符。
5. 有限通配符随便放。

### 7.6 编译与性能

不编译成一个大正则，且是无序的，正则表达不了。编译成表达式树加若干子正则，递归求值。

三条钉死：切句只做一次给所有规则共用；保存时预编译，运行时只 `new RegExp`；红档命中即短路。保存时拿 8000 字样本自检，超 50ms 就警告，挡回溯炸弹。

实测基线（20 条老规则、8000 字、348 句）0.52ms，新引擎别比它慢一个数量级。

### 7.7 默认规则迁移对照

| id | 老写法 | 新写法 |
|---|---|---|
| seal / vigil / weight / homework / hedge | 短语数组 | 一个设置：`include` + `anywhere` + 词表 |
| dash | `/——/` | 一个设置：关键词 `——` |
| concede | `(你说得?对\|你说的?对)[，,]\s*(但是\|但\|不过\|可是)` | 设置：词表{你说得对,你说对,你说的对,你对} + 词表{，,} + 通配符 0~3 + 词表{但是,但,不过,可是} |
| weigh | `比(之前\|刚才\|先前\|上一次)(的\|那)?[^。！？~\n]{0,6}(重\|轻\|稳\|强\|沉)` | 两个设置用「或」：都带 `[比] + 时间词表 + [通配符 0~6] + 重量词表`，一条中间加 `[的]`，一条加 `[那]` |
| self-id | `(作为一个\|作为)\s*(AI\|人工智能\|语言模型)` | 设置：词表{作为一个,作为} + 通配符 0~3 + 词表{AI,人工智能,语言模型} |
| particle-short | 引擎里整段扫 `语气词 / 标点` 正则 | 设置：`exclude` + `anywhere` + 词表（20 个语气词），频率 percent 100 |
| punct-short | 同上 | 设置：`exclude` + `anywhere` + 词表（`~ ～ … ？ ?`），频率 percent 100 |
| warm-tip | `温馨提示\|建议您` | 词表 |
| not-but | `不是[^。！？\n]{1,20}而是` | 设置：关键词`不是` + 通配符 1~20 + 关键词`而是` |
| one-side | `一方面[^。！？\n]{0,40}另一方面` | 通配符 0~40 |
| enumerate | `首先[，,][^。！？\n]{0,60}(其次\|再次\|然后)[，,]` | 设置：`首先` + 词表{，,} + 通配符 0~60 + 词表{其次,再次,然后} + 词表{，,} |
| conclude / noteworthy / rephrase | 短语 | 词表 |
| means | `这就意味着\|这意味着` | 词表 |
| parallel | `让…更…，让…更` | 设置：`让` + 通配符 1~14 + `更` + 通配符 1~8 + 词表{，,} + 通配符 0~3 + `让` + 通配符 1~14 + `更` |
| third-person | `(助手\|本人)(认为\|觉得\|这边)\|用户(表示\|说\|认为)` | 两个设置用「或」 |
| i-take | `我接(?![\u4f4f...])\|我不接` | **留 native**，否定前瞻表达不了 |
| bie | `别([\u4e00-\u9fa5]{1,2})` + 白名单 | 设置：`include` + `boundary` + 关键词`别` + 通配符 1~2。丢掉「只认中文字」这层，误伤接受 |

「缺少语气词」「缺少情绪标点」这两条是整段级判断，不进阶到句子规则，保持写死，不进编辑器。

### 7.8 写死的

`banned[...]` 豁免、代码块、行内代码、表格豁免全写死，不给开关，提示词里也写死。新引擎必须先过同一套 `stripMarkdownBlocks`，不许另开一条路。

### 7.9 提示词分块

`lib/thoughtflow.md` 和 `lib/rewrite-prompt.md` 都用锚点切块，上面是说明区（原文不动），下面是规则区：

```text
<!-- BEGIN sansan:rules -->
（一键生成整段重写）
<!-- END sansan:rules -->
```

生成只重写锚点之间，说明区一个字节都不碰。

## 八、规则系统当前进度

- **已做**：`lib/rule-model.js`（**23 条**默认规则 + `validateRule(s)`）、`lib/rule-engine.js`（`splitSentences` / `compileRules` / `evaluateRuleTable`）、配置里存 `rules`、`/rules` 与 `/rules/try` 两个接口、`client.js` 的「规则」标签页（积木链 + 试跑条 + 逐条编辑 + 保存 + 恢复默认）。
- **编辑能改什么**（0.10.6 补齐）：**tag**（同 tag 的规则以后归一段）、档位（硬规则 / 软规则，下拉）、说明小字（`hint`，卡片底下那句）、频率（下拉：不设 / 按百分比 / 按次数，选不设就是 `rate: null`）、判定逻辑（下拉：包含 / 不包含，界面叫「判定逻辑」）、位置（下拉：全句 / 句首 / 句尾 / 边界）、积木的增删改（关键词、词表、任意字）、逻辑块（「添加逻辑块」把任一单块包成「且」或「或」，分支能接着加、接着删、接着改连接符、接着再包，嵌套几层都行）。
- **编辑是弹窗**（0.10.6）：点「编辑」或「+ 新建规则」，编辑器浮成一张居中弹窗，盖着列表；右上角 `×` 和底部「暂存」一个意思（留着改动收起来），「撤销修改」是退回去（新建的会连这条一起删）；卡片底下不再展开编辑器。
- **卡片上有描述**（0.10.6）：`describeRule()` 把「包含 / 不包含 + 位置 + 积木 + 频率 + 档位」拼成一句人话，例如 `不包含 「喵」等 20 个词 · 每一句都要命中 · 判软规则`；原生正则规则显示 `原生正则 · 判硬规则`。
- **新增与删除**：「+ 新建规则」从一条空关键词的单块起手，自动给 `custom-` 前缀 id；`取消`（或关闭）会把还没存的新规则一起收掉；`删掉这条` 带一次 `confirm`，删的只是界面里的表，要点「保存」才落盘。
- **软规则进表**（0.10.4）：`particle-short`（缺少语气词）、`punct-short`（缺少情绪标点）成了规则表里第 22、23 张普通卡片，`不包含 + 任何位置 + 词表 + 频率 100%`。按句算比例的意思是「一句都没带才算脏」，整篇有一句带了就过。词表的英文词套 ASCII 边界（`sw` 里的 `w` 不算）；切句吃掉的结束标点收进 `tail`，标点规则才看得见 `~`、`…`、`？`。
- **对拍**：新引擎与旧引擎在 `.temp/parity.mjs` 的 29 例文本上命中 id 完全一致（两边都开 `checkSoft`）；`.temp/soft-parity.mjs` 十例覆盖软规则每条分支，全对。
- **没做**：判定还挂在旧引擎上（`evaluate()` 没切）；`banned[...]` 占位符在界面上没露出来；提示词分块生成没做。
- **下一步**：把判定切到新引擎（切之前先补几条对拍样例）→ 正则脚注 → 提示词分块。

## 八、提示词生成与校验（0.11.0）

- 生成：`lib/rule-model.js` 的 `generateRulesPrompt(rules)` 按 `tag` 归组，每组输出一行 `**tag** 词1、词2…`（词从表达式树里递归收集再按 Set 去重）。hint 不进提示词，只给界面用。
- 预览：`POST /api/dsh-become-human/rules/preview`（`handleRulesPreview`），body 可带 `rules`，不带就用当前生效那份，只读不写。
- 写入：`POST /api/dsh-become-human/rules/apply`（`handleRulesApply`），只写思考总纲，替换 `<!-- BEGIN sansan:rules -->` 与 `<!-- END sansan:rules -->` 之间的内容，写前留一份 `.bak-rules`；找不到锚点就整次失败，不半途写。退稿提示词不挂规则段。
- 锚点：`lib/thoughtflow.md` 包住禁用词清单，起于「在正式输出前，仔细检查有无下列情况」那句之后、止于「内容一旦包括以上说法和关键词」之前。用户手改文件时锚点不要删。
- 校验：`POST /api/dsh-become-human/rules/check`（`handleRuleCheck`）复用 `validateRules`，前端 `stageRule()` 先调它，`ok:false` 就不关弹窗、把错误挂在顶部。
- 红黄说明：编辑框 `head` 下面那句 `rules_sev_help`。

## 九、排除词（0.12.0）

- 规则对象多一个 `exclude: string[]`，跟 `expr` 并列，不进关键词设置。
- 判定：句子命中 `expr` 之后，再看这句话里有没有排除词，有就整句放过（`lib/rule-engine.js` 的 `evaluateRuleTable`）。
- 校验：`validateRules` 只认字符串数组，空项报错。
- `i-take` 与 `bie-short` 从原生正则转成数据规则：`i-take` 是 `or(我接, 我不接)` 加 16 个排除字；`bie-short` 是 `sentenceHead` 加 `别` + 任意 1~2 字，排除 18 个词。
- 已知精度：排除按整句判，`别急，别人都走了` 会漏；`别堆在那儿` 旧正则漏、新规则能抓。

## 十、拖拽模块式编辑（0.13.0）

- 关键词、词表、通配符都渲染成 `S.moduleCard` 卡片，`draggable` 可拖，`onDrop` 走 `moveItemAt` 在同组内调序。
- 点卡片打开 `itemEdit` 弹窗，草稿存在 `itemEdit.draft` 里，确定才 `patchItemAt` 落盘，关闭直接丢掉草稿。
- 与或组标题行加 `（` `）` 括号显示，括号是视觉的，数据结构没变。
- 卡片摘要：关键词显示文字、词表显示前三个词、通配符显示字数区间。

### 10.1 规则块拖拽（0.13.1）

- 层级：规则 → 关键词规则块（term）→ 关键词/词表/通配符。
- `branch` 也 `draggable`，`dragRef` 带 `level: child`，`onDrop` 走 `moveChildAt`，同一层 children 里调序。
- 括号是 and/or 组的视觉，组整块挪的时候括号跟着走，不能单独拆开。
- `S.termCard` 给关键词规则块加边框，`S.moduleCard` 的边框加粗到 1.5px 并带阴影。

### 10.2 编辑页重做与自接 pointer 拖拽（0.14.0）

- 工作区只渲染模块卡：关键词规则块、且/或组。频率、拼接、方向位置收进 `termEdit` / `groupEdit` 弹窗，点卡片才开；规则自己的频率、说明、排除词收进「规则设置」折叠区，默认折叠。
- 拖拽全部改成自接事件，跟 10.1 那套 `draggable/dragstart/drop` 无关：`pointerdown` 记起点和拖点，`pointermove` 超过 7 像素才进入拖动（不超就算点击），拖动中 `document.elementFromPoint` 找 `[data-drop]`，**同 level 且 `data-path` 相同**才算合法落点，`data-axis` 决定按横向还是纵向中线判 `before`。
- 拖动的卡片 `data-drop='child'`（在组里）或 `'child'` 的组头（整组挪）；根节点不给 `data-drop`、不挂 `onPointerDown`，所以拖不动，也拖不进去。
- 松手时走 `commitDragRef.current(drag, target)`：`insert = target.before ? target.index : target.index + 1`，`insert > from` 时减一，相同就不动；`item` 改 `setting.items`，`child` 改 `children`。
- 拖动结束吞掉一次 `click`（`suppressClick`），免得松手又弹一次设置框。
- 落点提示用 `dragHover` state 画 2px 亮线，不 marker 到 DOM 上，React 重渲染也不会乱。

### 10.3 横着读的拼接区（0.14.1）

- 根组（`rule.expr` 是 and/or 的那个容器）**不渲染括号**，工作区直接铺开它的 children，中间夹 `S.joinChip` 小胶囊写「且」或「或」。只有嵌套组才渲染成一对括号包住的内容，所以一眼就能看出层次，不再一层层往下套。
- `addRootAt` 先 `ensureRootGroup(expr)`：根不是组就包一层，是组就用它本身，然后统一 `children.concat([新块])`。0.14.0 以前每次「+ 且/或组」「+ 括号」都把整个 expr 重新包一层，点几下就是三层套娃，主人截图里看不懂的就是这个。
- 拖动事件一律 `event.stopPropagation()`：子块往父组冒泡会把 `dragRef` 改成「拖整组」，点到关键词卡却挪走了整组。真拖整组只能抓括号和连接词那块空白。
- `data-axis` 全改 `'x'`，落点按卡片中线左右判前后。
- 「括号」按钮和标题改叫「分组」，`rules_paren_title` 同步改。

### 10.4 扁平积木（0.15.0）

- 编辑期间界面只认一串 token：`{kind:'term', setting}`、`{kind:'join', type}`、`{kind:'paren'}`、`{kind:'close'}`，每个都带 `uid` 当 React key 和拖拽身份。树只是落盘时的样子。
- 打开编辑：`flattenExpr(rule.expr, true, makeToken)` 把树拍平，最外层那组不包括号。暂存：`parseTokens(tokens)` 再递归下降解析回树，解析出的 `errors` 非空就停在弹窗里，一句都不往后端送。
- `parseTokens` 的语法：`expr := item (join item)*`，`item := term | '(' expr ')'`。报错点：末尾缺块、括号没配平、两个块之间缺连接词、同一层混用且和或、多余的东西留在末尾。
- 拖拽只有两种 level：`token`（整串里挪位置）和 `item`（关键词块内部挪关键词），都要带上 `data-drop`/`data-path`/`data-index`/`data-axis`，`path` 用 token 下标或 `''`。
- 「且/或」是能点的卡片，点一下就地切换，不用再开组设置弹窗；`renderGroupModal` 整段删了。
- 两次校验分层：先 `parseTokens`（结构对不对），再 `POST /rules/check`（`validateRules` 那套语义，外加空块、只有通配符、句首句尾不许用不限字数的通配符）。主人在 2026-12-09 点出过这个分法，照它写的。

### 10.5 思考总纲拆两框（0.17.0）

- 设置页那块「思考总纲」不再是一个大框，拆成两框：**正文**（`thoughtflow_body_title`）与**规则段**（`thoughtflow_rules_title`）。组件是 `client.js` 里的 `createThoughtflowEditor(t)`，替换掉原来 `createEditor(t, {api: API_THOUGHTFLOW, ...})` 那套。
- 宿主 `thoughtflowSnapshot()` 多返回三项：`rules`（锚点之间那段，首尾空行已归一）、`defaultRules`（`generateRulesPrompt(effectiveRules())`）、`hasAnchor`。`saveThoughtflow(raw, rawRules)` 第二参数就是第二框的内容，写盘前替换锚点之间。
- **保存硬校验**：正文里必须同时有 `<!-- BEGIN sansan:rules -->` 与 `<!-- END sansan:rules -->` 且 BEGIN 在前，缺了直接 400，客户端在发请求前也先拦一次，红字提示在正文框下方实时显示。
- `lib/rule-model.js` 新增 `RULES_FOOTER`：命中就改那句、例外（banned[] 写法）、排版、检查范围。`generateRulesPrompt` 一律在规则行后接这一段，规则表为空时只输出这一段，不再返回空串。
- `lib/thoughtflow.md` 里原来手写在锚点外的「例外 / 排版 / 检查范围」三段已挪进锚点内，跟生成结果对齐；以后改这几段只改 `RULES_FOOTER`，别回头去手改 md，否则下次保存会被生成结果覆盖。
- 两框共用一个 POST：`{ text: 正文, rules: 规则段 }`。只传 `text` 也能存（老行为），rules 缺省就不动锚点内容。
- **正文框不再显示锚点之间的内容**（0.18.0）：`thoughtflowSnapshot()` 额外返回 `body`，是把锚点之间清空后的全文，第一框只认它；`dirty` 也拿 `body` 比，不再比 `text`。两框各管一半，不出现同一段字在两处都能改。
- 锚点里万一真是空的，`adopt()` 会拿 `defaultRules` 先铺一份进第二框并提示，点保存才落盘，避免开出来一个空框。
- `thoughtflow_body_hint` / `reload_title` / `save_title` 三个键就是给「恢复已保存内容」和「保存」讲区别用的，别删。

### 10.6 规则段怎么念（0.18.0 / 0.18.1）

- 主人在 2026-12-09 问：复杂逻辑怎么生成、包含与不包含会不会被模型当成禁用词。原来 `generateRulesPrompt` 只把词表摊平去重，方向、位置、通配符、组结构全丢了，`exclude` 的规则看起来跟禁用词表一样。
- 现在一条规则一行：`- **tag**：位置含/不含：词表 · 频率 · 档位`。`readItem` 念单个元素（关键词原样、词表用顿号连、通配符写「（任意 0~3 个字）」），`readNode` 念表达式（`and`/`or` 组用括号包起来，超过一个孩子才包），`readRate` 念频率与档位。
- `exclude` 方向在引擎里是 `!found`，也就是「这些词都没出现才算命中」，所以念作「不含」并在 `RULES_HEAD` 里点明「出现就放过、缺了才算问题，不是禁用词」，防止模型反过来不敢用语气词。
- `RULES_HEAD`（三段读法说明）在规则行之前，`RULES_FOOTER`（例外/排版/检查范围）在之后，两者都由代码生成，别回头手改 md。
- **0.18.1 再退一步：以 hint 为主线**。主人在 2026-12-09 说「一比一复刻词表」读不懂，举例「全句含：你说得对、…、但是」看不出是在禁「你说得对…但是」。于是 `readRule` 改成：`- **tag**：<hint 去句号>（形如「骨架」） · 频率 · 档位`。
- 骨架由 `skelNode` 生成：关键词照抄、词表取第一个作代表、通配符一律写 `…`、连续省略号合并、`and`/`or` 的多支用「且 / 或」并排。纯标点词（`PUNCT_ONLY`）不进骨架。
- `exclude` 方向写成 `（如 喵、捏、嗷）`（取前三个词），`include` 写成 `（形如「你说得对…但是」）`。hint 为空时才退回旧的 `readNode` 念法。
- 主人明确说过「不必跟规则代码一比一复刻」，所以骨架只求认得出形状，字数上限不写进来。
- **0.18.3 多举例、去档位**：`shapeExamples(expr)` 先收候选（`or` 组按分支拆、否则按词表第 1/2/3 个词换词），再按 `EXAMPLES_BUDGET = 20` 裁：头一个不裁，后面的挤得下才加。`OR` 组有分支时不再额外推入整体骨架，否则会出现「接 或 不接 / 接 / 不接」这种重复。
- `readRate(rate)` 只回频率，档位（红/黄）是宿主处置，进提示词模型看不懂还得再解释一段，撤掉。
- `describeItem(item, listSome)`：方向为视角 exclude 时词表列前三个（`rules_desc_wordlist_rest` 补总数），include 仍是首词加总数。生成段那边 exclude 本来就用 `slice(0, 3)`，界面与提示词对齐。
- **0.18.5 百分比的排除方向是反的**：`rule-model.js` 里两条软规则用 `{kind:'percent', min:100, max:100}` 表示「每句都没有」，旧读法直接写「每句都要」正好读反。现在 `readRate(rate, exclude)` 与 `describeRate(rate, exclude)` 都收方向，exclude 且 100/100 时读「整段一处都没有才算」。改这里时别只看数字，先翻 `lib/rules.js` 那段注释确认语义。
- **0.18.6 频率 = 命中率**（`lib/rule-engine.js:183` `rateOk`）：命中指这一句满足规则条件，含的规则命中=有、不含的规则命中=没有。所以 include 100/100 是每句都有才算、exclude 100/100 是整段一处都没有才算；百分比与次数零同样按方向分两种说法。新加频率说法时先问一句「这个方向下命中是什么意思」。

### 10.7 界面文字与样式清理（0.18.14）

- 设置页顶上一张只放标题和介绍的卡片撤掉，`page_title` / `page_intro` 两个键跟着删；外层容器换成 `S.stack`（gap 12），原来那个裸 `div` 没有间距，卡片是贴着排的。
- **`chip` 重名是真 bug**：样式表里写了两遍 `chip`，后一遍（规则链那个等宽方角）把前一遍（计数胶囊圆角）盖掉，设置页顶上那排行数 / 字数 / 版本胶囊实际套的是规则链的样式。前者改名 `counterChip`，计数、统计、工作区三处引用跟着改，规则链那处保留 `S.chip`。
- 规则列表原来靠 `ruleCard` 的 `marginBottom` 撑间距，改成外面包一层 `S.ruleList`（gap 10），跟别处一致。
- 13 个样式键自 0.15 换积木后没人引用，一并删掉：`moduleRow` `chipPos` `tagBtn` `tagActive` `termCard` `workspaceHead` `moduleCardX` `groupHead` `groupBox` `groupInline` `joinChip` `branch` `arrowPad`。改样式表前先跑 `.temp/dead-keys.mjs`，它同时报死键、重名键、没被引用的样式键。
- 文案：`config_intro` 去掉「转售路由」「哑」这类黑话；模型两档和思考强度四档改成中性；`rules_intro` 原来写「上方输入框可试跑」，试跑框其实在下面，改对；`thoughtflow_body_hint` 和 `thoughtflow_anchor_hint` 两条并成一条；编辑弹窗里 `rules_workspace_hint` / `rules_drag_hint` / `rules_item_hint` 三条讲同一件事，只留第一条，两处 `title` 属性去掉。
- README 整份重写：去掉「三三」「主人」这类字眼，目录表和接口表补齐（`lib/rule-model.js`、`lib/rule-engine.js`、`docs/ai-words.md`；`/rules` 那一组五个接口和 `/workspaces`），规则表一节从「红档一条就退、黄档攒两条」改成现在这套可编辑模型，版本线统一从新到旧。`package.json` 的 `description` 里 27 处「（日期 主人XX）」也一并换成「（日期）」，另有两处「三三」换成中性说法。

### 10.8 说明文字去口语、排版分主次（0.18.15）

- 主人 2026-12-09 提的两件事：UI 说明里有口语化和 AI 味；排版要主次分明、美观清晰。功能一律不动。
- **哪些字不能碰**：`rules_desc_*` 与 `rules_desc_rate_*` 是会写进提示词的规则描述，0.18.x 一整轮都是主人逐条调出来的，改 UI 文案时绕开它们（`rules_desc_rate_percent` 这类只在 `describeRate` 里动态拼键，静态扫会误报成死键）。
- 文字：`model_flash` / `model_pro` 的「快、便宜」「慢一点，更稳」换成「速度快、成本低」「速度较慢、效果更稳」；统计与徽标统一说「退稿」不再说「被退」；`prompt_empty` / `thoughtflow_stale` / `workspace_intro` 里的「否则」「无法」「不改稿」换掉；`rules_intro` 从三句压成三短句；`thoughtflow_rules_hint` 并进 `thoughtflow_rules_intro`，键和渲染处一起删；en 侧同步（`rules_words_hint` / `rules_exclude_hint` 句首大写）。
- 排版：次要卡片（统计、工作区、改稿路线）改用 `cardMinor`（透明底、padding 收小）+ `titleMinor`（13px、次级色），跟思考总纲 / 改稿提示词那两张正文卡拉开主次；统计数字改 `statsLine`（15px、600）；改稿路线的三行选项改成 `optRow` + `optLabel` + `optBtns` 对齐；编辑框的说明挪到输入框上方，「有未保存的修改」靠右（`marginLeft: auto`）；规则卡片的补充说明改 `noteText`（左边线引注）；`probeBox` 改 flex 列 + gap，`probeRow` 去掉 marginTop；底部保存条改 sticky 吸底（`bottom: 0` + 背景色 + `zIndex: 5`）。
- 核对脚本换成 `代码/.temp/dict-check.mjs`（10.7 里写的 `dead-keys.mjs` 已经不在了）：报 zh/en 键数差、只在一侧出现的键、没被 `t('…')` 静态引用的键、没被引用的样式键。动态拼键的八个（`prompt_*` 四个走 `cfg.titleKey`、`rules_desc_rate_percent*`、`rules_preview_failed`、`rules_apply_failed`）是误报，别当死键删。

### 10.9 按钮归位、规则页不露内部 id、全部清空（0.18.16）

- 主人 2026-12-09 提的四件：思考总纲里「恢复生成」跟「规则段」标题同一行，看不出它管的是总纲还是规则段；「重新载入」「恢复生成」两个词语义不明；规则页卡片标题右边那串英文是内部 id，自建规则没有，要统一不显示；规则页底部加「全部清空」（带确认），去掉「与磁盘一致」；另外问改稿提示词里「原文在你上一条助手消息的思考里」还符不符合现状。
- **按钮归位**：`S.sectionHead` 那行只留 `thoughtflow_rules_title`，`regenerate` 按钮挪到规则段 textarea 正下方单独一行（`{ marginTop: 8 }`，左对齐），作用域一眼可见。改名：`thoughtflow_rules_regenerate` → 「恢复默认规则段」，`reload` → 「恢复已保存内容」（改稿提示词那张卡同时有 `reset`「恢复默认」，三个词成一套）。`thoughtflow_rules_intro` 里点到的按钮名同步改。
- **不露内部 id**：卡片头 `h('code', { style: S.ruleId }, rule.id)` 和试跑命中行同款都删掉，`S.ruleId` 样式跟着删（dict-check 报 76 个样式键全被引用）。卡片标题的兜底从 `rule.id` 换成 `t('rules_new_name')`，tag 被清空时不再露出 id。试跑命中行原来写的是 `hit.name || hit.id`，引擎给的 hit 根本没有 `name` 字段，所以那一行一直显示的就是 id；改成 `hit.label`，同时 `lib/rule-engine.js` 的 `label` 改成 `rule.tag || rule.label || rule.name || rule.id`，让试跑结果、统计卡、退稿说明里的命中标签都显示规则标签而不是 id（`hitLabel()` 只拿 label 当显示用，不拿它做键）。
- **全部清空**：新增 `clearAll()`，`window.confirm(t('rules_clear_all_confirm'))` 之后 `setRules([])` 并清掉 `editingId` / `backup` / `termEdit` / `itemEdit`，只动界面里的表，落盘仍走「保存」。空表能存：`cleanRules()` 只要求是数组并过 `validateRules`，`validateRules([])` 返回 ok，`effectiveRules()` 是 `readConfig().rules || cloneDefaultRules()`，空数组在 JS 里是真值，所以存空表是真的「一条规则都不审」，不会退回默认。规则表已经为空时按钮置灰。
- **去掉「与磁盘一致」**：规则页底部那截改成 `dirty ? t('rules_dirty') : null`，`rules_clean` 键 zh/en 一起删。正文编辑两张卡（思考总纲、改稿提示词）同步：`clean` 键 zh/en 一起删，`if (ready)` 改成 `if (ready && dirty)`、三元改成直接 `t('dirty')`，没改动时那一格不渲染。所以设置页现在四处未保存标记都只在真有改动时出现。
- **改稿提示词里那句过期了**：`buildBypassMessages()`（`lib/index.js:556`）先 `stripForRewrite()` 把思考块、工具调用整块摘掉、工具结果整条丢掉，最后 push 的那条 user 消息末尾才是 `待改的正文（只改这一段…）：\n---\n${draft}\n---`。历史里既没有上一条助手消息的思考，那份被拦下的原文也从来没进过会话。所以 `lib/rewrite-prompt.md` 第 1、3、18、20 行和 `lib/index.js` 的 `DEFAULT_REWRITE_MARK`、`TOOL_TEXT_RETRY_NOTE` 里所有「上一条消息里那段思考」都改成「最后那段『待改的正文』」，只改位置指代，别动其余要求。`rewrite-prompt.md` 每次现读，改完不用重启；`lib/*.js` 要在插件中心关一次再开一次。

### 10.10 展示名改成「大肥鱼变人」（0.18.18）

- 主人 2026-12-09 定的名字：插件本身还在优化，**先别动 npm 包**，只把展示名改好，设置页那一栏也要跟着换。
- 名字的来由：`humanize` 本来就是 *Detroit: Become Human* 的梗，直译「变人」；再叠上社区对 DeepSeek 的爱称「大肥鱼」（识图乌龙，模型把自家蓝鲸 logo 认成一条蓝色大肥鱼）。所以中文是「大肥鱼变人」，英文侧用 `Become Human`。
- 只动展示层，一个字节的包名、入口 id、接口路径都不碰：`client.js` 的 `zh.nav` 和 `en.nav` 两个键，加 `workspace_intro` 里两处「跳过出口检查 / skip the output check」改成「不做检查 / skip the review」（旧称呼不能留在新名字底下）。
- 「出口检查」这个词在正文里还剩几处（`rules_title`、`thoughtflow_rules_empty`、README 里讲机制那几段），它们是**讲这件事叫什么**，不是指那一栏的名字，故意留着。
- 以后真要改包名（`dsh-become-human` 在 npm 上是空的，查过），要付的账写在这儿备查：发新包 → 旧包标 deprecated 指过去 → `awesome-dsh-plugin` 与 Plugin Hub 两处索引各再提一次 → 本机卸载重装，入口 id 从 `dsh-become-human` 变成新 id，配置里的规则表和规则段要跟着搬。

### 10.11 插件中心的名字走 locale，规则页改叫「审稿规则」（0.18.19）

- 主人 2026-12-09 补的两件：规则页那个标题「出口检查规则」改成「审稿规则」；插件中心那一页的名字也要换成「大肥鱼变人」，不是露包名。
- **插件中心的名字不来自包名之外的任何地方**：Plugin Manager 和 Settings 是读导出的 locale JSON 里的 `meta.title` / `meta.description`，读不到才退回 `package.json` 的 `name` / `description`。所以新增 `locale/zh.json` 与 `locale/en.json`，只放 `meta.title` 和 `meta.description`；没配 `meta.detail`，详情页按规矩退回读 README。
- 配套：`package.json` 的 `exports` 加 `"./locale/*.json": "./locale/*.json"`，`files` 加 `"locale/*.json"`，`.gitignore` 白名单放行 `!/locale/` 与 `!/locale/**`（这个仓库先 `*` 全挡再点名放行，新目录必须补两条，否则 git 当它不存在）。
- 顺带的好处：以前插件中心会把 `package.json` 那串更新记录当简介铺出来，现在 `meta.description` 顶上，一屏能读完功能、用法和限制那几句。
- 规则页标题：`rules_title` zh `出口检查规则` → `审稿规则`，en `Outbound check rules` → `Review rules`。
- locale 是现读文件，改完不用重装；保险起见在插件中心关一次再开一次，让清单重新读一遍。

### 10.12 「改稿路线」改成「模型选择」走下拉，选项从 DSH 现读（0.18.20）

- 主人 2026-12-09 的原话：ui 里【改稿路线】改成【模型选择】，样式改成下拉式菜单像 qq 那样，支持的模型从 dsh 里读取，不要只限制两条路了。
- 病根：`REWRITE_PROVIDERS = ['deepseek-official','deepseek-account']` 和 `REWRITE_MODELS = ['deepseek-flash','deepseek-v4-pro']` 两个白名单把配置钉死，主程序里装好的 opencode-go、minimax-cn 一条都选不到；`cleanConfig` 拿 `includes` 挑值，写进来别的线会被静默退回默认，看着像"存了没生效"。
- 服务端改三处：白名单换成 `cleanName`（只挡空串、带空格、超过 80 字、不像标识符的值，`^[A-Za-z0-9._:@/-]+$`）；`rewriteReasoningEffort` 的档位从四档扩到 off/low/medium/high/max；新增 `GET /api/dsh-become-human/models`。
- `/models` 的动作：`ctx.llm.listProviders()` 拿提供方，再逐个 `ctx.llm.listModels(id)` 拿模型。两家 adapter 的字段名不一样，所以用 `pickField` 按 `id/key/provider/name`、`label/displayName/title/name` 几组候选去认，认不出就跳过那一条，宁可在下拉里少一项，也不往配置里塞 undefined。整个目录缓存五分钟，主程序那边动过之后最迟五分钟刷新页面可见。
- 前端：三行按钮换成三个 `<select>`（复用已有的 `S.select`，样式本来就是主题 token），卡标题「改稿路线」→「模型选择」，行标签「路线」→「提供方」。换提供方时把模型一起换到这条线的第一个（避免留下"这条线上没有的模型"），换模型时若当前思考档它不认就退到第一档。目录读不到时退化成一条假条目，把当前选中的那项自己摆进下拉，界面上补一句"读不到模型目录"。
- 删掉 `route_official` / `route_account` 两个死键与 `S.optBtns` 样式键；新增 `effort_medium` 与三条目录状态文案，中英两侧对齐。
- 实测：`GET /models` 回来 4 个提供方 —— deepseek-official（2 个模型）、deepseek-account（2）、opencode-go（32）、minimax-cn（MiniMax-M4），`current` 三个字段与磁盘一致。`POST /config` 存 `opencode-go / glm-5.3 / medium` 成功并落盘，随后还原成 `deepseek-official / deepseek-flash / low`，磁盘核对一致。
- **已知边界**：`listModels` 不返回思考档，所以强度下拉固定给标准五档，模型到底认哪几档它不说；真选到不支持的档，请求报错后走已有的兜底（放第一稿），不会把对话卡死。

### 10.13 思考强度也按模型读（0.18.21）

- 主人 2026-12-09 的原话：「嗯，强度也要读得出来哦」。10.12 里那句「已知边界」被这一句顶掉了。
- 摸字段名：`listModels` 返回的模型对象只有 `provider / id / name / inputModalities`，确实没有档位；档位在 `ctx.llm.resolveModelInfo(provider, model)` 的返回值里，长这样 ——
  ```json
  { "reasoning": { "efforts": [{ "id": "off", "name": "Off", "description": "…" }], "defaultEffort": "high" } }
  ```
  所以是「列表拿名字、能力表拿档位」两趟。
- 服务端：`readEffortList(holder)` 按 `reasoningEfforts / reasoning_efforts / efforts / effortLevels / reasoningLevels / levels` 几个候选键认数组，档项取 `id/key/value/effort/name` 里第一个非空；`readEffortsFrom(model)` 先看模型本身，没有再钻 `model.reasoning`。`resolveEfforts(ctx, provider, model)` 走 `resolveModelInfo`，按 `provider|model` 缓存五分钟，键位在 `info.reasoning` → `info` → `info.model.reasoning` → `info.model` → `info.capabilities` 里依次找。目录里每个模型都填 `efforts` 与 `defaultEffort` 两个字段。
- 配置校验：`REWRITE_EFFORTS` 白名单整条删掉，`rewriteReasoningEffort` 跟提供方、模型一样只过 `cleanName`。理由很硬 —— 各线档位根本不一样（deepseek 是 off/low/high/max，opencode-go 有的多出 minimal、xhigh，minimax 没有 off），固定名单既挡新档也挡旧档，DSH 才是唯一事实源。
- 前端：`EFFORT_LABELS` 补 `minimal`（最小/Minimal）与 `xhigh`（很高/XHigh）；新增 `effort_default_mark` 键，下拉里模型自己标的默认档后面挂「（默认）」，模型没给就不挂。存档里那一档这条模型不认时，`shownEffort` 落到 `defaultEffort`，再没有才落第一档，下拉不会出现「值不在选项里」的半空白状态。`pickModel` 换模型时同样优先落默认档。
- 文案：`effort_low` 去掉「（默认）」后缀（默认档现在由每条线自己定，写死在「低」上是错的）；`config_catalog_hint` 改成说明强度也按模型走。
- 实测：`GET /models` 一次性回来 4 条线，deepseek-flash `[off,low,high,max] default=high`、claude-haiku-5-5 `[off,minimal,low,medium,high,xhigh,max]`、MiniMax-M4 `[low,medium,high,xhigh,max]`；全量 34 个模型解析耗时 353ms，之后五分钟走缓存。`POST /config` 存 `xhigh` 成功落盘（旧白名单会把它退回 low），随后还原成 `deepseek-account / deepseek-flash / low`，磁盘核对一致。
- 临时探针：为了摸 `resolveModelInfo` 的真实长相，`handleModels` 里挂过一个 `?probe=1` 的分支把 `Object.keys` 和原始对象倒出来，摸清后整段删干净，正式响应里只剩 `ok / providers / current`。

### 10.14 强度档直接摆原文（0.18.22）

- 主人 2026-12-09 的原话：「能不能就用原来的 low、high、max 之类的」。上一版把档位翻成了中文（关闭 / 最小 / 低 / 中 / 高 / 很高 / 最高），一长串里「很高」和「最高」挨着，看着容易混，也跟主界面那边对不上。
- 改法：`readEffortList` 顺手把每一档的显示名读出来，凑成 `names`（id → name），档项取 `name/label/title/displayName` 里第一个非空的；名字跟 id 一样就不重复记。目录里每个模型多一个 `effortNames` 字段，前端 `effortNames[id] || id`，DSH 没给名字就露 id。
- 删掉 `EFFORT_LABELS` 与七个标签键（`effort_off / minimal / low / medium / high / xhigh / max`），中英两侧各少七个键，196/196 对齐。`effort_label`（思考强度）与 `effort_default_mark`（默认）留着。
- 目录读不到时的退路仍给 off/low/medium/high/max，这时候没有名字可读，正好也是原文。
- 实测：`GET /models` 里 deepseek-flash 给出 `{"off":"Off","low":"Low","high":"High","max":"Max"}`，claude-haiku-5-5 多出 `{"minimal":"Minimal","xhigh":"Xhigh"}`，MiniMax-M4 没有 off。

### 10.15 规则段按 tag 分组生成（0.18.23）

- 主人在 2026-12-10 问：同一个 tag 的规则，是不是应该合并在一起生成。查了一遍代码，不是：`generateRulesPrompt` 一直是 `list.map(readRule).join('\n')`，一条规则一行，tag 只在行首当表头，同名的就老老实实写两遍（配置里 `weight` 与 `weigh` 都叫「给话估分量」，`seal` 与 `custom-mxh6fhql` 都叫「签收式认领」，于是各出现两行）。
- 改成按 tag 归组：`readRuleBody()` 只念描述（原来的 `readRule` 连 tag 前缀一起拼），`generateRulesPrompt()` 用 Map 按 tag 收人，组内保持原顺序、描述一字不差才去重；组里只有一条就 `- **tag**：描述`，超过一条就标题独占一行、每条约 `  - 描述` 子项。
- 描述不同的不硬拼：同一 tag 下几条规则的判定是各算各的，方向、位置、频率都可能不一样，拼成一句模型会当成一条规则读。
- `RULES_HEAD` 多一句「同一个标签下写了多条时，它们说的是同一类毛病，是分开列的几种判据，每条都要避开」。
- 当前两组同名只是凑巧：`weight`（「这句话稳 / 比之前的都重」）和 `weigh`（比 / 之前 / 刚才 的频率条件）判定不同；`custom-mxh6fhql` 是主人新建的一条，hint 抄了 `seal` 的、例子不同。分组之后已经能看清，要彻底干净得在规则表里把同判据的并成一条或改 tag，那是数据层的事，别在生成器里猜。
- 规则页预览（`/rules/preview`）与写 md 锚点段（`/rules/apply`）走同一个函数，改一处两边同步。改完在插件中心关开一次，`GET /thoughtflow` 的 `defaultRules` 就是新格式，`POST /rules/apply` 把锚点段重写、正文一个字节不动。
- 顺带记一笔：主人 2026-12-10 手改了两份提示词（`lib/rewrite-prompt.md` 与 `lib/thoughtflow.md`），把「主人」改成「用户」、撤掉退稿威胁和情绪偏好那几段、把正文压成一版更紧凑的中性写法，规则表里的描述也一起换了措辞。以后谁再改这几段，先在设置页读一遍再落笔，别拿旧版当底稿。

### 10.16 思考总纲注入开关、默认换成手改那版（0.18.24）

- 主人 2026-12-10 问：每轮开头注入的提示词，能不能在 UI 里做一个开关和一个修改框。修改框本来就有（思考总纲卡片里正文一框、规则段一框），缺的是开关。
- 开关字段 `injectThoughtflow`：`DEFAULT_CONFIG` 默认 `true`，`cleanConfig` 里写 `raw?.injectThoughtflow !== false`（只认显式 false，缺省、坏值都算开），存 `~/.dsh/dsh-become-human/config.json`，跟模型选择一个接口 GET/POST `/config`。设置页那张卡标题行右侧一个 toggle，切换直接 POST，下一轮生效。
- 一开关管两样：`thoughtflowTextForPrompt()` 关着返回空串（记忆插件的 section 也这么干，空串是安全的）；`agent/pre-step` 里同样先看开关，关着就不贴【本轮开口前】那句提醒。
- 顺手把「设为默认」做掉：`DEFAULT_REWRITE_MARK` 换成主人 2026-12-10 手改的那份（逐项检查的写法）；`rule-model.js` 的 `DEFAULT_RULES` 按 `config.json` 里他那份同步——seal / dash / not-but / conclude / means 换 hint，weight / one-side / weigh 的 hint 清空，weigh 的 tag 并进「给话估分量」，not-but 与两条软规则升 red，i-take 的 exclude 换成 18 个完整词，新加 `custom-mxh6fhql`（「这句话…认 / 接」句式，id 沿用配置里那条）。
- 同步完把 `config.json` 里的 `rules` 置空（POST `/config` `{rules:null}`），让规则表真正跟随代码默认，以后改默认能跟着走；否则那份旧副本会一直盖住。
- 验证：`npm test` 全绿；`GET /config` 有 `injectThoughtflow: true`；`POST /config` 关掉再打开都落盘；`GET /rules` 24 条、与 `DEFAULT_RULES` 逐字段一致（临时 `diff-rules.mjs` 对比后删掉）。
- 坑：PowerShell 里 `git rev-parse tag^{commit}` 会被拆坏，别用花括号，改 `git rev-list -n 1 tag`。

### 10.17 【本轮开口前】独立成段、可改可关（0.18.25）

- 0.18.24 那版把开关加错了地方：主人要的是【本轮开口前】那段能改能关，不是整段思考总纲。总纲卡片恢复原样，开关和编辑框搬到新卡上。
- 后端：`REMINDER_FILE` = `lib/reminder.md`、`REMINDER_API_PATH` = `/api/dsh-become-human/reminder`、`REMINDER_MAX_BYTES` 8KB；`DEFAULT_REMINDER` 只当兜底；`readReminder()` 文件优先、空着或读失败退回默认；`reminderSnapshot` / `saveReminder` / `resetReminder` / `handleReminder` 照 prompt 那套写，备份进 `lib/backups/reminder-*.md`。配置字段 `injectReminder`（`!== false`，缺省算开），pre-step 首行判断，正文每步现读磁盘。
- 前端：删掉 `thoughtflow_inject_*` 六个键和总纲卡上的开关；新增 `createReminderEditor`（标题行 + toggle、文件路径、hint、textarea、重载 / 恢复默认 / 保存），插在总纲卡之后、改稿提示词之前；zh/en 各加一组 `reminder_*` 键。
- 验证：`node --check` 两个文件过、`npm test` 全绿；plugin_manager 关开一次 applied。HTTP 直连被 DSH 的 401 挡着，页面上那一下真验收交给主人点。
- 记一笔：往 `handleThoughtflow` 后面插新段时手滑连 stats 的注释头一起删了，当场补回来，`node --check` 兜住了。

### 10.18 提醒消息不再被当成正文送进改稿（0.18.26）

- 现象：15:32 那轮退稿三次，日志里 `rules-first` 命中「缺少情绪标点」，三次 `bypass-retry` 全是「复述提示」（`ECHO_MARKERS` 命中 `【本轮开口前】`）。模型把插件贴的那段提醒当成要改的正文，复述回要发出去的话里。
- 核验：`messages` 里提醒那条消息确实带 `source: { kind: 'dsh-become-human', form: 'reminder' }`（临时在 intercept 入口打 `source-diag`，看到 `hasSource: true`、`keys: id,role,content,source`；同时也看到 DSH 自己用 `kind: user / tool / model`）。诊断代码验完删掉，两轮重载确认干净。
- 修法：`stripForRewrite` 里按 `message.source?.kind === 'dsh-become-human'` 整条跳过，提醒只参与上下文、不进改稿请求。不靠内容特征判，改提醒文字也不会失灵。
- 第二次退稿（15:50 那轮）摸到的才是真坑：那轮不是提醒进了改稿，是三三自己的回复在**讨论**这个功能、正文里就写着「【本轮开口前】」，改稿后保留它，而 `ECHO_MARKERS` 只看改稿结果，一律记成「复述提示」，同一段连退三遍。
- 主人拍了板：提醒已经从改稿里摘干净了，复述检测就多余，留着只会误伤。整条删掉：`ECHO_MARKERS` 常量、`echo` 计算、`lastHits` 里那一项、重试反馈里那句、放行条件里 `!echo` 一并撤掉，退不退只看规则和工具格式。`BYPASS_IDENTITY` 里那句「别复述提示」留着当提醒，不参与判定。
- 教训：检测字段也好、检测标记也好，判据要管住源头再管结果，两头都挂着同一件事迟早打架。
- 坑：临时诊断日志写在包根 `capture/rewrite-errors.jsonl`（`CAPTURE_DIR`），不是 `~/.dsh` 底下；先找错地方扑了个空。

### 10.19 工具调用残稿不回喂，退回原文重来（0.18.27）

- 主人定的规矩：改稿检测到正文里混进工具调用格式，说明这一稿是「边说边调」掰出来的，话没说完、意思不全；下一遍别把它喂回去，改拿第一次退稿的原文，那版意思最全。
- 落地：`rewriteBypass` 里 `current = toolText ? draft : next`；`TOOL_TEXT_RETRY_NOTE` 同步改成「这一遍按最早那版原文重新写」。
- 根子：以前 `current = next` 无条件往上顶，残稿越滚越残，第三遍 forced 放出来的东西意思已经缺了一截。

### 10.20 退稿判定走规则表、提示词按规则生成（0.18.28）

- 起因：主人问「整段都没语气词，提示词会不会退化成『第一句没有语气词』」。查出来旧 `rulesNote` 靠 `hit.hint` 手写文案，那句「这段话一个语气词都没有」是死字，机制并不保证；而且退稿走 `lib/rules.js` 的硬编码，规则页编辑的是 `lib/rule-model.js` 的表，两边不同源，改了规则退稿不变。
- 切主路：`lib/index.js:1243` 的 `evaluate(cleanDraft)` 与 `:840` 的 `evaluate(next)` 换成 `evaluateRuleTable(stripForCheck(x), getCompiledRules(), { attempt })`；`rulesNote` 换成 `renderHitNotes`。`stripForCheck` 是新加在 `lib/rules.js` 的导出，摘 `banned[...]` 壳再摘代码块、表格、行内代码，规则表引擎吃剥干净的正文。
- 渲染：`lib/rule-engine.js` 新增 `ruleText`（条件翻人话）、`itemsText`（词表列举）、`rateText`（要求与现状）、`renderHitNotes`。有频率/次数的规则不推 examples（引擎层 `if (!rule.rate && examples.length < 3)`），提示里只写「要求 X%–Y%、现在 N 句里 M 句」和词表，不点任何一句；词表规则给命中原句和词表；条件规则给拼接条件。
- 命中对象 `hits.push({...})` 多带一个 `rule` 引用，渲染时直接读规则定义，不再读手写 hint（hint 只当附注保留在末尾）。
- 口径：软规则回到「一条就脏、第二遍放过」（`advisory: !isRed && attempt > 0`）。主人确认一开始就是这个意思，「两条实黄才脏」是早期判歪的。旧 23 条规则 id 与规则表一一对应，多一条 `custom-mxh6fhql`。
- 测试：新增 `test/rule-notes.test.mjs`（词表规则给原句、频率规则不给句子只给统计、软规则第一遍脏第二遍放过、硬规则继续脏、代码块豁免），挂进 `npm test`；全套通过。
- 坑：`splitSentences` 把 `~` 当句尾，`examples` 里的句子不带尾巴，断言「原句」时别把 `~` 写进去。

### 10.21 设置页顺序、退稿上限、档位标注（0.18.29）

- 设置页装配在 `client.js:3814` 一带，原来的顺序是思考总纲、本轮开口前、改稿提示词、模型选择、工作区、统计；主人要统计、模型选择、工作区排前头，改成 `StatsCard → ConfigCard → WorkspaceCard → ThoughtflowEditor → ReminderEditor → PromptEditor`。
- 退稿上限：`index.js` 的 `DEFAULT_CONFIG` 加 `maxAttempts: BYPASS_MAX_ATTEMPTS`（3）；`cleanConfig` 用新的 `cleanAttempts` 收到 1–10，别的值退回默认；`rewriteBypass` 循环改读 `readConfig().maxAttempts`，到顶那版 `attempts` 也用它，`BYPASS_MAX_ATTEMPTS` 从此只当缺省值。
- 设置页输入框在 `ConfigCard` 里，紧跟着三个下拉，`S.numInput` 复用下拉的边框配色；`onChange` 只认 1–10 的整数，合法就 `save({ maxAttempts: n })`。
- 提示词档位：`renderHitNotes` 去掉了「硬问题 / 提醒项」两行分组标题，改成开头一句「硬规则＝必须修改，不改就还会被判脏退回来；软规则＝建议修改，必要时可以不改」，每条命中前面挂 `[硬规则]` / `[软规则]`；顺序仍是硬在前软在后。
- 测试补了三断言（档位定义、硬规则标、软规则标）在 `test/rule-notes.test.mjs` 第五节。
- 坑：改 README 版本线时别拿旧条目当锚点整段替换，一不留神把上一条记录顶掉；这次 0.18.28 那条被 0.18.29 覆盖过一次，当场补回。

### 10.22 词表列举最多五个、超二十字收短（0.18.31）

- 起因：主人问「词表列举的规则是什么，固定前三个词吗」，得知是「按顺序截前三个 + 等」后定新规则：最多列五个，拼出来超过二十个字就从尾巴减。
- `lib/rule-model.js` 新增 `LIST_WORDS = 5`、`LIST_BUDGET = 20` 和 `pickWords(words)`：按词表顺序取，取到第五个或拼出来超过二十字就停，返回 `{ words, more }`。
- 四处列举统一走它：`readItem`（词表读法）、`shortWords`（谓词描述，删掉原 `PREDICATE_WORDS`）、`readRuleBody` 的排除词尾巴、`skelNode` 的 exclude 骨架；超过预算的尾巴用「等」收。
- 顺手修了一处：`skelNode` 原来对词表先按 `PUNCT_ONLY` 过滤再拼，情绪标点全是纯标点，被滤得只剩三个；现在 exclude 分支不过滤，五个标点都列得出来，include 分支保留过滤。
- `lib/thoughtflow.md` 手写那两行同步成「喵、捏、嗷、哇、呜呜」和「~、～、…、？、?」。
- 测试：`test/rule-notes.test.mjs` 加第六节（语气词列五个、情绪标点列满五个、长词表超二十字少列一个），`npm test` 全绿。
- 坑：`skelNode` 的 exclude 拼「等」不带空格，`shortWords` 拼「 等」带空格，写断言时别混。

### 10.23 红档黄档改名硬规则软规则（0.18.32）

- 起因：主人一句「我们要不把红档黄档改成硬规则软规则吧」。颜色代号得先知道谁硬谁软，硬规则、软规则直接把处置说清楚。
- 内部值不动：`severity` 还是 `red` / `yellow`，配置、规则表、判定都照旧，老 `config.json` 不用迁移。
- 显示全换：`client.js` 中英文案 `rules_sev_red` / `rules_sev_yellow`（下拉、卡片标签、试跑结果）、`rules_desc_sev_red` / `rules_desc_sev_yellow`（卡片描述里的「判硬规则 / 判软规则」）、`rules_sev_help`（帮助小字）；`lib/rule-engine.js` 的 `levelOf` 和开头定义句，每条命中标 `[硬规则]` / `[软规则]`。
- 文档：README 档位说明与版本线、DEV 表格与判定说明、测试断言同步换词；`npm test` 全绿。
- 坑：英文别只留 `hard` / `soft` 单字，描述里写 `hard rule` / `soft rule`；`severity === 'red'` 这类判定一律不动，只换人看的字。

### 10.24 改名 dsh-become-human、补图标（0.19.0）

- 主人 2026-12-10 定：包名从 `dsh-sansan-humanize` 换成 `dsh-become-human`。英文是 human，不是 humen；展示名仍是「大肥鱼变人 / Become Human」。npm 上 `dsh-become-human` 查过空着，旧名从没发过包，不用标 deprecated。
- 全量替换九个文件：长名 `dsh-sansan-humanize` → `dsh-become-human`（包名、bundle id、nav id、slots key、接口路径），短名 `sansan-humanize` → `become-human`（locale NS）。`lib/index.js` 的配置目录跟着换成 `~/.dsh/dsh-become-human`。
- 配置迁移：`adoptLegacyConfigDir()` 在 `apply` 第一行跑，新目录不存在、旧目录还在就整目录 `renameSync` 过去；失败就留着走默认值，不阻断启动。本机是手动搬的，代码这条是给从旧版升级的人兜底。
- 图标：`icon.svg`（36×36，深蓝圆角底 + 蓝鲸 + 鲸背上的白色小人），`package.json` 补 `"icon"`、`exports["./icon"]`、`files` 里的 `icon.svg`，`.gitignore` 白名单补 `!/icon.svg`。自己画的 SVG，没用 PixAI：插件图标是 36px 的小尺寸，矢量缩放不糊，位图缩到这个尺寸得重画一遍。
- profile：`desktop` 里旧的 link 依赖与 bundle 行换成新的，重装后插件中心那一栏、设置页导航、会话头徽标都认新 id；client 侧要刷新页面才换到新 id。
- README 顺手修了两段停在 0.18.20 之前的模型选择说明（写死 `off/low/high/max`、只能切两条线），改成现在从 DSH 现读的写法。


