# 对页 · Bilingual Reader

独立于 Party 的英文 PDF / Markdown 双语阅读器。左侧英文原文，右侧中文译文；按对应段落同步滚动与联动高亮。

## 功能

- 在浏览器内打开本地 PDF、Markdown、TXT；PDF 保留页面排版和可选文字层。
- 双向同步滚动，可随时关闭；选择左侧文字时，高亮右侧对应的**整段**中文（不是逐词语义对齐）。
- 通过服务端 OpenAI 兼容接口逐段翻译，支持停止、继续和导出双语 Markdown。
- 内置人工准备的 Markdown / PDF 双语示例。示例译文不是实时模型生成。
- 未配置 API 时可阅读原文、体验示例；自动翻译会明确显示未配置，不能调用聊天客户端的模型或订阅。

## 开发与运行

使用 Node.js 22.12+（建议 Node 24 LTS）及现代浏览器。

```sh
npm ci
npm run build
npm start
```

访问 http://localhost:3031/reader/ 。开发时另开终端运行 `npm run dev`，Vite 的 3030 端口将翻译请求代理到 3031。

```sh
npm test
```

测试覆盖 Markdown 段落结构和引用链接、PDF 段落分组、滚动锚点映射、未配置状态、翻译鉴权、长度校验及模型请求格式。构建不需要配置真实 API。

## 配置翻译服务

复制 `.env.example` 为 `.env`，填写：

- `TRANSLATION_BASE_URL`：OpenAI 兼容 API 基地址（通常以 `/v1` 结尾，不含 `/chat/completions`）。
- `TRANSLATION_MODEL`：提供商支持的模型名称。
- `TRANSLATION_API_KEY_FILE`：保存 API 密钥的文件绝对路径。也支持服务器环境变量 `TRANSLATION_API_KEY`。
- `READER_ACCESS_TOKEN`：自行设置的阅读器访问口令，用于限制付费模型调用。使用者在网页「翻译设置」中输入此口令，不是模型 API 密钥。

四项均配置后才开放自动翻译。配置变更需重启后端。密钥及 `.env` 不可提交到仓库。模型费用与可用性由对应 API 服务提供商决定。

文件只在浏览器解析，服务器不保存原文和译文。点击翻译时，对应文字会通过本服务器发给所配置的模型服务。当前阅读内容保存在页面内存中，离开前请导出；停止翻译不会取消已发往提供商的请求或其计费。

## 部署

与 Party 并列使用 `/reader/` 路径，独立服务监听 `127.0.0.1:3031`。生产运行仅需要 `server.mjs` 和 `dist/`，不需安装前端构建依赖。参考 `deploy/reader.service`、`deploy/reader-proxy.conf`。模型配置放在仓库外的 `/etc/bilingual-reader.env`，密钥文件需要服务账号可读。

默认分支为 `master`。完成修改、验证并检查提交内容后，推送到本仓库的 `origin/master`；不要提交到 Party 仓库。多人协作可先在独立分支开发，再通过 PR 合并。

## 当前边界

文件上限 30 MB；PDF 上限 80 页，Markdown 上限 40 万字符。PDF 需要含文本层，扫描件暂不支持 OCR；加密 PDF 需要先解密。PDF 段落由字体大小、行距与文本顺序推断，多栏论文和复杂表格的分段可能需要优化。公式保留原文内容，Markdown 暂不渲染 LaTeX。为避免导入内容加载外部资源，Markdown 图片和嵌入式媒体不显示。浏览器窗口大小改变时，PDF 保持打开时的缩放比例，可重新打开以适配宽度。

依赖 PDF.js（Apache-2.0）、Marked（MIT）、DOMPurify（Apache-2.0 或 MPL-2.0）、Vite（MIT），详见各依赖自带许可。仓库内示例文案和 PDF 为本项目创建。
