# RRC · 一致性审查与修订记录

> T003-B 用户已确认三项主要修订，并授权其余建议处理；本文件记录 T003-C 落地结果。

## 1. 决策与来源

- 已确认：正文或摘录至少有一项；Markdown 正文 + 独立引用列表；基础可靠性优先，产品体验分阶段完善。
- 其他 C01–C12 修订按用户确认的审查建议合并。
- 上层依据：[现状基线](../../CURRENT_STATE.md)、[产品愿景](../PRODUCT_VISION.md)、[信息架构](../INFORMATION_ARCHITECTURE.md)。
- READ、ANNOTATION、REFLECT 的早期逐字草案没有完整可重取的文本；本版根据会话中确认的选择、可用摘要及基线重建原编号，验收编号统一重编。不得声称逐字保留或已逐条对比原草案。PR 评审应以用户确认的规则核对，若发现遗漏，提出修订，不擅自缩范围。

## 2. 十二项修订

| 编号 | 发现 | 定稿规则 | 涉及需求 | 验收 |
|---|---|---|---|---|
| C01 笔记最小保存条件 | REFLECT 正文必填与 MOBILE 纯摘录冲突 | 正文或有效摘录至少一项；空白只留草稿；删最后内容不生成空笔记。 | [REFLECT-001](REFLECT.md#reflect-001)、[REFLECT-005](REFLECT.md#reflect-005)、[MOBILE-004](MOBILE.md#mobile-004)、[MOBILE-005](MOBILE.md#mobile-005)、[CORE-004](CORE.md#core-004) | E2E-04,E2E-05 |
| C02 轻量 Markdown 与多来源摘录 | 多摘录独立思考易演变成混合块编辑器 | 正文 Markdown + 独立引用列表；引用有可选个人思考、各自来源及顺序。 | [REFLECT-002](REFLECT.md#reflect-002)、[REFLECT-003](REFLECT.md#reflect-003)、[ANNOT-003](ANNOTATION.md#annot-003)、[MOBILE-005](MOBILE.md#mobile-005) | E2E-04 |
| C03 统一定位契约 | 旧段落 ID 与首次匹配不能支持长期引用 | 原件身份、解析版本、规范范围、来源状态共享；不可靠则提示并人工修复。 | [READ-003](READ.md#read-003)、[READ-004](READ.md#read-004)、[READ-005](READ.md#read-005)、[READ-007](READ.md#read-007)、[ANNOT-001](ANNOTATION.md#annot-001)、[ANNOT-006](ANNOTATION.md#annot-006)、[REFLECT-003](REFLECT.md#reflect-003)、[AI-005](AI.md#ai-005) | E2E-01,E2E-02,E2E-03,E2E-04,E2E-12 |
| C04 删除与恢复 | 各模块分散定义，恢复可能复活已删关联 | CORE-004 唯一权威；恢复原身份，仅恢复仍有效且未独立删除的关联；永久删除不复活。 | [CORE-004](CORE.md#core-004)、[REFLECT-008](REFLECT.md#reflect-008)、[ANNOT-005](ANNOTATION.md#annot-005)、[CONNECT-004](CONNECT.md#connect-004)、[AI-008](AI.md#ai-008) | E2E-08,E2E-12 |
| C05 AI 产物保存区别 | 译文自动复用与主动保存分析可能混淆 | 翻译主动生成后保存复用；词性必要缓存；反思仅主动保存；采纳另行确认。 | [READ-004](READ.md#read-004)、[READ-005](READ.md#read-005)、[AI-002](AI.md#ai-002)、[AI-006](AI.md#ai-006)、[AI-007](AI.md#ai-007)、[AI-008](AI.md#ai-008) | E2E-02,E2E-10 |
| C06 同步冲突分级 | 不同数据不应同一覆盖策略 | 正文、批注、引用、关系与框架/主题编辑查版本；低风险状态最后有效提交；设备布局独立，来源跳转不覆盖连续位置。 | [CORE-003](CORE.md#core-003)、[CORE-008](CORE.md#core-008)、[READ-003](READ.md#read-003)、[PREF-008](PREFERENCES.md#pref-008)、[REFLECT-006](REFLECT.md#reflect-006) | E2E-01,E2E-09 |
| C07 公开示例 | CORE 草案将所有文档误作仅所有者可访问 | 保留匿名公开示例，私人学习记录隔离；普通用户不删公共原件。 | [CORE-001](CORE.md#core-001)、[CORE-002](CORE.md#core-002)、[CORE-004](CORE.md#core-004)、[READ-001](READ.md#read-001) | E2E-11 |
| C08 便签盒职责 | REFLECT/MOBILE 分别定义随机规则和分享 | REFLECT 定数据及序列，MOBILE 定触摸/适配；稳定随机序列正向一轮不重复。 | [REFLECT-006](REFLECT.md#reflect-006)、[REFLECT-007](REFLECT.md#reflect-007)、[MOBILE-002](MOBILE.md#mobile-002)、[MOBILE-003](MOBILE.md#mobile-003)、[MOBILE-007](MOBILE.md#mobile-007) | E2E-06 |
| C09 关系方向及类型 | 方向解释及重复管理不统一 | 方向由语义定义；双向端点交换去重；单向反向另计；已使用类型方向不静默更改。 | [CONNECT-001](CONNECT.md#connect-001)、[CONNECT-004](CONNECT.md#connect-004) | E2E-07 |
| C10 AI 历史入口 | 统一管理需求与无独立 AI 聊天中心冲突 | Reflect 次级入口（建议 F05），相关材料可进入；框架管理在 S01，任务入口快捷可达。 | [AI-004](AI.md#ai-004)、[AI-008](AI.md#ai-008)、[AI-009](AI.md#ai-009) | E2E-10 |
| C11 配额与回收站 | 无自动清理会增加占用 | 回收站计入容量；永久删除释放用户配额；备份另计；现有限额待技术核对，不擅自调整。 | [READ-001](READ.md#read-001)、[CORE-004](CORE.md#core-004)、[CORE-005](CORE.md#core-005) | E2E-08 |
| C12 统一优先级 | 模块各自定义 P0 导致可靠性与界面同级 | P0 基础及发布门槛；P1 核心体验；P2 增强可分期；不取消确认功能，T007 定发布批次。 | 全部需求 | E2E-01–12 |

## 3. 定稿中的推导规则（非新增用户选择）

- 纯摘录笔记删去最后有效引用时须避免空正式笔记；引用含个人思考时先提示，允许转入正文。无标题时按正文首行或首段摘录形成显示标题。
- 已确认独立引用，移动摘录归属及高级图谱操作属于可分期增强。基础全局图谱、基本个人主题和个人 AI 框架仍保留 P1。
- 账号级主题默认选择同步；设备首页与字号独立。普通偏好最后有效提交；主题定义/个人框架并发编辑查版本。
- AI 历史建议 Reflect 次级入口 F05；不改变一级导航。需在 PR 内显式记录对 T002 的补充（不得静默改已确认原型）。
- 现有配额作为兼容基线而非新承诺。每日备份是建议，保留周期/RPO/RTO 待 T006。
- 基础长文分享采用完整长图或多页等可读方式；具体格式 T004。P2 海报不是删除需求。
- 自动保存草稿与正式保存分开；不新增自动把草稿提交为笔记的规则。

## 4. 核验范围与未验证事项

已执行文档结构、编号唯一性、关联 ID、验收编号、矩阵和归档检查；未进行运行时测试、生产安全审计、迁移或部署。早期草案原文核对与最终发布批次仍需后续评审。