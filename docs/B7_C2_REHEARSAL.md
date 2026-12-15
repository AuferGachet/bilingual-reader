# B7-C1 合成演练证据与 B7-C2 真实副本操作单

**C2 尚未授权。** 本轮仅运行合成夹具。下文的“发布”只指在隔离盘生成候选目录。任何真实数据读取、备份提取、账号映射确认和副本演练均须另获授权。此工具不连接线上服务，不执行停写、入口切换、原目录替换或清理。

## C1 证据

基线为 PR #13 合入点 `f9fd306`。可在仓库根执行 `node --test test/reconciliation.test.mjs`。测试通过真实 SQLite 驱动、旧 JSON 格式、加密备份和模拟模型响应完成，临时目录由夹具隔离。每次使用随机身份、时间和密钥，比较同次输入的映射摘要，不以不同轮次的密文字节相等为验收条件。

| 合成场景 | 实测结果 |
| --- | --- |
| 两侧各有一条永久删除，受删 ID 在另一侧有效 | 分别重放 1 条。两侧各保留 2 条笔记，合计 4 条。5 个身份重映射，包括两条墓碑。新库从独立 origin、序号 0 开始 |
| 两个同内容私有文档 | 2 个文档 ID、1 次原件复用。重映射后的引用和译文仍可读，两个批注各指向自己的文档 |
| 预览资产完整性 | 标签和分类关联各 1 条、1 条关系、1 条分析、2 条采纳来源。核验引文、原笔记材料版本、采纳目标和账号隔离 |
| 升级与恢复 | 合成 schema 5、6 备份各自恢复到 8，源版本不变。7、8 分别作为合并输入。7 升级合并后再次 Online Backup，永久删 1 条笔记和 1 个文档，再解密恢复到新目录 |
| 合并后防复活 | 重放 2 条删除，剩 3 条笔记、1 个可读私有原件、1 个可解密配置。关联边与已删除目标的采纳记录清除，独立分析仍在。完整性通过，外键错误 0 |
| 离线接入与复跑 | 用合成字节模拟 offline-copy 包。额外账号不串库，同一公开原件与当前解析各共享 1 次。来源被删的引用保持 deleted。重复执行和 verify 复核映射相同 |
| 失败演练 | 未映射或多对一账号、未裁决冲突、错误密钥、清单变化、删除链损坏、未确认降级、资产或原件篡改、事务内及发布前中断均阻止新候选发布。已改动的目标拒绝覆盖 |

## C2 前置条件

- [ ] 记录授权人、可读副本清单、范围、保管人、批准的代码 SHA、隔离主机及加密临时盘。关闭模型外发和后台服务。测量临时盘容量，需容纳两套恢复库、候选库、对照重建和备份恢复副本。
- [ ] 在授权范围外取得的文件禁止放入工作区。仅在受控系统临时目录的真实路径下使用私有目录，禁止链接和共享写入。两个源目录应已冻结并只读挂载。不得把真实副本标成 synthetic。
- [ ] 对照[发布清单](RELEASE_READINESS.md)取得两个独立可信删除水位、账号归属、公共原件版本和不可变备份标识。线上数据仍可继续变化，本演练仅对获批时间点有效。
- [ ] 备份包、审定计划摘要、外部 32 字节恢复密钥分开保管。计划 SHA-256 通过独立可信渠道核对，命令行摘要自身无法证明授权。敏感清单、真实报告、密钥、数据库均不得进 Git。

### 固定目录约定

以下 X 代表六位英数字后缀。SRC、PAIR、DST 均为绝对路径且互不嵌套。

| 路径 | 内容 |
| --- | --- |
| SRC = rrc-legacy-XXXXXX | `snapshot.json` 为 `{"kind":"offline-copy","version":1}`。仅有固定旧中文翻译通路证据时加 `"producer":"reader-v1-zh"`。data/ 含 encryption.key、每账号原件、元数据、study 和配置。public/ 含同版 examples.json 和公开原件 |
| PAIR = rrc-pair-XXXXXX | plan.json，backup/ 下是预览加密包的 manifest.json 和编号 .enc 文件，official-journal/ 与 preview-journal/ 下分别是 head.json 和连续编号日志 |
| DST = rrc-b0-XXXXXX | 新候选目录，首次运行必须不存在。独立目标锁位于同级。只允许在完成复核后打开服务或做备份，避免写入让基线失效 |

正式 JSON 没有 SQLite 水位。正式侧须提供可从零重放、与这份 JSON 对应的删除事件流，不能把已经反映在快照中的非幂等操作再放入该流。若旧系统确无独立永久删除日志，须先由负责人核实完整清单和软删除语义并签收零事件基线。该基线使用独立随机 24 字节十六进制 origin，seq 为 0，hash 等于 origin，单独保存 head.json。缺失、截断、无法证明覆盖范围时停止，不自动补造空链。预览侧必须保留从第一条开始的完整链及独立最新水位。

### 审定 plan.json

字段含义及可执行合成样例见 [pair 夹具](../test/reconciliation.test.mjs)。计划由保管人和复核人核对后固定，修改任一决策都须重新核对摘要。

- `version: 1`、`kind: "offline-copy"`、`schema: 8`。commit 为制作预览备份的完整应用 SHA，manifest 为 backup/manifest.json 原字节 SHA-256，input 为 SRC 的 inventoryDigest。示例只输出摘要，须与独立取证清单核对。
- official、preview 分别含 origin、seq、hash，来自各自可信水位。examples 为公开 ID 到原件 SHA-256 的完整映射。
- accounts 为预览账号 ID 到正式账号 ID 的一对一映射。账号使用 24 位十六进制 ID。newOwners 列出明确授权的新目标 ID。所有预览账号均须裁决，允许在另行授权下先制备经核验的限定范围副本，不按昵称匹配，不自动合并多个预览身份。
- keepSeparate 为逐个确认不同身份的冲突摘要数组。摘要使用 SHA-256(JSON.stringify([目标账号, 命名空间, 旧 ID]))，命名空间为 document、note、anchor（含引用和批注）、translation。只在确认资产独立时保留两份。遇到同源删除冲突、公开版本不符或同一公开段落的冲突译文，停止并回到受控副本裁决，不能通过改 ID 绕过删除。
- acceptReview 为逐项复核后允许的降级摘要数组。摘要取 SHA-256(JSON.stringify(review 项))，字段顺序为 key、kind、state。工具会返回待核实摘要。禁止整批放行。已删除带正文批注、孤儿记录、失效对齐等硬阻塞须先单独解决。
- config 按目标账号列出有冲突的配置决策，值仅限 official、preview、disabled。选中配置用独立新密钥重新加密，未选配置随原始加密快照隔离留存。密钥不放入计划。临时任务、会话和本机草稿不转入新库。

```sh
node --input-type=module -e 'import {inventoryDigest} from "./scripts/legacy/inspect.mjs"; console.log(inventoryDigest(process.argv[1]))' "$SRC"
```

## C2 执行顺序（待单独授权）

每步检查退出码和脱敏结果。KEY_FILE 是受限、单独供应的二进制密钥文件，不带换行。第一次失败立即停止。只允许在全新隔离目标执行 merge。

```sh
set -eu
run_reconciliation() {
  node scripts/reconcile.mjs "$1" --source "$SRC" --bundle "$PAIR" \
    --target "$DST" --approval "$APPROVED_PLAN_SHA256" < "$KEY_FILE"
}
run_reconciliation dry-run
run_reconciliation merge
run_reconciliation verify
run_reconciliation merge
```

1. 检查未决项、两个 origin 和重放数量、fromSchema 与 toSchema。旧备份先核对 MAC、commit、schema、文件和水位，在新目录校验迁移历史并升级，然后独立重放。拒绝未知 schema 和校验失败。
2. 比对每步 mapping、rows、records、remapped、originalReuses 和配置数。每表目标行数应等于两侧重放后数量之和减去 shared。重复 merge 必须 reused 为 true，已发布目录的 output 与 verify 一致。dry-run 使用独立随机密钥，output 允许不同。
3. 在只读副本复核 migration_map。owner 是目标账号，doc 是来源环境，kind 区分资产表、lineage、purge 和 config。源键及行使用摘要，products 含目标主键或删除映射。migration_run 记录本次输入、映射、输出和新 origin。预览不可变材料版本包含原 ID，保留整套预览身份并只换 owner，正式侧冲突身份按命名空间确定性重映射。检查所有账号、孤儿边、软删除、历史摘录、翻译、公开覆盖层和 AI 采纳去向。保留原删除链和水位，不将它们直接串到新库。
4. 复核完基线后，在另一个演练副本中用 [backup/restore](../server/infrastructure/backup.js) 和独立恢复密钥执行完整恢复。只对新增合成探针做删除，记录备份后水位并重放。核查原件 SHA、配置解密、原始资产对账、外键及防复活。若副本范围未允许写探针，先取得授权。
5. 归档验收结论、耗时、容量、异常和人工签收。任何失败保留证据，不覆盖旧目标、不强行解锁。进程中断后先确认锁持有者与临时目录，优先换全新目标。首次业务写入后禁止再用原输入覆盖目标。停止并等待评审。C2 不包括 B7-D 正式切换。
