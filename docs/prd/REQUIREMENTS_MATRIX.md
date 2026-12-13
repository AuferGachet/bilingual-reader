# RRC · 需求追踪矩阵

> T003-D-FINAL · v1.1 正式版 · 2026-12-13 · 产品负责人已确认，独立评审通过 · 实施授权：无

共 58 项基础/核心需求，P0 22 项、P1 36 项，356 条模块验收。P2 为条目内增强范围，另见总纲。交叉引用不是严格施工依赖。

| 需求 | 优先级 | 页面 | 关联需求 | 验收编号 | 决策来源 / 审查 |
|---|---|---|---|---|---|
| [CORE-001](CORE.md#core-001) 账号与身份认证 | P0 | S01 | — | CORE-001-AC01–AC05 | T003-A 基础能力；T003-B C12、C07 |
| [CORE-002](CORE.md#core-002) 用户数据隔离 | P0 | 全局 | [CORE-001](CORE.md#core-001) | CORE-002-AC01–AC04 | T003-A 基础能力；T003-B C12、C07 |
| [CORE-003](CORE.md#core-003) 可靠保存与一致性 | P0 | 全局 | [CORE-002](CORE.md#core-002) | CORE-003-AC01–AC06 | T003-A 基础能力；T003-B C12、C06 |
| [CORE-004](CORE.md#core-004) 回收站、删除与恢复 | P0 | S01/R01/F01/F02/C01 | [CORE-002](CORE.md#core-002)、[CORE-003](CORE.md#core-003) | CORE-004-AC01–AC07 | T003-A 基础能力；T003-B C12、C01、C04、C07、C11 |
| [CORE-005](CORE.md#core-005) 自动备份与用户导出 | P0 | S01 | [CORE-002](CORE.md#core-002)、[CORE-004](CORE.md#core-004)、[READ-004](READ.md#read-004) | CORE-005-AC01–AC07 | T003-A 基础能力；T003-B C12、C11。R02 双语文档与笔记分别导出 |
| [CORE-006](CORE.md#core-006) 现有数据兼容与迁移 | P0 | 全局 | [CORE-003](CORE.md#core-003)、[CORE-005](CORE.md#core-005)、[READ-007](READ.md#read-007) | CORE-006-AC01–AC07 | T003-A 基础能力；T003-B C12。F01 历史 TXT 及关联资产迁移，升级保留上传能力 |
| [CORE-007](CORE.md#core-007) 安全与隐私 | P0 | 全局 | [CORE-002](CORE.md#core-002) | CORE-007-AC01–AC06 | T003-A 基础能力；T003-B C12 |
| [CORE-008](CORE.md#core-008) 在线同步与本地草稿保护 | P0 | 全局 | [CORE-003](CORE.md#core-003) | CORE-008-AC01–AC07 | T003-A 基础能力；T003-B C12、C06 |
| [READ-001](READ.md#read-001) 文档库、私人书桌与阅读记录 | P1 | H01/R01/R03 | [CORE-001](CORE.md#core-001)、[CORE-002](CORE.md#core-002)、[READ-007](READ.md#read-007) | READ-001-AC01–AC07 | T003-A 阅读空间；T003-B C12、C07、C11。F01 保留 TXT 上传、阅读及管理 |
| [READ-002](READ.md#read-002) 阅读工作台与多栏联动 | P1 | R02 | [READ-007](READ.md#read-007)、[READ-003](READ.md#read-003)、[READ-004](READ.md#read-004)、[PREF-006](PREFERENCES.md#pref-006) | READ-002-AC01–AC06 | T003-A 阅读空间；T003-B C12 |
| [READ-003](READ.md#read-003) 精确阅读位置与恢复 | P1 | H01/R02/R03 | [READ-007](READ.md#read-007)、[CORE-008](CORE.md#core-008) | READ-003-AC01–AC11 | T003-A 阅读空间；T003-B C12、C03、C06 |
| [READ-004](READ.md#read-004) 按需翻译与双语对齐 | P1 | R02 | [READ-007](READ.md#read-007)、[AI-001](AI.md#ai-001)、[AI-002](AI.md#ai-002)、[AI-007](AI.md#ai-007)、[CORE-005](CORE.md#core-005) | READ-004-AC01–AC09 | T003-A 阅读空间；T003-B C12、C03、C05。R02 双语 Markdown 导出 |
| [READ-005](READ.md#read-005) 名词、动词语言辅助 | P1 | R02 | [READ-007](READ.md#read-007)、[AI-002](AI.md#ai-002)、[PREF-005](PREFERENCES.md#pref-005) | READ-005-AC01–AC06 | T003-A 阅读空间；T003-B C12、C03、C05 |
| [READ-006](READ.md#read-006) 阅读外观与排版 | P1 | R02/S01 | [PREF-001](PREFERENCES.md#pref-001)、[PREF-002](PREFERENCES.md#pref-002)、[PREF-004](PREFERENCES.md#pref-004)、[PREF-005](PREFERENCES.md#pref-005) | READ-006-AC01–AC04 | T003-A 阅读空间；T003-B C12 |
| [READ-007](READ.md#read-007) 格式、解析及来源身份 | P0 | R01/R02 | [CORE-003](CORE.md#core-003)、[CORE-006](CORE.md#core-006) | READ-007-AC01–AC08 | T003-A 阅读空间；T003-B C12、C03。F01 新旧 TXT 兼容阅读与重开 |
| [ANNOT-001](ANNOTATION.md#annot-001) 精确持久批注与统一锚点 | P0 | R02 | [READ-007](READ.md#read-007)、[CORE-003](CORE.md#core-003) | ANNOT-001-AC01–AC05 | T003-A 批注系统；T003-B C12、C03 |
| [ANNOT-002](ANNOTATION.md#annot-002) 标记样式与个人语义分类 | P1 | R02/S01 | [ANNOT-001](ANNOTATION.md#annot-001)、[CORE-002](CORE.md#core-002) | ANNOT-002-AC01–AC08 | T003-A 批注系统；T003-B C12。F02 AC01 首期必验全部六种样式及自定义颜色 |
| [ANNOT-003](ANNOTATION.md#annot-003) 批注、引用与笔记独立 | P0 | R02/F02 | [ANNOT-001](ANNOTATION.md#annot-001)、[REFLECT-001](REFLECT.md#reflect-001)、[REFLECT-003](REFLECT.md#reflect-003) | ANNOT-003-AC01–AC07 | T003-A 批注系统；T003-B C12、C02 |
| [ANNOT-004](ANNOTATION.md#annot-004) 批注浏览与独立显示 | P1 | R02 | [ANNOT-002](ANNOTATION.md#annot-002)、[ANNOT-003](ANNOTATION.md#annot-003) | ANNOT-004-AC01–AC05 | T003-A 批注系统；T003-B C12 |
| [ANNOT-005](ANNOTATION.md#annot-005) 批注编辑与删除 | P1 | R02 | [ANNOT-001](ANNOTATION.md#annot-001)、[ANNOT-002](ANNOTATION.md#annot-002)、[CORE-004](CORE.md#core-004) | ANNOT-005-AC01–AC05 | T003-A 批注系统；T003-B C12、C04 |
| [ANNOT-006](ANNOTATION.md#annot-006) 失效识别与人工修复 | P0 | R02/F02 | [ANNOT-001](ANNOTATION.md#annot-001)、[READ-007](READ.md#read-007)、[CORE-006](CORE.md#core-006) | ANNOT-006-AC01–AC05 | T003-A 批注系统；T003-B C12、C03 |
| [REFLECT-001](REFLECT.md#reflect-001) 统一独立笔记 | P0 | F01/F02/F03/F04/R02 | [CORE-003](CORE.md#core-003)、[CORE-004](CORE.md#core-004) | REFLECT-001-AC01–AC05 | T003-A 独立笔记；T003-B C12、C01 |
| [REFLECT-002](REFLECT.md#reflect-002) 轻量 Markdown 编辑 | P1 | F02/F04 | [REFLECT-001](REFLECT.md#reflect-001)、[CORE-003](CORE.md#core-003) | REFLECT-002-AC01–AC06 | T003-A 独立笔记；T003-B C12、C02 |
| [REFLECT-003](REFLECT.md#reflect-003) 多来源独立引用列表 | P0 | F02/R02 | [REFLECT-001](REFLECT.md#reflect-001)、[READ-007](READ.md#read-007)、[ANNOT-001](ANNOTATION.md#annot-001) | REFLECT-003-AC01–AC07 | T003-A 独立笔记；T003-B C12、C02、C03。R03 仅 AC07 为 P2 条件验收，不阻塞 P0 |
| [REFLECT-004](REFLECT.md#reflect-004) 标签、笔记库及检索 | P1 | F01 | [REFLECT-001](REFLECT.md#reflect-001)、[CORE-002](CORE.md#core-002) | REFLECT-004-AC01–AC07 | T003-A 独立笔记；T003-B C12 |
| [REFLECT-005](REFLECT.md#reflect-005) 随手记 | P1 | H01/F04/R02 | [REFLECT-001](REFLECT.md#reflect-001)、[REFLECT-003](REFLECT.md#reflect-003)、[CORE-003](CORE.md#core-003) | REFLECT-005-AC01–AC06 | T003-A 独立笔记；T003-B C12、C01 |
| [REFLECT-006](REFLECT.md#reflect-006) 便签盒与稳定回顾序列 | P1 | F03 | [REFLECT-001](REFLECT.md#reflect-001)、[REFLECT-004](REFLECT.md#reflect-004) | REFLECT-006-AC01–AC10 | T003-A 独立笔记；T003-B C12、C06、C08 |
| [REFLECT-007](REFLECT.md#reflect-007) 主动分享与单笔记导出 | P1 | F03/F02 | [REFLECT-001](REFLECT.md#reflect-001)、[CORE-002](CORE.md#core-002)、[CORE-005](CORE.md#core-005) | REFLECT-007-AC01–AC06 | T003-A 独立笔记；T003-B C12、C08 |
| [REFLECT-008](REFLECT.md#reflect-008) 笔记生命周期与草稿 | P0 | F01/F02/F04 | [CORE-003](CORE.md#core-003)、[CORE-004](CORE.md#core-004)、[CORE-008](CORE.md#core-008)、[REFLECT-001](REFLECT.md#reflect-001) | REFLECT-008-AC01–AC06 | T003-A 独立笔记；T003-B C12、C04 |
| [CONNECT-001](CONNECT.md#connect-001) 笔记关系及自定义类型 | P1 | C01/F02 | [REFLECT-001](REFLECT.md#reflect-001)、[CORE-002](CORE.md#core-002) | CONNECT-001-AC01–AC08 | T003-A 知识关联；T003-B C12、C09 |
| [CONNECT-002](CONNECT.md#connect-002) 局部图谱与关系探索 | P1 | C01/C02/F02 | [CONNECT-001](CONNECT.md#connect-001) | CONNECT-002-AC01–AC06 | T003-A 知识关联；T003-B C12 |
| [CONNECT-003](CONNECT.md#connect-003) 全局图谱与筛选 | P1 | C02 | [CONNECT-001](CONNECT.md#connect-001)、[CONNECT-002](CONNECT.md#connect-002) | CONNECT-003-AC01–AC07 | T003-A 知识关联；T003-B C12 |
| [CONNECT-004](CONNECT.md#connect-004) 关系完整性及个人图谱权限 | P0 | C01/C02/F02 | [CORE-002](CORE.md#core-002)、[CORE-004](CORE.md#core-004)、[CONNECT-001](CONNECT.md#connect-001) | CONNECT-004-AC01–AC07 | T003-A 知识关联；T003-B C12、C04、C09 |
| [AI-001](AI.md#ai-001) 个人模型配置与调用 | P0 | S01/R02 | [CORE-001](CORE.md#core-001)、[CORE-007](CORE.md#core-007) | AI-001-AC01–AC05 | T003-A 阅读与思考助手；T003-B C12 |
| [AI-002](AI.md#ai-002) 灵活上下文与明确授权 | P0 | R02/F01/F02/C01 | [CORE-002](CORE.md#core-002)、[CORE-007](CORE.md#core-007)、[READ-007](READ.md#read-007) | AI-002-AC01–AC06 | T003-A 阅读与思考助手；T003-B C12、C05 |
| [AI-003](AI.md#ai-003) 预设分析任务 | P1 | R02/F01/F02/C01 | [AI-001](AI.md#ai-001)、[AI-002](AI.md#ai-002)、[AI-005](AI.md#ai-005) | AI-003-AC01–AC05 | T003-A 阅读与思考助手；T003-B C12 |
| [AI-004](AI.md#ai-004) 自定义提问与连续反思 | P1 | R02/F02/F01/C01 | [AI-002](AI.md#ai-002)、[AI-003](AI.md#ai-003) | AI-004-AC01–AC05 | T003-A 阅读与思考助手；T003-B C12、C10 |
| [AI-005](AI.md#ai-005) 结果与来源追溯 | P0 | R02/F02/F01 | [READ-007](READ.md#read-007)、[AI-002](AI.md#ai-002) | AI-005-AC01–AC05 | T003-A 阅读与思考助手；T003-B C12、C03 |
| [AI-006](AI.md#ai-006) 结果采纳与资产写入 | P0 | R02/F02/C01 | [AI-005](AI.md#ai-005)、[REFLECT-001](REFLECT.md#reflect-001)、[CONNECT-004](CONNECT.md#connect-004) | AI-006-AC01–AC06 | T003-A 阅读与思考助手；T003-B C12、C05 |
| [AI-007](AI.md#ai-007) 任务状态、失败与取消 | P0 | R02/F02/F01/C01 | [AI-001](AI.md#ai-001)、[AI-002](AI.md#ai-002)、[CORE-003](CORE.md#core-003) | AI-007-AC01–AC06 | T003-A 阅读与思考助手；T003-B C12、C05 |
| [AI-008](AI.md#ai-008) 主动保存的分析历史 | P1 | F01/F02/R02 | [AI-005](AI.md#ai-005)、[AI-006](AI.md#ai-006)、[CORE-002](CORE.md#core-002) | AI-008-AC01–AC07 | T003-A 阅读与思考助手；T003-B C12、C04、C05、C10 |
| [AI-009](AI.md#ai-009) 系统预设与个人反思框架 | P1 | S01/AI任务入口 | [AI-003](AI.md#ai-003)、[AI-002](AI.md#ai-002)、[CORE-008](CORE.md#core-008) | AI-009-AC01–AC08 | T003-A 阅读与思考助手；T003-B C12、C10 |
| [PREF-001](PREFERENCES.md#pref-001) 全局深浅主题 | P1 | S01/全局 | [CORE-008](CORE.md#core-008) | PREF-001-AC01–AC04 | T003-A 个性化设置；T003-B C12 |
| [PREF-002](PREFERENCES.md#pref-002) 独立阅读主题 | P1 | S01/R02 | [PREF-001](PREFERENCES.md#pref-001)、[READ-007](READ.md#read-007) | PREF-002-AC01–AC05 | T003-A 个性化设置；T003-B C12 |
| [PREF-003](PREFERENCES.md#pref-003) 个人阅读主题管理 | P1 | S01 | [PREF-002](PREFERENCES.md#pref-002)、[CORE-008](CORE.md#core-008) | PREF-003-AC01–AC06 | T003-A 个性化设置；T003-B C12 |
| [PREF-004](PREFERENCES.md#pref-004) 字体与排版 | P1 | S01/R02 | [READ-006](READ.md#read-006)、[CORE-008](CORE.md#core-008) | PREF-004-AC01–AC06 | T003-A 个性化设置；T003-B C12 |
| [PREF-005](PREFERENCES.md#pref-005) 批注及语言辅助偏好 | P1 | S01/R02 | [ANNOT-002](ANNOTATION.md#annot-002)、[ANNOT-004](ANNOTATION.md#annot-004)、[READ-005](READ.md#read-005) | PREF-005-AC01–AC04 | T003-A 个性化设置；T003-B C12。F02 六种默认样式可选，历史批注不变 |
| [PREF-006](PREFERENCES.md#pref-006) 工作空间及默认首页 | P1 | H01/S01/R02/F03 | [READ-002](READ.md#read-002)、[REFLECT-006](REFLECT.md#reflect-006) | PREF-006-AC01–AC06 | T003-A 个性化设置；T003-B C12 |
| [PREF-007](PREFERENCES.md#pref-007) 语言与国际化 | P1 | 全局 | [CORE-008](CORE.md#core-008) | PREF-007-AC01–AC04 | T003-A 个性化设置；T003-B C12 |
| [PREF-008](PREFERENCES.md#pref-008) 账号偏好与设备布局同步 | P0 | S01 | [CORE-008](CORE.md#core-008)、[CORE-002](CORE.md#core-002) | PREF-008-AC01–AC06 | T003-A 个性化设置；T003-B C12、C06 |
| [MOBILE-001](MOBILE.md#mobile-001) 移动入口及导航 | P1 | F03/F04/R01/F01/C01 | [PREF-006](PREFERENCES.md#pref-006)、[CORE-001](CORE.md#core-001) | MOBILE-001-AC01–AC04 | T003-A 移动端体验；T003-B C12 |
| [MOBILE-002](MOBILE.md#mobile-002) 触摸便签盒 | P1 | F03 | [REFLECT-006](REFLECT.md#reflect-006) | MOBILE-002-AC01–AC06 | T003-A 移动端体验；T003-B C12、C08 |
| [MOBILE-003](MOBILE.md#mobile-003) 移动回顾模式 | P1 | F03 | [REFLECT-006](REFLECT.md#reflect-006)、[MOBILE-002](MOBILE.md#mobile-002) | MOBILE-003-AC01–AC05 | T003-A 移动端体验；T003-B C12、C08 |
| [MOBILE-004](MOBILE.md#mobile-004) 移动快速新建 | P1 | F03/F04 | [REFLECT-005](REFLECT.md#reflect-005)、[REFLECT-002](REFLECT.md#reflect-002)、[CORE-003](CORE.md#core-003) | MOBILE-004-AC01–AC06 | T003-A 移动端体验；T003-B C12、C01 |
| [MOBILE-005](MOBILE.md#mobile-005) 阅读摘录新建或追加 | P1 | R02/F02 | [REFLECT-001](REFLECT.md#reflect-001)、[REFLECT-003](REFLECT.md#reflect-003)、[ANNOT-003](ANNOTATION.md#annot-003) | MOBILE-005-AC01–AC09 | T003-A 移动端体验；T003-B C12、C01、C02 |
| [MOBILE-006](MOBILE.md#mobile-006) 全局随手记与移动阅读 | P1 | F04/R02/全局 | [REFLECT-005](REFLECT.md#reflect-005)、[READ-002](READ.md#read-002)、[MOBILE-004](MOBILE.md#mobile-004) | MOBILE-006-AC01–AC06 | T003-A 移动端体验；T003-B C12 |
| [MOBILE-007](MOBILE.md#mobile-007) 移动截图及分享 | P1 | F03/F02 | [REFLECT-007](REFLECT.md#reflect-007) | MOBILE-007-AC01–AC05 | T003-A 移动端体验；T003-B C12、C08 |
| [MOBILE-008](MOBILE.md#mobile-008) 移动笔记与关系浏览 | P1 | F01/F02/C01/C02 | [REFLECT-004](REFLECT.md#reflect-004)、[CONNECT-002](CONNECT.md#connect-002) | MOBILE-008-AC01–AC05 | T003-A 移动端体验；T003-B C12 |

## 端到端验收追踪

| 场景 | 覆盖需求 |
|---|---|
| E2E-01 跨端连续阅读 | [READ-001](READ.md#read-001)、[READ-002](READ.md#read-002)、[READ-003](READ.md#read-003)、[READ-007](READ.md#read-007)、[CORE-008](CORE.md#core-008)、[PREF-004](PREFERENCES.md#pref-004)、[READ-006](READ.md#read-006)、[PREF-001](PREFERENCES.md#pref-001)、[PREF-002](PREFERENCES.md#pref-002)、[REFLECT-003](REFLECT.md#reflect-003) |
| E2E-02 双语阅读 | [READ-004](READ.md#read-004)、[AI-001](AI.md#ai-001)、[AI-002](AI.md#ai-002)、[AI-007](AI.md#ai-007)、[READ-007](READ.md#read-007)、[CORE-005](CORE.md#core-005) |
| E2E-03 精确批注 | [ANNOT-001](ANNOTATION.md#annot-001)、[ANNOT-002](ANNOTATION.md#annot-002)、[ANNOT-004](ANNOTATION.md#annot-004)、[ANNOT-005](ANNOTATION.md#annot-005)、[ANNOT-006](ANNOTATION.md#annot-006)、[READ-005](READ.md#read-005)、[PREF-005](PREFERENCES.md#pref-005)、[PREF-001](PREFERENCES.md#pref-001)、[READ-003](READ.md#read-003)、[ANNOT-003](ANNOTATION.md#annot-003) |
| E2E-04 多来源笔记 | [REFLECT-001](REFLECT.md#reflect-001)、[REFLECT-002](REFLECT.md#reflect-002)、[REFLECT-003](REFLECT.md#reflect-003)、[ANNOT-003](ANNOTATION.md#annot-003)、[MOBILE-005](MOBILE.md#mobile-005)、[CORE-004](CORE.md#core-004) |
| E2E-05 移动随手记 | [MOBILE-001](MOBILE.md#mobile-001)、[MOBILE-004](MOBILE.md#mobile-004)、[MOBILE-006](MOBILE.md#mobile-006)、[REFLECT-005](REFLECT.md#reflect-005)、[CORE-003](CORE.md#core-003)、[CORE-008](CORE.md#core-008)、[PREF-007](PREFERENCES.md#pref-007) |
| E2E-06 便签回顾与分享 | [REFLECT-004](REFLECT.md#reflect-004)、[REFLECT-006](REFLECT.md#reflect-006)、[REFLECT-007](REFLECT.md#reflect-007)、[MOBILE-002](MOBILE.md#mobile-002)、[MOBILE-003](MOBILE.md#mobile-003)、[MOBILE-007](MOBILE.md#mobile-007) |
| E2E-07 知识关系 | [CONNECT-001](CONNECT.md#connect-001)、[CONNECT-002](CONNECT.md#connect-002)、[CONNECT-003](CONNECT.md#connect-003)、[CONNECT-004](CONNECT.md#connect-004)、[MOBILE-008](MOBILE.md#mobile-008) |
| E2E-08 回收与恢复 | [CORE-004](CORE.md#core-004)、[REFLECT-008](REFLECT.md#reflect-008)、[CONNECT-004](CONNECT.md#connect-004)、[READ-001](READ.md#read-001)、[REFLECT-004](REFLECT.md#reflect-004)、[ANNOT-002](ANNOTATION.md#annot-002) |
| E2E-09 并发及设置同步 | [CORE-003](CORE.md#core-003)、[CORE-008](CORE.md#core-008)、[PREF-001](PREFERENCES.md#pref-001)、[PREF-003](PREFERENCES.md#pref-003)、[PREF-006](PREFERENCES.md#pref-006)、[PREF-008](PREFERENCES.md#pref-008)、[AI-009](AI.md#ai-009) |
| E2E-10 AI 授权与反思 | [AI-001](AI.md#ai-001)、[AI-002](AI.md#ai-002)、[AI-003](AI.md#ai-003)、[AI-004](AI.md#ai-004)、[AI-005](AI.md#ai-005)、[AI-006](AI.md#ai-006)、[AI-007](AI.md#ai-007)、[AI-008](AI.md#ai-008)、[AI-009](AI.md#ai-009) |
| E2E-11 账号隔离 | [CORE-001](CORE.md#core-001)、[CORE-002](CORE.md#core-002)、[CORE-007](CORE.md#core-007)、[CONNECT-004](CONNECT.md#connect-004)、[AI-002](AI.md#ai-002)、[CORE-005](CORE.md#core-005) |
| E2E-12 旧数据与恢复演练 | [CORE-005](CORE.md#core-005)、[CORE-006](CORE.md#core-006)、[CORE-004](CORE.md#core-004)、[READ-007](READ.md#read-007)、[ANNOT-006](ANNOTATION.md#annot-006) |

模块验收为全面性检查；端到端验收为跨模块代表场景，不替代各条 AC。T007 将补充实际实施任务、发布批次、测试证据及结果。