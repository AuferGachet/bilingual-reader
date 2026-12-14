# RRC · 数据模型与迁移方案

> T005 / v1.0 实施规划稿 / 2026-12-14 / 产品负责人已确认 / 非生产迁移授权

依据：[CURRENT_STATE.md](../CURRENT_STATE.md)、[PRD.md](PRD.md)、[DESIGN_SYSTEM.md](DESIGN_SYSTEM.md)；代码基线 `abaed6407279bbd14b0eed35c4d8ffbbd5a47f0d`。已只读核对 `store.mjs`、`server.mjs`、`src/main.js`、`src/segments.js`、`src/precise-highlight.js`、`alignment.mjs`、`public/examples.json` 和 `package.json`。未读取生产私有数据、运行应用或迁移。本文件定义逻辑模型与事务、迁移契约，不锁定数据库或框架，不要求一次性实现所有实体。

## 1. 决策摘要

1. 原件不可变，文档身份与解析版本分离；已发布解析快照是定位、翻译和引用的共同事实源，不再让浏览器重解析后仅凭段落 ID 复用旧数据。
2. 笔记从文档附件变为独立资产；Markdown 正文与独立引用列表分离；批注、引用、笔记、标签、关系各有独立身份与生命周期。便签仅是笔记的视图。
3. 视觉行是交互结果，不是持久锚点。统一规范文本、版本和范围，原件映射可验证；有歧义就显式降级或待修复，禁止取第一个匹配。
4. 沿用大厅认证与私人隔离；公共原件可读，不意味着个人学习资产公开。原件字节、加密模型配置及当前翻译通路优先保留。
5. 优先实现 P0 契约和兼容迁移，再分批完善 P1；P2 增强不提前施工。数据库选择留 T006，建议重点评估本地事务型 SQLite 与现有文件存储的组合，不预设引入外部数据库服务。

## 2. 现状与保留边界

| 实际现状 | 新模型处理 |
|---|---|
| `DATA_DIR/<userId>/<docId>.bin` 原文件、`.json` 元数据/segments | 保留原字节、ID、归属、文件名、大小、创建时间；增加原件摘要和解析版本 |
| `<docId>.study.json` 的 notes、translations、alignments | 按语义拆成笔记/引用/批注、译文及其对齐；归档原始记录与迁移映射 |
| `kind=note/annotation`，`blockId+quote`，`body`，`deletedAt` | 分别迁移；不为普通引用笔记虚构持久标记；带正文的旧批注须保留正文（见 9.3） |
| Markdown `sN`，PDF `pNsN`，旧 text 为 Markdown raw 或 PDF 分组串 | 旧 ID 仅在对应解析版本内有效；保留原始段落用于核对旧译文；新规范文本有明确映射 |
| `flatText`/DOM Range 提取选区，`indexOf(quote)` 恢复 | 复用即时选区、高亮能力；更换持久范围保存和解析机制 |
| `api.json` 与 `encryption.key`，AES-256-GCM | 保留现有凭证及密钥保护边界，不将明文迁入普通领域数据；恢复点需能解密验证 |
| `public/examples.json`、示例文件、内置译文 | 公共原件和公共译文只读；个人状态按账号独立；固定示例 ID 与历史版本 |
| localStorage 最后文档 ID | 只用作最近打开记录的提示，不虚构原阅读位置、完成度、访问时间 |
| JSON 临时文件+rename 单文件原子写入 | 多对象写入需要事务或等价可恢复协议；T006 决定实现 |

当前 `store.list` 扫描用户目录中非 `.study.json`、非 `api.json` 的 JSON 文件并假定是文档；不得直接在该目录增加任意领域 JSON 而破坏旧读取。迁移区、正式新存储与旧目录应明确隔离。当前软删除记录仍存在；不得因普通列表不返回它们而遗漏。已有 TXT 由兼容文本分支处理，保留 `.txt` 原件与扩展名，不另造解析器。

## 3. 领域模型（逻辑结构，字段名为建议）

通用原则：服务器生成/校验身份；可写对象携带 `ownerId`、稳定 `id`、`createdAt`、`updatedAt`、`revision`（单调版本号）；不可变快照只需创建信息及版本；时间 UTC ISO 8601，展示按设备时区；新 ID 使用 UUID，旧合法 ID 保留并按账号/来源限定作用域。未声明的可选字段为 null 或明确缺失；不伪造历史信息。涉及软删除的对象另含 `deletedAt`。实际表结构可优化，但下列语义不可改变。

| 实体 | 主要字段/语义 | 约束 |
|---|---|---|
| AccountRef | hallUserId | 大厅为身份权威，不复制密码、不另建注册 |
| Document | id、ownerId（公共原件为空）、visibility(private/public)、name、format(pdf/md/txt)、processingKind(pdf/md)、originalRef、sha256、bytes、createdAt、activeParseId、deletedAt | 私有原件当前账号可见；公共原件只读；原件不可变，名字不作为身份 |
| ParseVersion | id、documentId、originalHash、parserName/version、canonicalSpecVersion、mappingVersion、snapshotHash、status、createdAt | 与原件摘要绑定；发布后不可原地改写；旧版本只读以便追溯 |
| TextSegment | parseId、segmentKey、ordinal、canonicalText、sourceText、sourceMapping、page、literal、mappingQuality | 主键为 parseId+segmentKey；排序确定；PDF 页和字形/坐标或等价映射，Markdown 源区间/渲染映射 |
| Anchor | id、ownerId、documentId、parseId、ranges、quoteSnapshot、context、pageHint、resolutionState、resolvedTarget、revision | 语义对象专属，不通过修复一个引用而改写其他对象；源版本与目标修复记录区分 |
| ReadingPosition | ownerId、documentId、anchor 或页定位、lastOpenedAt、savedAt、sequence/revision | 每账号每文档一条连续位置；引用预览是会话状态，不直接覆盖 |
| Translation | ownerId 或公共只读作用域、documentId、parseId、segmentKey、sourceHash、targetLanguage、text、alignment、alignmentSpecVersion、modelMetadata、status | 同源版本/范围/目标语言仅一份当前有效译文；更新可保留历史；源失效不得假装已对齐 |
| Annotation | id、ownerId、anchorId、style、color、legacyComment（仅迁移兼容，如需）、revision | 六种样式；独立于笔记与引用；仅当前用户显示；样式与分类无强绑定 |
| AnnotationCategory | id、ownerId、name、description、color、defaultStyle、archivedAt、revision | 跨文档；零多分类通过关联记录；默认样式不改历史 |
| Note | id、ownerId、title(nullable)、bodyMarkdown、favorite、createdAt、updatedAt、revision、deletedAt | 正文非空或至少一个有效摘录；标题/标签不足以正式保存；未命名显示标题动态推导 |
| NoteReference | id、ownerId、noteId、anchorId、quoteSnapshot、sourceNameSnapshot（授权范围内）、reflectionMarkdown、sortOrder、revision | 同笔记零多同/跨文档引用；摘录非空；排序独立；保留源失效的合法摘录；不级联删除批注 |
| NoteTag | id、ownerId、name、color、revision | 跨文档，独立于批注分类；无文件夹/持久主题集合 |
| NoteTagLink / AnnotationCategoryLink | ownerId、两端 ID | 唯一组合；删除只解除关联；不允许跨账号 |
| RelationType | id、ownerId 或系统只读作用域、name、description、direction(single/both)、archivedAt、revision | 系统预设相似双向；支持/质疑/补充/延伸/回应单向；个人自定义；使用中方向不可静默改变 |
| NoteRelation | id、ownerId、fromNoteId、toNoteId、typeId、explanation、revision | 禁自连；同类型同向唯一，双向无序对唯一；单向反向及不同类型可共存；允许环 |
| Analysis | id、ownerId、taskType、question、resultMarkdown、modelSnapshot（无密钥）、frameworkSnapshot、sourceSnapshots、createdAt、revision | 用户明确保存才形成历史；引用来源版本；删除分析不删除采纳内容 |
| ReflectionFramework | id、ownerId 或系统只读作用域、name、description、taskType、goal、instructions、steps、outputStructure、contextSuggestion、archivedAt、revision | 系统预设可复制、不可改全局；历史分析保存实际指令快照 |
| AIProvenance | ownerId、assetKind、assetId、analysisId(nullable)、task/model/time/必要来源快照 | 仅确认采纳时记录；删除分析后不影响采纳资产；不保存整份未授权上下文 |
| ReadingTheme | id、ownerId 或系统只读作用域、name、tokens、revision | 预设只读；个人主题可管理；删除当前主题需有效回退 |
| AccountPreference | ownerId、language、globalTheme、readingThemeMode/defaultId、annotationDefaults/palette、defaultTargetLanguage、revision | 账号级；类别与主题定义独立资产 |
| DevicePreference | ownerId+deviceKey、font/size/spacing/width、paneRatios/visibility、home、memoLayout | 设备独立；优先本机账号隔离存储，若服务端保存也按设备分区 |
| LocalDraft | accountKey、objectKind/id 或 draftId、baseRevision、payload、lastLocalSaveAt | 本地草稿，不是正式记录；切账号隔离；无法保护时明确提示 |
| TaskExecution（必要运行态） | ownerId、taskId、kind、authorizedScope、inputVersions、status、requestGeneration、timestamps、errorCategory | 翻译可持久保存成功段；分析临时结果不自动进入历史；运行态最小化及 TTL 留 T006 |
| MutationReceipt / MigrationMap / PurgeLedger | ownerScope、operationId/inputDigest/resultRef；legacyKey/newIds/status；永久删除对象标识、删除序列/时间 | 幂等、迁移追踪、恢复防复活；不保留已清除正文/密钥；保留边界 T006 |

`Anchor` 可以在实现中内嵌于各独立对象，前提是每个语义对象可独立修复、更新和删除。`NoteReference` 保存独立引文快照，即使定位失效也保留；若冗余 anchor.quoteSnapshot，须一致校验。所有源快照只包含用户合法可见的必要材料。公共译文与私人译文不得混写；公共示例的个人位置、批注、引用和分析仍是私人记录。

```mermaid
erDiagram
    DOCUMENT ||--o{ PARSE_VERSION : versions
    PARSE_VERSION ||--o{ TEXT_SEGMENT : contains
    PARSE_VERSION ||--o{ ANCHOR : source
    ANCHOR ||--o| ANNOTATION : locates
    ANCHOR ||--o| NOTE_REFERENCE : locates
    NOTE ||--o{ NOTE_REFERENCE : owns
    NOTE ||--o{ NOTE_TAG_LINK : tagged
    NOTE_TAG ||--o{ NOTE_TAG_LINK : labels
    ANNOTATION ||--o{ ANNOTATION_CATEGORY_LINK : classified
    ANNOTATION_CATEGORY ||--o{ ANNOTATION_CATEGORY_LINK : categorizes
    NOTE ||--o{ NOTE_RELATION : from
    NOTE ||--o{ NOTE_RELATION : "to"
    RELATION_TYPE ||--o{ NOTE_RELATION : defines
    PARSE_VERSION ||--o{ TRANSLATION : source
```

图仅展示主关系，非全部实体；永久删除源后可保留仅含合法摘录的历史引用及失效来源标识，不要求原件或解析版本实体继续存在。`NOTE_RELATION` 的两端是同账号笔记，不是文档/标签/批注。连接图与便签会话可由实体查询派生，无须另造正式资产副本。

## 4. 统一规范文本与持久锚点（P0）

### 4.1 版本契约

- `originalHash` 以原件字节 SHA-256 计算；解析快照对规范序列、源映射及解析参数/版本作稳定序列化摘要。相同原件不表示解析必然相同。
- 每份已发布解析快照确定段落顺序和文本；客户端只在解析输出与当前快照校验一致时按其段落 ID 进行精确定位、翻译和编辑。渲染不一致则明确降级，或生成待验证的新解析版本；不得覆盖旧快照。
- 建议 canonical v1 使用可见语义文本的确定性序列（换行统一 LF；不任意 trim、压缩空白或 NFKC 合并；分段边界明确）；Markdown 语法标记不是可见正文。实现中必须确定 Markdown 渲染文本与 raw 源的映射、PDF 文本顺序和字符/字形映射，记录规范版本。保留旧 raw text 供旧译文核对。实体引用、链接目标、代码、跨节点空白、emoji、组合字符均需 fixture。任何不具备可靠映射的文本不得宣称精确。
- 偏移统一为 JavaScript UTF-16 code unit，零基、半开区间 `[start,end)`；不允许截断 surrogate pair 或用户感知字符边界；UI 选区校验需考虑组合字符。避免使用 DOM 节点索引、页面视觉行号、浏览器像素作为唯一持久标识。
- `sourceText` 与 `canonicalText` 的映射要可回验；PDF 需要稳定页内坐标/字形定位或等价可验证映射，坐标不绑定 zoom/viewport；复杂多栏、扫描或映射不确定时仅页级可读，不编造文本锚点。Markdown 保留源区间及安全渲染的映射；TXT 沿用兼容文本。

### 4.2 锚点结构（示意）

```json
{
  "anchorId": "anchor-uuid",
  "documentId": "doc-uuid",
  "parseId": "parse-v1-uuid",
  "offsetUnit": "utf16",
  "ranges": [
    {"segmentKey": "s12", "start": 18, "end": 35, "exact": "文本范围示意"},
    {"segmentKey": "s13", "start": 0, "end": 8, "exact": "另一段范围示意"}
  ],
  "quoteSnapshot": "用户实际保存的完整摘录",
  "prefix": "选区之前的有限上下文",
  "suffix": "选区之后的有限上下文",
  "pageHint": null,
  "resolutionState": "exact"
}
```

上例仅展示字段与跨段结构，文字为占位，不是可用于范围校验的真实样本。保存时服务器按授权文档/解析版本校验范围、次序、非空及 exact 逐段匹配；完整摘录的显示拼接规则由 canonical 规范固定并校验。选区可能跨段/跨页，所有范围均保留，不仅保存第一段。上下文限长（建议每端 32–64 个 code units，边界安全），只作重定位证据。页面视觉高亮由锚点与当前 DOM/页映射生成；修改字体、字号、栏宽、主题不得改变锚点。位置采用同一范围或合法页级定位，位置高亮关闭不影响保存。

### 4.3 定位与重解析

| 状态 | 行为 |
|---|---|
| exact | 原版本、范围与内容校验一致，可精确跳转 |
| degraded | 有可靠页/段落证据但无法保证文字范围；明示精度，不绘制伪精确批注 |
| ambiguous | 多个候选且证据不足；展示候选/旧引文，等待人工选择 |
| unresolved | 无可靠匹配或源映射不足；保留旧引文，不跳转错误位置 |
| unavailable | 文档在回收站/暂不可访问；仅本人可合法保存的旧摘录可读 |
| deleted | 来源永久删除；保留合法摘录及删除提示，不按同名文件重绑 |

同一版本优先精确范围校验；跨版本用原件一致性、完整引用、上下文、页/段落映射综合验证。唯一文本匹配不是自动跨版本成功的充分条件；只有映射与上下文证据可靠时自动建立新目标，否则降级/人工修复。重复短语不得取首个候选；跨段重分组允许在规范文本序列上查找。原始引文快照不可静默更改；修复记录旧版本/范围、新目标和时间；明确用户确认，不影响同处其他批注或引用。重新解析发布与当前版本切换必须原子；旧引用、译文、词性和位置分别重验，不能因段落 ID 相同而复用。旧快照清理前核查引用及恢复需求。

### 4.4 译文、词性与双语联动

每次翻译绑定实际发送的 sourceText 摘要、parseId、范围、目标语言、对齐规范版本及请求代次；对齐保存 sourceStart/sourceEnd 和 targetStart/targetEnd，校验界限、顺序及源版本。若模型源文本不是规范文本，需经可靠映射转回 canonical 范围；禁止把 raw Markdown offset 当可见文字 offset。双语联动以有效逻辑范围为准，不按视觉行号硬配。旧译文文本可保存为历史；只有经过源范围、摘要、对齐与映射验证才标为当前有效，缺映射标明无法精确联动。已成功段保存，失败/取消不覆盖旧有效内容。过期任务、被删除文档或版本已变的回写拒绝；显式重译需确认范围。双语 Markdown 导出按原文顺序，未译/失效段标明，不混入笔记。词性缓存绑定 parseId、规范范围、分析版本/语言，独立显示，不形成持久批注；不可靠结果不阻塞阅读。

## 5. 数据一致性与领域操作

| 操作 | 原子边界 / 不变量 |
|---|---|
| 新建纯摘录笔记 | Note、NoteReference、Anchor、幂等回执一起提交；失败无空笔记、孤儿引用 |
| 追加引用 | 校验 noteRevision 和文档权限，重复位置提示并明确确认；追加新 ID、排序、更新时间，不改旧正文/创建时间/关系 |
| 保存笔记 | 正文或至少一条有效摘录（已合法保存但后来源失效仍有效）；不能仅标题标签；正文保留 Markdown 源文 |
| 删除最后有效引用/正文 | 拒绝产生空正式笔记，提示取消或将整笔记回收；引用有思考时可先保存至正文并同事务提交 |
| 独立批注 | 仅创建/修改 Annotation 及自身锚点/分类；纯引用不自动创建批注；颜色/样式/分类各自独立 |
| 标签/分类删除 | 所有相关 link 一起解除（含回收站记录），不删除笔记/标记；改名仅显示更新 |
| 关系创建/编辑 | 同账号、活跃端点、允许类型、正确方向和唯一性校验与写入同事务；反转须明确确认 |
| 关系归档/删除 | 类型归档保留旧边、禁新建；删类型前处理关联；删除边不删笔记；回收期间可独立删除隐藏边 |
| AI 采纳 | 实际预览目标、内容、来源、权限、revision，确认后原子写入；保存分析与采纳为资产分离；拒绝无写入 |
| 文档上传/删除 | 原件字节与元数据发布、配额、索引有可恢复协议；失败不能出现可见半文件；临时文件可安全清理 |

同一对象可在多个入口显示，但只写同一身份。列表、图谱、检索、便签使用同一资产查询；不另存便签副本或自动关系。笔记标签不等于批注分类，图谱只含笔记节点。时间/随机回顾为设备会话中的有序 noteId 列表；新增下一轮纳入、修改不打乱、删除移除、前后返回稳定。

## 6. 生命周期、权限与恢复

- 服务器从认证上下文取得 ownerId，所有查询、直接 ID、下载、索引、导出、AI 检索和修改均校验；客户端 owner 不可信。不存在和无权访问返回不泄露存在性的结果。公共原件例外只读，公共译文只读；登录用户学习资产仍按本人隔离。退出/切换账号清除或隔离界面状态、缓存、草稿和回顾序列。
- 文档软删除：原件、译文、依附标记暂不可见，配额仍计入；独立笔记、引用摘录、关系和保存分析保留，来源 unavailable。恢复原 ID，重新验证锚点；不创建副本。公开原件不可由普通用户删除。
- 文档永久删除：确认影响范围；清理原件、依附解析/译文/批注/位置及派生索引（由可恢复删除流程完成），保留独立笔记及授权摘录和分析，来源 deleted。释放用户原件配额，备份另计；不得通过同名文件复活。
- 笔记软删除：正常列表、便签、图谱与普通搜索隐藏，关联暂保留；所有者可在回收站详情解除标签和关系。恢复同 ID，只显示仍存在的标签关联和两端均有效的边；不存在/已独立删除的不复活。永久删除清理其引用、专属锚点、标签关联和边，不删其他笔记、原件和独立批注。
- 独立批注/引用/标签/类别/边删除遵守各自边界；无需额外用户回收站（文档与笔记才进入回收站）。删除框架、主题、保存分析不删除知识资产。删除当前主题应回退可读主题。
- 永久删除回执与防复活清单独立于普通快照回滚。恢复备份需先在隔离环境重放自备份以来的永久删除记录并清理派生数据，再验证后开放；若缺少完整删除记录/水位，不得直接恢复到生产。保留期、日志、密钥备份和擦除策略由 T006 确定；备份残留与保留期限向用户明确，不声称立即从所有备份消失。

## 7. 并发、草稿与幂等

- 服务端为正式资产事实源。可编辑对象使用单调 revision 与 compare-and-set，不能仅靠毫秒 updatedAt；复合操作校验影响对象的版本，失败返回冲突，保留本地草稿和服务端版。提供手工合并或另存适用对象，不自动覆盖。
- `operationId` 与账号、操作、载荷摘要绑定。同一操作重复请求返回原结果；同 ID 不同载荷拒绝；保存回执和业务写入同事务。过期回执不能允许对已删除资产重新创建。保留期限与客户端重试窗口 T006 确定。
- 位置与普通低风险偏好按最后有效服务端提交，客户端生成请求代次并拒绝同会话迟到请求；跨设备规则需明确，不能用不可信客户端时钟直接覆盖。预览引用不更新连续位置；滚动稳定后提交。设备布局与账号偏好分离。
- 本地草稿以账号+对象/临时 ID+baseRevision 保存。界面区分本地草稿、正在保存、服务端确认、失败、冲突；存储失败/浏览器清理风险明确。草稿恢复时重验账号、版本、删除状态；过期编辑不得复活旧对象。正式保存后只清理相应已提交版本草稿；未提交修改保留。
- 翻译/AI 请求记录授权范围、源版本、任务代次，执行时和回写时重验。明确取消请求与上游确认的差异；不保证上游取消/停止计费。AI 临时结果不是永久历史；已保存分析持久化；采纳为资产保留最少来源和实际内容快照，删除分析不级联删除采纳对象。运行日志/临时保留最小化，具体 TTL T006。

## 8. 存储实现的约束（T006 决定物理方案）

原件继续使用受保护的文件存储是首选。元数据与知识关系需事务、唯一约束、按账号筛选、备份/恢复和幂等支持。现有单文件 rename 不能直接满足跨文件多对象事务；若继续 JSON，必须证明事务、并发、日志恢复和索引一致性等价能力，否则建议选择轻量本地事务型数据库（优先评估 SQLite）。不要求在 T005 引入框架、ORM、向量库、图数据库或外部服务。笔记搜索先考虑普通可控全文检索，知识图谱用关系查询；性能以代表性数据实测决定。原件配额沿用现有 100 份/300MB、单文件 30MB、文本字符/段落与 PDF 页数限制基线，历史数据不得因新增校验被静默删除；准确口径和异常处理 T006 核查。文档回收站配额、恢复与永久删除需要一致计算。保留现有 HTTPS 模型安全策略，额外安全验证归 T006。

## 9. 旧数据迁移（P0；先实现工具与隔离演练，后申请生产授权）

### 9.1 只读盘点与快照

枚举所有账号目录、私有 `.bin/.json/.study.json`、公共示例版本及私人示例 study、配置文件、密钥；读取完整而非普通活跃列表。输出每账号和总体对象数量、文件字节/摘要、孤儿/重复/坏 JSON/缺原件/缺元数据/未知字段/未知格式、笔记类型与删除状态、译文和对齐数量。报告不含正文、密钥、完整私人引文。只读盘点真实数据须另获相应访问授权。建立原件校验清单与一致恢复点，包括加密配置和密钥（受限权限）；实际迁移前冻结写入或实现一致性快照并在切换前短暂停写核对，不做未经验证的在线双写。

### 9.2 原件与解析

- 保留账号 ID、文档 ID、原件 bytes、原名、创建时间、归属、deletedAt；`.txt` 识别原扩展名，`processingKind=md`；公共示例 ID 保留并核对历史原件，不能变成私人上传副本。
- 把已存 segments 作为 `legacy-v1` 不可变证据快照，记录旧字段与摘要；其文本是否真实映射原件必须验证，不能假定可信。新解析与旧快照映射经过源验证后才发布；无法映射保留原件可读及历史记录，报告待修复。
- 区分原件缺失、文件异常、解析歧义、内容校验失败；不在源目录改名/删除/补造文件。异常项隔离并列出处理建议，不把失败计入成功。

### 9.3 笔记/批注映射（重点）

| 旧记录 | 新记录 | 身份/保留规则 |
|---|---|---|
| `kind=note`、正文有效 | 1 Note + 1 NoteReference + 独立 Anchor | 保留旧笔记 ID（若同账号跨文档冲突，确定性映射并记录），正文原值/显示、quote、时间、删除状态；普通引用笔记不生成视觉批注 |
| `kind=annotation`、body 空 | 1 Annotation + Anchor | 保留旧标记 ID，样式 highlighter，颜色尽量保留旧渲染效果；不生成空笔记 |
| `kind=annotation`、body 非空 | 1 Annotation + 1 Note + 1 NoteReference（独立锚点） | 旧 UI 允许编辑批注并填写正文；保留视觉标记和思考，确定性派生笔记/引用 ID，迁移映射记同一旧记录的两类产物，不把后续删除相互级联 |
| 旧软删除 `kind=note` | 同对应映射但笔记为回收态 | 不出现在普通列表；恢复原身份 |
| 旧软删除 `kind=annotation` | 删除态迁移证据/必要 tombstone（不进入活跃批注库） | 不自动生成活跃笔记；有 body 时保留在受限旧迁移快照中，报告是否需恢复为回收态笔记，由用户确认；不擅自恢复已删内容 |
| 异常 kind/body/quote/ID | 映射报告与受限待处理记录 | 不丢弃、不假造、不偷偷活跃化；处理确认后才计入完成 |

旧正文此前通过 `textContent` 显示，不保证是 Markdown。迁移默认保留原字符串，并采用可逆的 plain-text→Markdown 转义使显示含义不改变（保留原始字段作为迁移证据）；不得把原正文中的任意 Markdown/HTML 自动执行或意外改写。无标题、标签和关系均不伪造，标题展示由新规则推导。旧引用仅首 blockId + quote，无 offset；在对应旧段落和跨段候选中验证原件映射、全文及上下文；只有唯一且可靠候选才建立 exact。重复文本、分组变化或多栏歧义保留旧引文与 blockId/pageHint，标记 ambiguous/degraded/unresolved，禁止默认首次匹配。对旧批注修复不自动影响派生笔记的锚点。

### 9.4 译文、配置及位置

- 遍历 translations 与 alignments（含无对应键/旧无对齐），保留原始文本、原块关联与对齐数组。旧段落 text 是实际服务端翻译输入；按其摘要、旧快照、原件映射和目标文本偏移验证。旧版本未记录模型/时间的保持 unknown；目标语言只有能从实际固定翻译通路或内置数据确定时才标注，否则 unknown 并提示，不自动假定用户现配置。保留公共内置译文与个人覆盖层的独立作用域。
- 对齐与来源可靠时迁入当前有效译文；只有源文本可验证但对齐缺失时，保留可读译文并明确无法精确联动；源无法确认则保留历史/待验证状态，不用相同段落 ID 冒充当前有效。迁移不发模型请求，不自动重译、不产生费用；双语导出仍能区分当前有效/未译/失效。
- 保留加密配置及解密所需密钥，验证配置存在及可解密，不输出明文；无配置时不要求配置。原浏览器最后文档 ID 仅在该浏览器同账号打开时合法复用，无法服务端盘点的不造位置/时间。

### 9.5 执行、校验、回退

建议实现独立迁移命令（名称 T006 决定）：`inspect` → `dry-run` → `migrate --target <isolated>` → `verify`。迁移默认禁止指向生产或源路径；显式目标/schemaVersion；旧目录只读。每旧记录以 `ownerScope + sourceDocId + legacyKind + legacyId`（必要时加稳定文件/记录定位）记录唯一映射及摘要、状态、派生 ID，复跑相同输入不重复、变化输入报告冲突；未提交批次可重试，失败不发布部分正式数据。迁移完成后重算每类映射数量：旧活动/已删除 note、空/非空 annotation 分别计数；不能用简单旧笔记总数=新 Note 总数掩盖拆分。每条来源、时间、正文、引文、译文、对齐、归属与原始映射核对；旧异常单列并明确原因。新 schema 版本/迁移运行版本/输入清单/输出摘要一并留档。

隔离演练至少包含：同一段重复词第二处、跨段摘录、带正文的旧批注、已删除记录、公共示例多账号、历史 TXT、新 TXT、无/旧对齐译文、损坏 JSON、缺原件/孤儿、重复迁移、模拟中断、原件字节校验。生成结构化报告及人工抽查清单（默认仅 ID/状态，不泄露正文）。真生产切换前须：验证可恢复备份 → 暂停写入及旧模型任务 → 获取最终一致快照 → 迁移到独立新位置 → 全量校验与关键 E2E → 原子切换应用/数据入口 → 只读冒烟 → 授权恢复写入。未确认的异常及越权/内容丢失/原件摘要不一致为阻塞；锚点歧义可按明确保留/待修复策略列为可接受降级，不能算 exact。切换前保留原应用与数据可恢复版本；恢复写入前可切回旧数据；恢复写入后不可简单回滚旧快照丢失新数据，必须先停止写入、保全新资产、制定增量回迁或修复方案。任何恢复必须重放永久删除记录，避免复活。生产执行、备份保留和恢复演练需另行授权。

## 10. 最小验收门槛与开发移交

| Gate | 证据 | 对应 PRD |
|---|---|---|
| G1 权限与原件 | 两账号/匿名直接 ID 与搜索/导出隔离；公共示例；字节摘要、TXT 兼容 | CORE-001/002/006/007，READ-001/007，E2E-11/12 |
| G2 锚点版本 | 重复/跨段、Markdown 转义/Unicode、扫描/复杂 PDF、字号/栏宽变化，旧版本不可误绑；降级可见 | READ-003/007，ANNOT-001/006，E2E-01/03 |
| G3 独立资产 | 纯正文/纯摘录、多文档追加、删除单引用/标记、同 ID、重复提示、失败无残缺 | REFLECT-001/003/008，ANNOT-003，E2E-04/05 |
| G4 生命周期 | 文档/笔记回收恢复及永久删；回收期删标签/关系后不复活；备份恢复不复活 | CORE-004/005，CONNECT-004，E2E-08/12 |
| G5 并发可靠性 | 同版本冲突保留两端、重复请求幂等、断网草稿、删除后迟到写入拒绝 | CORE-003/008，E2E-09 |
| G6 译文兼容 | 部分有效/未译/失效导出、旧对齐兼容、版本变化、取消语义 | READ-004，CORE-005，E2E-02 |
| G7 迁移可复跑 | 原始清单、映射核对、字节一致、故障注入/回退、带正文批注与删除态、配置解密验证 | CORE-006，E2E-12 |
| G8 后续体验数据约束 | 关系方向/筛选不改资产、稳定便签序列、AI 授权/采纳/历史、账号及设备偏好 | CONNECT-001–004，REFLECT-006/007，AI-001–009，PREF-008，E2E-06/07/10 |

以上为验收计划，不是已执行测试。P0 可靠性随相应能力交付，P1 按依赖分批；不要求提前建设全部 P1 实体。T006 只需明确物理存储、模块/API、事务及版本、解析映射实现、备份/恢复/部署、安全、兼容性能与任务生命周期；T007 拆成可交付批次及回滚门槛。优先复用现有认证、原件、解析/渲染、翻译与测试；禁止未经确认生产迁移、整站重写或更改线上品牌。本文件不修改已确认 PRD，若实现发现冲突，提交最小决策点，而非擅自删减需求。
