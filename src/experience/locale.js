// Translate interface labels only. Never walk the document, Markdown, note bodies or private names.
const words = Object.fromEntries(
  `本机布局 · 不同步|Device layout · Local only
偏好已变化，请刷新|Preferences changed. Refresh to continue.
偏好已变化，请重新读取|Preferences changed. Reload first.
恢复所选|Restore selected
永久删除所选|Delete selected permanently
清空回收站|Empty trash
笔记 Markdown|Notes as Markdown
个人数据 JSON|Personal data as JSON
仅导出本人有效资产，不含回收站、密钥或配置凭证。原件请在文档卡片下单独下载。|Active personal records only. Excludes trash and credentials. Download originals separately from Documents.
请选择原文|Select source text first
请先选择原文|Select source text first
上次提交待确认，保存时先核对结果|Pending submission. Save to verify.
本地草稿，尚未正式保存|Local draft · Not submitted
关闭 API 设置|Close model settings
模型名称|Model name
尚未配置个人模型。保存后可使用全文翻译。|Save your model configuration to translate.
配置仅属于当前账号。密钥加密保存在服务器，不会返回网页。点击翻译时，原文将发送给你配置的模型服务。|Only this account can use this configuration. Your key stays encrypted on the server. Translation sends source text to your provider.
提供商支持的模型名称|Provider model name
已配置时留空可保留原密钥|Leave empty to retain an existing key
保存中…|Saving…
丢弃|Discard
关系已存在|Connection already exists
打开笔记|Open note
当前范围较大，已使用分页列表。缩小筛选范围可查看图谱。|Using a paginated list. Narrow the filters to see the graph.
没有匹配的笔记，请清除筛选或新建笔记。|No matching notes. Clear filters or create a note.
筛选与搜索|Search and filter
恢复上次未提交的随手记？|Restore your last unfinished quick note?
仅本机草稿 · 清理浏览器会丢失|Local draft only · Clearing browser data will remove it
草稿保护失败，请复制内容后再离开。|Draft could not be saved. Copy your text before leaving.
上次提交待确认，后续编辑已保存在本机|Waiting for confirmation · New edits saved on device
追加到|Append to
来源已变化，请刷新|Source changed. Refresh to continue.
该位置已引用，仍要追加？|This passage was already quoted. Add again?
关系|Connection
草稿|Draft
批注样式|Mark style
说明（选填）|Description (optional)
备注|Notes
位置失配|Unresolved
编辑思考|Edit reflection
归档，保留已有关系|Archive and keep historical connections
新建分类|New category
查看引用|View reference
尚未翻译|Not translated
仅恢复到原段落，无法验证文字位置。|Restored to the paragraph. Exact position unavailable.
原文位置失配，未自动跳转。|Source changed. Unable to jump.
部分内容只能定位到段落或页面。|Some passages can only be located by paragraph or page.
原文已精确选中。此段旧译文还没有短句对应关系，点击「翻译／补齐对齐」可重新生成。|Text selected. Translate again for sentence alignment.
确认删除？其他独立记录会保留。|Delete this record? Other records will be kept.
该位置已引用，仍要追加？|This passage was already quoted. Add again?
我的文档库|Documents
文档库|Documents
笔记库|Notes
知识图谱|Graph
我的 API|Model
随手记|Quick note
切换主题|Toggle theme
设置|Settings
＋ 上传到我的文档库|＋ Upload document
继续阅读|Continue reading
打开工作台|Open reader
最近笔记|Recent notes
我的文档|My documents
公开示例|Examples
每一次阅读，都有归处。|Your library.
搜索文档名称|Search documents
关闭文档库|Close library
回收站|Trash
偏好与布局|Preferences
备份与导出|Backup & export
刷新状态|Refresh
移入回收站|Move to trash
下载原件|Download original
恢复|Restore
永久删除|Delete permanently
回收站为空|Trash is empty
仅自己可见 · 回收站原件仍计入配额 · 最多 100 份 / 300 MB|Private · Trash counts towards the 100 file / 300 MB limit
所有人可阅读示例；登录后，示例上的笔记也仅自己可见。|Public examples · Your notes stay private.
账号偏好 · 跨设备|Account preferences · All devices
默认译文|Translation language
界面语言偏好|Interface language
主题偏好|Theme
阅读配色|Reading theme
跟随全局|Use app theme
跟随系统|System
浅色|Light
深色|Dark
暖纸|Warm paper
默认批注|Default mark
颜色|Color
同步偏好|Save preferences
重置账号偏好|Reset preferences
个人阅读主题|Custom reading themes
主题名称|Theme name
背景|Background
正文|Body
标题|Title
链接|Link
辅助|Secondary
阅读位置|Position
保存并应用|Save & apply
对比度不足|Low contrast
请使用其他名称|Choose a different name
覆盖同名主题？|Replace the existing theme?
删除主题？|Delete theme?
本机布局|Device layout
字号|Font size
行距|Line height
段距|Spacing
阅读宽度 %|Reading width %
原文占比 %|Source width %
原文字体|Source font
译文字体|Translation font
译文字号|Translation size
译文宽度 %|Translation width %
译文行距|Translation line height
译文段距|Translation spacing
衬线|Serif
无衬线|Sans serif
启动时|On launch
设备默认|Device default
私人书桌|Desk
便签盒|Cards
继续上次阅读|Last document
保存本机布局|Save layout
重置本机布局|Reset layout
布局仅保存在本机|Layout saved on this device
账号偏好已同步，下次打开文档时应用默认翻译语言|Preferences saved. Default translation language applies on next open.
同步滚动|Sync scroll
导出双语|Bilingual export
翻译／补齐对齐 ↗|Translate ↗
停止|Stop
原文|Source
译文|Translation
笔记|Notes
专注|Focus
工具|Tools
显示批注|Show marks
引用原文写笔记|Quote in a note
追加到笔记|Append to note
标记所选原文|Mark selection
名词|Nouns
动词|Verbs
仅本机英文词性推测，可能有误|Local English hints · Estimates may be inaccurate
英文原文|Original
中文译文|Translation
我的笔记|My notes
选行或选词，联动中文短句|Select text to align
记录位置|Set position
隐藏位置|Hide position
显示位置|Show position
保存定位|Bookmark
返回阅读|Back to reading
翻译选区|Translate selection
翻译目标语言|Target language
重新解析|Reparse
简体中文|Chinese
适宽|Fit width
整页|Fit page
目录|Contents
新建笔记|New note
刷新|Refresh
隐藏引用提示|Hide references
显示引用提示|Show references
笔记标签|Note tags
批注分类|Mark categories
新建标签|New tag
新建分类|New category
新建批注分类|New category
分类|Category
标签|Tags
批注|Annotation
查看全部|View all
全部样式|All styles
全部颜色|All colors
筛选批注|Filter annotations
编辑批注|Edit mark
删除批注|Delete mark
查看标记|Locate
调整范围|Adjust range
修复|Repair
高亮|Highlight
实线|Solid
虚线|Dashed
点线|Dotted
波浪线|Wavy
双下划线|Double
编辑笔记|Edit note
查看关联|Connections
追加选区|Append selection
删除笔记|Delete note
编辑思考|Edit reflection
移除引用|Remove quote
回到原文|Go to source
上移|Move up
下移|Move down
分享|Share
保存|Save
关闭|Close
另存为新笔记|Save as new
预览|Preview
收藏|Favorite
标题（选填）|Title (optional)
Markdown 正文|Markdown
摘录思考|Reflection
名称|Name
说明|Description
自定义颜色|Custom color
样式|Style
设为新批注默认样式|Set as default
分类建议样式|Suggested style
归档|Archive
服务器已确认|Saved
输入后自动保护本地草稿|Changes are saved locally as a draft
回顾|Review
标签与关系类型|Tags & types
＋ 新建笔记|＋ New note
Reflect / 我的笔记|Reflect / My notes
Connect / 知识图谱|Connect / Graph
Reflect / 回顾|Reflect / Review
组织与管理|Organize
搜索标题、正文、摘录或标签|Search title, text, quote or tag
全部来源|All sources
自由笔记|No source
★ 收藏|★ Favorites
未分类|Untagged
时间排序|Sort
修改 · 最新|Updated ↓
修改 · 最早|Updated ↑
创建 · 最新|Created ↓
创建 · 最早|Created ↑
清除筛选|Clear filters
匹配任一标签|Any tag
匹配全部标签|All tags
暂无匹配笔记，试试清除筛选。|No notes match. Try clearing filters.
加载更多|Load more
选择要追加的笔记|Choose a note to append to
← 返回|← Back
局部图谱|Local graph
新建关系|New connection
知识关系|Connection
编辑关系|Edit connection
删除知识关系|Delete connection
删除关系类型|Delete type
删除标签|Delete tag
关系类型|Relation type
新建关系类型|New type
编辑|Edit
删除|Delete
方向|Direction
起点|From
终点|To
关系说明|Explanation
确认反转方向|Reverse direction
单向 →|Directed →
双向 ↔|Mutual ↔
归档，保留已有关系|Archive and keep connections
局部|Local
全局|Global
关系列表|List
切换图谱|Graph
中心笔记|Center
展开一层|Expand
折叠|Collapse
回到中心|Recenter
全部关系|All types
全部节点|All nodes
隐藏孤立|Connected
仅孤立|Isolated
放大|Zoom in
缩小|Zoom out
恢复视图|Reset view
以此为中心|Center here
打开笔记|Open note
当前范围内暂无关联|No connections in this view
相似|Similar
支持|Supports
回应|Responds to
质疑|Questions
补充|Supplements
延伸|Extends
继续加载关系|Load more connections
仅显示已加载的关系，加载完成后可筛选孤立节点|Partial graph. Load all pages for isolated nodes.
最新优先|Newest first
最早优先|Oldest first
随机回顾|Shuffle
回顾顺序|Review order
重新打乱|Reshuffle
新一轮|Restart
本轮末尾|End of deck
本轮暂无笔记，请清除筛选或开始新一轮。|No cards. Clear filters or start a new round.
辅助翻页|Navigation
上一张|Previous card
下一张|Next card
按住纸张拖动或使用左右方向键|Hold and drag, or use arrow keys
查看详情|Open note
摘录|Quote
来源|Source
日期|Date
品牌|Brand
分享预览|Share preview
仅分享正文与摘录。请检查内容是否含私人信息。|Only body and quotes are included by default. Check for private information.
上一页|Previous
下一页|Next
下载当前页 PNG|Download this PNG
完整 Markdown|Full Markdown
复制|Copy
已复制|Copied
系统分享|Share via device
截图模式|Clean preview
图片导出失败|Image export failed
本机存储不可用|Device storage unavailable
读取失败，请刷新重试|Unable to load. Please refresh.
正在读取笔记…|Loading notes…
已加载保存的解析快照。|Saved document loaded.
等待翻译…|Awaiting translation…
旧版译文已失效，请重新翻译。|Outdated translation. Translate again.
没有匹配的文档。|No matching documents.
登录|Sign in
用户名|Username
密码|Password
模型名称|Model name
API 基地址|API base URL
API 密钥|API key
配置你的学习助手。|Translation model
保存我的配置|Save configuration
清除配置|Clear configuration`
    .split("\n")
    .map((s) => s.split("|")),
);
let language = "zh-CN";
export function t(text) {
  if (language !== "en" || typeof text !== "string") return text;
  return (
    (Object.hasOwn(words, text) ? words[text] : null) ??
    text
      .replace(
        /^将笔记移入回收站？暂时隐藏 (\d+) 条引用和 (\d+) 个标签关联，知识关系暂时隐藏，独立批注保留。$/,
        "Move note to trash? $1 references, $2 tag links and connected edges will be hidden. Independent annotations stay.",
      )
      .replace(/^共 (\d+) 条笔记$/, "$1 notes")
      .replace(/^全部批注 · /, "All marks · ")
      .replace(/^最近笔记 · /, "Recent notes · ")
      .replace(/ · 退出$/, " · Sign out")
      .replace(/对应段落/g, "Translation")
      .replace(/个段落/g, "paragraphs")
      .replace(/个定位$/, "bookmarks")
      .replace(/^最近成功备份 · 尚无记录$/, "No backup yet")
      .replace(/^最近成功备份 · /, "Last backup · ")
      .replace(/^恢复笔记草稿 · /, "Restore note draft · ")
      .replace(/条笔记 · /, "notes · ")
      .replace(/条关系/, "connections")
      .replace(/ 跳$/, " hops")
      .replace(/ · 回到原文$/, " · Go to source")
  );
}
const originals = new WeakMap();
const labels =
  ".mark-label,button,summary,legend,label,option,.pane-label span,.pane-label small,.k-body>h2,.k-body>h3,.k-body>small,.k-body>p,.study-panel h4,.study-panel [role=status],.safety-panel small,.desk small,#status,#library-info,dialog>h2,dialog form>h2,#api-form p,.safety-panel>div>p,#translated .block>small,#translated .pending>.content";
function translate(root) {
  if (
    !root?.querySelectorAll ||
    root.closest?.(
      "#original,.k-title,.private-title,.document-card,[data-private]",
    )
  )
    return;
  function update(el) {
    if (
      el.closest(
        ".k-title,.private-title,.document-card,#original,.k-stage,.content:not(.pending>.content),[data-private]",
      )
    )
      return;
    if (el.matches("option") && !el.hasAttribute("value")) return;
    for (const node of el.childNodes) {
      if (node.nodeType !== 3) continue;
      const old = originals.get(node);
      const source = old && old.value === node.data ? old.source : node.data;
      const value = source.replace(source.trim(), () => t(source.trim()));
      if (node.data !== value) node.data = value;
      originals.set(node, { source, value });
    }
  }
  if (root.matches?.(labels)) update(root);
  root.querySelectorAll(labels).forEach(update);
  for (const el of [
    root,
    ...root.querySelectorAll("[aria-label],[placeholder]"),
  ])
    for (const key of ["aria-label", "placeholder"]) {
      const attr = el.getAttributeNode?.(key);
      if (!attr) continue;
      const text = originals.get(attr)?.source ?? attr.value;
      const value = t(text);
      if (value !== attr.value) el.setAttribute(key, value);
      originals.set(attr, { source: text, value });
    }
}
export function setLanguage(lang) {
  language = lang;
  document.documentElement.lang = lang;
  translate(document.body);
}
export function resetLanguage() {
  setLanguage("zh-CN");
  delete document.documentElement.dataset.theme;
}
export function localize(signal) {
  const observer = new MutationObserver((records) => {
    if (language !== "en") return;
    const changed = new Set();
    for (const r of records)
      for (const n of r.addedNodes)
        changed.add(n.nodeType === 3 ? n.parentElement : n);
    for (const node of changed) if (node?.isConnected) translate(node);
  });
  observer.observe(document.body, { childList: true, subtree: true });
  signal.addEventListener("abort", () => observer.disconnect(), { once: true });
}
