# RRC · 技术架构方案

> T006 / v1.0 规划稿 / 2026-12-14 / 基于代码基线 `abaed6407279bbd14b0eed35c4d8ffbbd5a47f0d` / 非代码实施授权、非生产操作授权
>
> 依据：`CURRENT_STATE.md`、`docs/PRD.md`、`docs/DESIGN_SYSTEM.md`、`docs/DATA_MODEL.md`，以及本版本已核对的现有源码、测试、CI 和部署文件。

## 1. 架构结论

**采用渐进式模块化单体：保留 Node.js 原生 HTTP 服务、原生 ES Modules、Vite 前端、PDF.js/Marked、AUFER.SPACE 大厅身份体系和现有文件存储；新增本机 SQLite 作为结构化知识数据的事务事实源。** 不引入微服务、Redis、消息队列、独立图数据库、向量数据库或新的账号体系。

| 决策 | 方案 | 原因 |
|---|---|---|
| 应用形态 | 单体应用，内部按领域拆模块 | 当前单实例、个人及小范围受邀使用；部署简单，避免分布式复杂度 |
| 服务端 | 继续 Node.js HTTP + ES Modules | 当前运行路径、登录代理、限流、模型安全和 systemd 服务可复用 |
| 前端 | 继续原生 JS ES Modules + Vite | 不为数据模型升级引入 React/Next 等框架迁移 |
| 结构化数据 | SQLite，优先评估 `better-sqlite3` | 需要跨实体事务、约束、索引、备份；单机个人产品不需要独立 DB 服务 |
| 原始文件 | 继续受保护的本机文件存储 | PDF/Markdown/TXT 原件不必作为 BLOB 塞入数据库；保留现有路径和权限 |
| 身份 | 沿用大厅服务端验证的 Cookie 身份 | 不复制密码、不创建第二套账号体系 |
| PDF/Markdown 解析 | 保留现有浏览器解析器，保存不可变解析快照 | 避免首轮升级引入服务器端 PDF.js/canvas 运行依赖；重开使用保存快照而不是每次重解析 |
| 搜索 | SQLite 索引/FTS 能力按运行时探测，保留 LIKE 降级 | 中文、英文混合检索；不因 FTS5 tokenizer 不可用而阻断笔记库 |
| 图谱 | 关系表查询后派生局部/全局图谱 | 笔记关系是普通有向/双向关系，不需要图数据库 |
| AI | 复用用户配置的模型通路，抽象任务适配层 | 保持被动助手和主动授权；不自动后台分析 |

架构目标是**降低数据丢失和错误定位风险，而不是扩大基础设施数量**。

## 2. 当前运行基线与约束

当前仓库代码基线：`abaed6407279bbd14b0eed35c4d8ffbbd5a47f0d`。

- `package.json` 要求 Node.js `>=22.12.0`；当前依赖包含 `pdfjs-dist`、`marked`、`dompurify`、`vite`，无数据库驱动。
- `server.mjs` 是 Node 内置 HTTP 服务；通过大厅代理验证 `game_hub` Cookie；`/reader/api` 提供登录、文档、笔记、翻译、配置等接口。
- `store.mjs` 将用户数据写入 `DATA_DIR/<userId>/`，文档原件为 `.bin`，元数据为 `.json`，学习状态为 `.study.json`，加密 API 配置为 `api.json`；`DATA_DIR/encryption.key` 是解密 API 配置所需主密钥。
- 单个 JSON 使用临时文件加 rename；该方式不能提供 Note + Reference + Anchor 等跨对象事务。
- 前端 `src/main.js` 集中处理状态、路由式页面切换、解析、DOM、笔记及 API；`src/segments.js`、`src/precise-highlight.js`、`alignment.mjs` 已有可独立复用的解析/定位/对齐逻辑。
- `test/reader.test.mjs`、`test/study.test.mjs` 使用 `node:test` 和临时目录；CI 已执行测试与构建。
- 生产部署使用 Nginx `/reader/` 反向代理到 `127.0.0.1:3031`，systemd 运行单个 Node 服务；`DATA_DIR=/opt/bilingual-reader/data`，服务仅对数据目录有写权限。

因此本次架构不要求换域名、路径、服务进程管理、认证服务或前端构建系统。

## 3. 目标部署拓扑

```mermaid
flowchart TD
  B[Desktop / Mobile Browser] --> N[Nginx /reader/]
  N --> H[Node.js RRC Modular Monolith]
  H --> I[AUFER.SPACE Hub Identity]
  H --> A[Application Services]
  A --> R[Domain Repositories]
  R --> DB[(SQLite on local disk)]
  A --> FS[Protected Original Files]
  A --> M[User-selected Model Provider]
  DB --> BK[Consistent Backup Job]
  FS --> BK
  KEY[Encryption Key + Encrypted Provider Config] --> BK
```

- SQLite 与应用服务运行在同一台主机的本地持久磁盘；不放在 NFS、SMB、对象存储挂载或云盘同步目录。
- 同一数据库只由该主机上的 RRC 服务进程访问。数据库文件不向浏览器、其他服务或多个主机直接开放。
- 原件通过服务端授权后以流式/文件接口读取；数据库只保存安全相对路径、摘要、大小、格式和生命周期信息。
- 模型服务是用户主动配置的外部依赖，不属于 RRC 数据库或账号体系。
- 备份目标应与生产数据位于不同故障域；具体远端存储供应商不在本方案中指定。

## 4. SQLite 物理存储决策

### 4.1 驱动选择

建议采用 `better-sqlite3`，先在开发机和目标 Linux 主机验证安装与运行，再将准确版本锁入 `package-lock.json`。

不建议直接使用当前 Node `node:sqlite` 作为本项目默认驱动：仓库最低版本包含 Node 22.12，而 Node 22.12 的 SQLite API 仍需 `--experimental-sqlite` 且处于 Active Development；Node 22.13 起虽不再需要该开关，API 仍标记为 experimental。为避免把应用最低运行版本和 systemd 启动参数绑定到实验 API，先选成熟的外部驱动。若未来提高 Node 基线并完成 API 稳定性评估，可重新比较。

`better-sqlite3` 提供同步 prepared statement、事务和备份接口，适合本应用短小、可预测的本地数据事务。同步调用会占用 Node 事件循环，因此所有 SQL 查询必须短、索引明确、分页读取；禁止在数据库事务中执行 PDF 解析、文件大拷贝或模型网络请求。

**版本规则：** 不使用无锁定的浮动依赖。安装前检查 Node 版本、CPU 架构、glibc、预编译二进制可用性；安装后记录 `better-sqlite3` 版本及 `SELECT sqlite_version()` 结果。WAL 模式启用前，要求 SQLite 运行时版本至少为 3.51.3，或经核验包含 SQLite 官方公布的 WAL-reset 修复回移版本；不满足时不得直接启用 WAL，先升级驱动或调整 journal mode。

### 4.2 数据库位置与 PRAGMA

建议数据库文件：`DATA_DIR/rrc.sqlite3`。

连接启动时执行并验证：

```sql
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;
PRAGMA synchronous = FULL;
PRAGMA busy_timeout = 5000;
PRAGMA wal_autocheckpoint = 1000;
```

- `foreign_keys=ON` 必须对每个连接生效；不能只在迁移脚本设置。
- `WAL` 允许读写并发，但 SQLite 仍只有一个写入者；所有连接必须位于同一主机，不能将 WAL 数据库放到网络文件系统。
- 事务保持短小；写冲突返回可识别的重试/冲突错误，不无限等待。
- `synchronous=FULL` 优先保障正式用户数据持久性；若未来基准显示性能有问题，再以故障测试为依据调整，不先降低可靠性。
- 正常关闭服务时关闭 DB 连接并执行必要 checkpoint；不在每次请求后强制 checkpoint。
- 启动时执行 schema 版本检查、外键检查及快速健康检查；数据库损坏或迁移版本不兼容时 fail closed，不静默新建空数据库覆盖旧数据。

### 4.3 SQLite 适用边界

SQLite 适合当前单实例、同机本地磁盘、低到中等写并发的个人产品。若未来出现多实例横向扩展、数据库跨主机访问、持续写锁等待或实测容量超出单机边界，再评估 PostgreSQL；不能仅因“产品变大”提前引入。

## 5. 文件与数据库的边界

### 5.1 目录建议

```text
DATA_DIR/
  rrc.sqlite3                 # 结构化数据主库
  rrc.sqlite3-wal             # SQLite WAL（运行时）
  rrc.sqlite3-shm             # SQLite SHM（运行时）
  encryption.key              # 现有 AES-256-GCM 主密钥，严格保护
  <userId>/
    <documentId>.bin           # 原始 PDF / Markdown / TXT 字节，保持现有路径
    api.json                   # 现有加密模型配置，迁移初期保留格式
  staging/                     # 上传暂存，服务端权限 0700
  migration/                   # 迁移清单、日志和映射报告，不含明文密钥
  backups/                     # 仅在独立受控备份卷不可用时的临时暂存
```

正式备份目录应通过独立 `BACKUP_DIR` 配置指向不同故障域；`DATA_DIR/backups` 只作为短期打包暂存，不能视为可靠的唯一备份。

### 5.2 上传一致性

文件系统和 SQLite 不能组成一个原生原子事务，采用可恢复的两阶段文件发布：

1. 服务端校验身份、文件名、大小、扩展名、PDF 文件头及格式；客户端提交解析快照时，校验结构、版本字段、段落数、范围和摘要。
2. 先写入 `staging/<operationId>.part`，限制权限，完成写入和必要 fsync。
3. 原件发布到用户目录的最终不可变路径（同一文件系统内 rename）。
4. 在短 SQLite 事务内创建 Document、ParseVersion、TextSegment、MutationReceipt。
5. 事务失败时将文件列为孤儿待清理，不产生可见文档；后台清理需先核对 DB 引用并超过安全宽限期。
6. 重试使用同一 operationId 返回原结果，不重复创建文档。

不得把大文件写入 SQLite 事务，也不得先在 DB 中创建可见文档再异步填充原件。

### 5.3 删除一致性

- 软删除只更新数据库生命周期状态，原件不立即 unlink。
- 永久删除先在数据库事务中写入 tombstone / purge ledger 和待清理任务；之后再删除原件及派生文件。
- 清理任务幂等，可重复执行；删除失败保留任务并告警，不把状态伪报为完成。
- 删除源文档时，NoteReference 的 quoteSnapshot 和用户思考保留；来源状态改为 deleted，清理锚点到原件的可用映射，不级联删除独立笔记。
- 任何文件路径必须由服务端根据 ownerId/documentId 构造，禁止信任客户端传入绝对路径。

## 6. 数据访问与应用模块

### 6.1 分层

```mermaid
flowchart TD
  HTTP[HTTP Routes / Request Validation] --> APP[Application Services]
  APP --> DOMAIN[Domain Rules]
  APP --> REPO[Repositories]
  REPO --> SQL[SQLite Adapter]
  APP --> FILES[File Storage Adapter]
  APP --> HUB[Hub Identity Adapter]
  APP --> AI[Model Provider Adapter]
```

- **Routes**：解析 URL、认证、CSRF、限流、请求 schema、响应状态；不直接拼 SQL。
- **Application services**：组织一个用户操作的事务边界，例如创建笔记及其首条引用、追加引用、回收/恢复、采纳 AI 结果。
- **Domain**：锚点校验、关系方向、保存条件、生命周期和所有权规则；不依赖 HTTP 或文件系统。
- **Repositories**：按 owner 过滤的读写查询、prepared statements、分页和 revision 检查。
- **Adapters**：SQLite、原始文件、Hub 身份、模型提供商、备份与任务执行。

### 6.2 建议目录（渐进拆分，不要求一次搬完）

```text
server.mjs
server/
  routes/
    identity.js
    documents.js
    notes.js
    annotations.js
    relations.js
    preferences.js
    ai.js
  application/
    document-service.js
    anchor-service.js
    note-service.js
    annotation-service.js
    relation-service.js
    lifecycle-service.js
    preference-service.js
    ai-service.js
  domain/
    anchor.js
    note.js
    relation.js
    lifecycle.js
  infrastructure/
    db/connection.js
    db/migrations/
    repositories/
    files/document-files.js
    identity/hub.js
    models/provider.js
    backup/
```

前端继续使用 Vite + 原生模块，按功能逐步拆出 `src/features/reader`、`notes`、`annotations`、`graph`、`preferences`、`mobile`、`ai` 和 `src/core/api`。`src/main.js` 先抽 API/state/reader/notes，不进行全站一次性重写；DOM 渲染模块与领域数据模型分离。

## 7. 数据库表、约束和查询

逻辑实体遵循 `DATA_MODEL.md`。物理 schema 可按下表拆分；允许合理合并只读配置表，但不可改变实体独立身份和生命周期。

| 表/集合 | 核心职责 | 关键约束/索引 |
|---|---|---|
| `schema_migrations` | 已执行迁移及 checksum | version 唯一，checksum 不可静默变化 |
| `documents` | 私有/公共原件元数据及状态 | owner + id 复合唯一；原件 hash、状态、创建时间索引 |
| `parse_versions` | 不可变解析快照版本 | document + version 唯一；active parse 必须属于该 document |
| `text_segments` | 规范文本、排序和 sourceMapping | parse + segmentKey 唯一；parse + ordinal 索引 |
| `anchors` | 精确范围、引用快照、定位状态 | owner + id 唯一；source version 与 ranges 校验 |
| `notes` | 独立 Markdown 笔记 | owner + id 唯一；revision、deletedAt、updatedAt 索引 |
| `note_references` | 多来源引用及独立思考 | owner + id 唯一；note 排序索引；来源快照不依赖文档级联删除 |
| `annotations` | 六种视觉批注 | owner + id 唯一；anchor 与 style/color 字段独立 |
| `annotation_categories` / links | 批注语义分类 | owner-scoped 唯一名/关联；删除分类仅删 link |
| `note_tags` / links | 笔记标签 | owner-scoped 唯一名/关联；不与批注分类共表 |
| `relation_types` / `note_relations` | 预设/自定义类型及笔记关系 | 同 owner；方向、反向边、双向无序对按 DATA_MODEL 规则唯一 |
| `translations` | 源版本绑定的译文及对齐 | parse/source hash/target language 组合索引；失效状态可查询 |
| `reading_positions` | 每账号每文档连续位置 | owner + document 唯一；只存逻辑位置，不存像素作为唯一位置 |
| `analyses` / `reflection_frameworks` / provenance | 主动保存分析、模板和采纳来源 | owner-scoped；历史快照不可被模板更新改写 |
| `reading_themes` / preferences | 主题定义、账号偏好、设备布局 | owner + id / deviceKey 唯一；校验 JSON schema/version |
| `task_executions` | AI/翻译任务状态 | owner + taskId 唯一；状态及 TTL 索引 |
| `mutation_receipts` | 写入幂等 | owner + operationId 唯一，payloadHash 不一致拒绝 |
| `migration_map` / `purge_ledger` | 旧数据映射和防复活 | legacy key 唯一；purge sequence 单调 |

所有用户私有表都必须使用服务端认证得到的 ownerId 进行过滤。关键跨表外键采用 `(owner_id, id)` 复合键，防止误连不同账号对象；关系两端、NoteReference 归属、分类/标签链接均需同 owner。永久删除后需保留摘录的引用不对原文 Document 建级联外键；来源状态和快照由引用记录独立保存。

### 7.1 搜索

- 第一版只做笔记标题、Markdown 正文、引用摘录和标签搜索；不做向量检索。
- 若运行时确认 FTS5 可用，优先评估 trigram/Unicode tokenizer 对中英文混合的表现，并建立实际中文、英文、标点和短词测试；短于 tokenizer 最小长度的查询必须有 LIKE/精确匹配回退。
- 若 FTS5 不可用或中文效果不合格，先使用按 owner 分页的 `LIKE` 查询和标签索引；个人规模内以真实数据量基准决定是否优化。
- 搜索索引只包含当前账号可访问的活跃笔记；删除/恢复/改文必须在同事务或可靠索引任务中保持一致。搜索结果和图谱不作为权限判断的替代。

### 7.2 图谱

图谱从 `note_relations` 与当前 owner 的笔记集合派生。局部图谱先取目标笔记及限定跳数邻居；全局图谱按需分页/裁剪，不在首次进入时加载无限量数据。关系语义、方向和唯一性以 domain service 为唯一规则来源；不引入图数据库。

## 8. API、身份与兼容策略

### 8.1 身份

继续使用 `server.mjs` 的 Hub Cookie 服务端校验。客户端不能提交可信 ownerId；所有文档、笔记、引用、标签、关系、AI、搜索、导出和回收站查询均由服务端注入 ownerId 并做资源级权限检查。保持现有 SameSite/HttpOnly/Secure Cookie、CSRF 同源校验和登录限流边界。

### 8.2 API 演进

- 现有 `/reader/api/session`、`/login`、`/logout`、`/public` 和模型配置通路先保持兼容。
- 文档/笔记重构期间新增 `/reader/api/v2/...` 领域 API，避免把旧的 `/documents/:id/notes` 文档附件语义强行改成全局独立笔记。
- v2 写接口使用服务端生成 ID、revision/If-Match 或等价版本字段、`operationId`；重复请求返回原结果，同一 operationId 携带不同 payloadHash 返回冲突。
- API 错误统一包含稳定 error code、可读 message、requestId；不回显内部文件路径、SQL、密钥或其他账号对象存在性。
- 旧 API 在新 UI 全面切换、数据迁移完成和回归测试通过前保留；退役需单独提交，不在迁移中途删除。

### 8.3 关键 API 资源建议

```text
GET/POST       /reader/api/v2/documents
GET            /reader/api/v2/documents/:documentId
GET            /reader/api/v2/documents/:documentId/file
GET            /reader/api/v2/documents/:documentId/parse-versions/:parseId
POST           /reader/api/v2/documents/:documentId/parse-versions
GET/PUT        /reader/api/v2/reading-positions/:documentId
GET/POST       /reader/api/v2/notes
GET/PATCH/DELETE /reader/api/v2/notes/:noteId
POST           /reader/api/v2/notes/:noteId/references
PATCH/DELETE   /reader/api/v2/notes/:noteId/references/:referenceId
GET/POST       /reader/api/v2/annotations
PATCH/DELETE   /reader/api/v2/annotations/:annotationId
GET/POST       /reader/api/v2/relations
PATCH/DELETE   /reader/api/v2/relations/:relationId
GET/PUT        /reader/api/v2/preferences
GET/POST       /reader/api/v2/ai/analyses
POST           /reader/api/v2/ai/tasks/:taskId/cancel
```

以上是资源边界示意，不要求一口气实现所有 endpoint；具体 request/response schema 在相应开发批次与测试中定稿。

## 9. 解析、锚点和翻译实现

### 9.1 解析快照策略

- 继续复用当前浏览器 PDF.js、Marked 解析逻辑，避免把 PDF.js/canvas 运行环境迁入服务端作为首期阻塞。
- 上传时客户端提交原件及带 `parserName`、`parserVersion`、`canonicalSpecVersion`、`mappingVersion` 的解析快照；服务端验证结构、长度、段落顺序、范围合法性、文件摘要、snapshotHash 并持久化不可变 ParseVersion。
- 这意味着服务端负责身份、校验、版本登记和不可变存储，但**不宣称独立证明客户端解析文本完全等同原件**；解析产物视为上传者提交的不可信内容，所有渲染和模型提示仍须按不可信文本处理。用户私人文档之间不共享解析产物。
- 文档重开时读取 activeParseId 对应的已存快照；不得仅因前端 parser 更新就静默重解析或按相同 segment ID 复用旧译文。
- 用户主动触发重新解析时，先生成新 ParseVersion，旧版本保留；新旧版本对比并验证 sourceMapping 后才切换 activeParseId。旧 Anchor/Translation 保留来源版本并进入重验。
- 公共示例的 ParseVersion 与原件版本随仓库发布，个人在示例上产生的笔记/批注/译文仍按账号隔离。

### 9.2 PDF 与 Markdown

- PDF：保留 PDF.js 原页渲染；解析快照保存页码、TextContent item 顺序/索引、文本范围、变换矩阵或等价坐标映射。映射必须与 PDF.js/parser 版本绑定，不绑定当前 viewport、zoom 或屏幕像素。复杂多栏、扫描、无文本层或不可靠排序时只提供页级定位，不制造精确文本锚点；不支持 OCR。
- Markdown：保存原始字节和解析版本；记录 token/raw 源区间、可见规范文本及 sourceMapping。DOM 视觉行只作为交互结果；链接目标、Markdown 标记、实体、代码、换行和空白映射须有固定 fixture。
- TXT：继续保留 `.txt` 格式和历史兼容；内部使用兼容文本处理路径，不因数据库升级改扩展名或丢历史 ID/译文/笔记。
- Unicode：锚点 offset 采用 DATA_MODEL 规定的 UTF-16 code unit、零基半开区间；不允许截断 surrogate pair 或组合字符边界。

### 9.3 锚点服务

`AnchorService` 是唯一的定位校验/修复入口：

1. 创建时校验 owner、document、parseId、segmentKey、range、exact 文本和 sourceMapping。
2. 保存 quoteSnapshot、prefix/suffix、pageHint 和 resolutionState。
3. 同版本只允许精确范围校验；跨版本通过映射、上下文、页码和文本证据判断，不以 `indexOf` 第一处命中。
4. 多候选返回 ambiguous；无证据返回 unresolved/degraded；来源删除返回 unavailable/deleted。
5. 修复需记录旧范围、新范围、操作者、时间和证据；只修改目标 Anchor，不批量改写其他引用。
6. 渲染层通过 Anchor 映射当前 DOM Range/页面文本层；字号、主题、栏宽改变不写回 Anchor。

### 9.4 翻译

继续复用 `model.mjs` 的 HTTPS、公网地址校验、DNS pinning、不跟随重定向、响应大小限制和结构校验。Translation 必须绑定 parseId、sourceHash、targetLanguage、alignmentSpecVersion 和任务代次。模型请求在事务外执行；回写前重新检查文档状态、parseId、源摘要和 task generation，过期结果拒绝。已有效译文不因失败或取消被覆盖。用户更改 API endpoint 仍须重新提供 key。

## 10. 任务执行、并发与草稿

- 普通资产写入：SQLite 事务 + revision compare-and-set；旧 revision 返回 409 并保留客户端草稿。
- 重试写入：`operationId + payloadHash` 唯一；服务端在同一事务记录 receipt 和资产写入。
- 翻译/AI：外部网络调用不包在 SQLite transaction；任务表记录最少必要状态、owner、来源版本、授权范围、任务代次和错误类别。
- 首期不部署 Redis/BullMQ/外部消息队列；单进程内设有界并发。服务重启后未完成任务标记 interrupted/unknown，不自动重发可能计费的请求；用户主动重试。
- 取消区分 `cancel_requested` 与 `cancelled`；仅当 provider/本地执行确认后才显示真正取消，浏览器关闭不代表上游终止。
- 临时 AI 结果与已主动保存 Analysis 分离；只保留 PRD 要求的必要短期任务状态，TTL 由部署配置设定并清理，不记录完整授权上下文或密钥。
- LocalDraft 存浏览器本地，按 owner/account key 隔离并带 baseRevision；切账号清理界面状态；本地草稿不冒充服务器保存。

## 11. 备份、恢复和数据导出

### 11.1 服务端自动备份

每日备份作为初始建议，不在未测量容量前承诺保留期限或 RPO/RTO。备份必须包括：

- SQLite 一致性快照（优先驱动支持的 SQLite Online Backup API，不在 WAL 运行时直接复制单个 `.db` 文件）。
- 对应快照引用的原件 `.bin` 文件和必要版本/映射元数据。
- `encryption.key` 的受控加密备份，以及 `api.json` 等加密配置；不得把明文主密钥放入普通备份包。
- 备份 manifest：时间、schema version、应用 commit、文件相对路径、SHA-256、大小、快照标识、完成状态。
- 备份完成后验证数据库可打开、`PRAGMA integrity_check`、外键检查、原件摘要及密钥恢复测试。

在线 DB backup 本身可以取得一致数据库快照，但数据库与原件文件仍需应用级一致性屏障：备份期间暂停上传、永久删除和解析版本切换，或使用不可变文件+快照清单保证文件集合一致。备份目标必须位于不同故障域；备份失败告警，不得更新“最后成功备份”时间。

### 11.2 恢复

恢复先进入隔离目录/主机：验证 DB integrity、schema、外键、原件摘要、加密配置解密能力和应用版本；重放 purge ledger，防止备份中已永久删除的内容复活；完成 E2E 冒烟后再由授权人员切换。恢复操作不能覆盖当前生产目录作为第一步。

### 11.3 用户主动导出

用户导出只包含本人有权访问的文档/笔记/引用/批注/标签/关系/偏好等选择范围；不包含 API key、encryption.key、其他账号数据、内部路径或未授权 AI 上下文。导出应生成 manifest 和校验摘要；失败时保留用户资产且明确报告。

## 12. 安全与隐私

- 每个 repository 方法要求 server-derived ownerId；owner 条件必须进入 SQL 查询，不在查询后仅靠前端过滤。
- 私有对象直接 ID、搜索、图谱、导出、AI 上下文和附件下载同样做 owner 检查；不存在与无权访问对外返回相同类别错误。
- SQL 一律 prepared statements；禁止拼接用户输入到 SQL/排序字段。
- 文件名只用于展示；路径由 UUID 与 ownerId 构造并做 resolve/containment 检查。
- 保持当前 Hub Cookie HttpOnly/SameSite/Secure、CSRF 同源校验、登录限流、API 配置加密、模型 endpoint HTTPS/公网地址验证。
- 日志只记录 requestId、操作类别、状态、耗时、对象 ID 的必要脱敏形式；不记录笔记正文、完整引用、原文、模型密钥、Cookie 或 AI 全上下文。
- AI 请求前展示目的、模型服务、实际材料范围；上下文候选可删减；用户确认前不外发；AI 建议不得绕过权限或直接写资产。
- 数据库、原件、暂存、备份和密钥目录使用最小权限；Git 不提交 data、数据库、原件、密钥和备份。

## 13. 测试、发布与运维

### 13.1 测试层

| 层 | 必测内容 |
|---|---|
| Domain unit | 保存条件、关系方向、Anchor 状态迁移、删除/恢复规则、偏好 schema |
| Repository integration | SQLite 约束、事务回滚、复合 owner 外键、revision 冲突、幂等、分页和索引 |
| HTTP integration | Hub identity、CSRF、owner isolation、API schema、错误语义、文件下载 |
| Parser fixtures | Markdown 源映射、PDF item mapping、TXT 兼容、Unicode、重复短语、跨段选区 |
| Migration fixtures | 旧 `.json/.study.json`、软删除、带正文 annotation、public example 多用户、旧译文/无对齐、损坏/孤儿、重复运行、中断恢复 |
| Backup/restore | WAL 在线备份、DB integrity、原件 SHA-256、密钥恢复、purge ledger 重放 |
| E2E | PRD E2E-01–12；移动端至少 iOS Safari/Android 代表机真测 |

继续使用现有 `node:test` 做单元、repository 和 HTTP 集成测试。浏览器 E2E 是否引入 Playwright，在首个完整端到端功能批次前用当前 CI 环境验证成本后决定；不为 T006 文档阶段引入依赖。

### 13.2 CI

现有 workflow 已运行 `npm test` 和 `npm run build`。升级后增加：

- `npm ci` + native SQLite module import smoke test。
- SQLite runtime version / required compile features 检查。
- 所有 schema migration 从空库顺序应用测试，以及上一 schema 版本升级测试。
- migration fixture dry-run + verify；CI 只使用合成数据。
- `PRAGMA integrity_check`、`foreign_key_check` 和关键 owner isolation tests。

### 13.3 发布方式

- 继续 `master` + 独立分支 + PR；规划文档与代码分别提交。
- 新数据库和旧 JSON 在开发/隔离环境先验证，不在开发过程中连接生产 DATA_DIR。
- systemd 保持单实例；数据库、WAL/SHM 和暂存目录都必须位于服务用户 `ReadWritePaths` 覆盖的本地数据目录。
- 部署先发布可读新 schema 的代码，再进行显式迁移；服务启动不能自动对真实用户数据做不可逆迁移。
- 健康检查确认 DB 可读写、schema 版本正确、原件路径可访问；不把真实文档内容写入健康响应。
- 生产切换、数据迁移、备份策略启用和任何清理操作必须另行获得明确授权。

## 14. 容量与性能验证

不凭空承诺加载时延。按当前兼容上限建立代表样本：100 份文档/账号、300MB 原件、单 PDF 80 页、Markdown 40 万字符、最多 10,000 segments/上传和大量笔记/引用关系。测试：打开文档、查询笔记库、按标签筛选、图谱局部查询、批量导入迁移、数据库备份、回收站列表及多设备冲突。

若同步 SQL 或索引重建阻塞事件循环，先缩小查询、分页、拆批或移入 worker；不立即引入微服务。若持续并发写入、数据库锁等待或多实例要求超出 SQLite 设计边界，才评估 PostgreSQL。

## 15. 关键决策记录

| ADR | 决策 | 备选方案 | 重新评估条件 |
|---|---|---|---|
| ADR-01 | 模块化单体，不换前后端框架 | React/Next、微服务 | 真实复杂度或协作规模证明必要 |
| ADR-02 | SQLite + better-sqlite3 | JSON、node:sqlite、PostgreSQL | 目标主机兼容性、运行时版本或并发实测不满足 |
| ADR-03 | 原件文件存储，结构化数据入 DB | 文件全存 DB / 对象存储 | 原件规模、远端部署或共享访问需求改变 |
| ADR-04 | 保存浏览器解析快照，重开不隐式重解析 | 服务端 PDF 全量解析 | 需要独立验证原件映射或多客户端解析一致性时 |
| ADR-05 | 单进程任务执行 + DB 状态 | Redis/BullMQ/外部队列 | 持续任务量/可靠性实测需要独立 worker |
| ADR-06 | 图谱由关系表派生 | 图数据库 | 图查询复杂度和规模有真实证据 |
| ADR-07 | FTS 探测 + 降级搜索 | 独立搜索服务/向量库 | 真实检索规模和质量要求超出现有能力 |

## 16. 本阶段明确不做

- 不改线上品牌名、URL、Nginx 路径或 AUFER.SPACE 账号体系。
- 不重写整个前端，不迁移到 React/Next，不把现有 CSS/原型直接当生产组件。
- 不新增 PostgreSQL、Redis、消息队列、向量库、图数据库或容器编排。
- 不在 T006 阶段读取生产私有数据、创建真实数据库、迁移/删除文件、修改 systemd/Nginx 或重启服务。
- 不因解析器升级静默覆盖旧解析版本、旧译文、旧锚点。
- 不自动将全部历史数据视为精确定位成功；无法证明的旧引用保留并标记待修复。

本文件是技术架构规划，不是代码实施或生产授权。开发批次与验收门槛见 `IMPLEMENTATION_PLAN.md`。

## 17. 参考资料

- [Node.js v22.12 SQLite API（仍需 experimental flag）](https://nodejs.org/download/release/v22.12.0/docs/api/sqlite.html)
- [Node.js v22.13 CLI 历史（SQLite 不再要求 flag，但仍为 experimental）](https://nodejs.org/download/release/v22.13.0/docs/api/cli.html)
- [better-sqlite3 README](https://github.com/WiseLibs/better-sqlite3/blob/master/README.md)
- [SQLite WAL 模式与并发边界](https://www.sqlite.org/wal.html)
- [SQLite Online Backup API](https://www.sqlite.org/backup.html)
- [SQLite WAL-reset bug 修复说明](https://www.sqlite.org/wal.html#the_wal_reset_bug)
- [PDF.js Node.js 示例](https://github.com/mozilla/pdf.js/blob/master/examples/node/getinfo.mjs)
