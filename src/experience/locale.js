// Translate interface labels only. Never walk the document, Markdown, note bodies or private names.
const words = Object.fromEntries(
  `开启滑词翻译|Enable instant translation
关闭滑词翻译|Turn off instant translation
对应句译文|Sentence translation
正在查词…|Translating…
选区过长，请使用翻译选区|For longer passages use Translate selection
模型配置已变更，请重新开启滑词翻译|Model changed. Enable instant translation again.
开启本篇滑词翻译？每次选中最多 500 个字符的原文，将自动发送所选文字至以下模型，可能计费。关闭文档后失效。|Enable instant translation for this document session? Each selection of up to 500 characters will be sent to the following model and may incur charges.
图内文字|Figure labels
全文翻译默认跳过|Skipped by default
全文翻译时包含这组文字|Include these labels in full translation
跳过图内文字|Figure labels skipped
调用方式|Connection
服务器调用|Server
浏览器直连 OpenAI|Direct from browser to OpenAI
浏览器直连|Browser direct
已保存个人配置|Saved configuration
请重新输入本页直连密钥|Re-enter the key for this page
请输入本页专用密钥|Enter a key for this page
本页已启用直连|Direct mode enabled for this page
仅在本页启用|Enable for this page
关闭直连|Turn off direct mode
直连已关闭，已切回服务器模式。|Direct mode off. Switched to server mode.
直连配置已变化，请重新确认。|Direct settings changed. Confirm again.
浏览器无法直连 OpenAI，请检查网络或跨域限制。|Cannot reach OpenAI directly. Check your connection or CORS restrictions.
直连密钥仅在本页内存使用，刷新后需重新输入。页面脚本或扩展可能读取密钥，建议使用受限密钥。所选内容直发模型，结果返回本站。原服务器配置保留。|The key stays in page memory until reload. Scripts and extensions may read it. Use a restricted key. Selected content goes directly to OpenAI. Translations and analysis return to RRC. Your stored server key remains separate.
已停止加载，可从文档库重新选择。|Loading stopped. Choose another document from the library.
选区操作|Selection actions
下划线|Underline
写想法|Write note
翻译|Translate
更多|More
批注已保存|Annotation saved
批注已保存，请刷新列表|Annotation saved. Refresh the list.
批注已保存，当前显示设置已隐藏该标记|Annotation saved. Hidden by current filters.
正在保存，请稍后重试|Saving. Try again shortly.
正在下载原件…|Downloading original…
正在绘制阅读页…|Rendering reading page…
页面加载失败，请重新打开文档。|Page failed to load. Reopen the document.
测试连通性|Test connection
测试多模态|Test vision
取消测试|Cancel test
正文模式|Editor mode
使用当前填写的配置，仅发送固定文本或随机色块图。测试可能计费，不会保存配置。|Test these settings with a fixed message or a generated image. Charges may apply. No settings will be saved.
文本连接成功|Text connection successful
图片理解验证通过|Image recognition verified
该接口或模型明确不支持图片输入。|This endpoint or model does not support image input.
图片回答不匹配，暂无法确认图片理解能力。|Unexpected answer. Vision capability is unconfirmed.
确认发送测试请求？|Send this test request?
固定文本 Reply OK|Fixed text: Reply OK
随机生成的四色图片和识别指令|Generated four-color image and recognition prompt
服务商可能计费。不会发送文档或笔记。|Your provider may charge for this request. No documents or notes will be sent.
正在测试|Testing
正在翻译|Translating
文本|Text
图片|Image
已取消测试|Test cancelled
已保留完成的译文。再次点击翻译可重试。|Completed translations are kept. Click Translate again to retry.
模型请求超时，请稍后重试。|Model request timed out. Please retry later.
鉴权失败，请检查密钥和模型权限。|Authentication failed. Check your API key and permissions.
找不到模型，请核对模型名称与权限。|Model not found. Check its name and access.
找不到接口或模型，请检查基地址和模型名称。|Endpoint or model not found. Check the base URL and model.
请求受限，请检查额度或稍后重试。|Rate limit or quota reached. Check your quota or retry later.
无法解析 API 域名，请检查地址。|Cannot resolve the API host. Check the address.
模型服务暂不可用，请稍后重试。|Provider unavailable. Retry later.
模型服务拒绝请求，请核对接口格式与模型。|Request rejected. Check the API format and model.
本机布局 · 不同步|Device layout · Local only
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
Object.assign(words, {
  模式: "Mode",
  顺序: "Order",
  范围: "Scope",
  关联: "Connect",
  全部: "All",
  选区: "Selection",
  新建: "Create",
  选区译文: "Selection translation",
  "operationId 已用于其他内容":
    "Operation ID already used for different content",
  "任务已提交，请使用新操作重试":
    "Task already submitted. Start a new operation to retry.",
  修复需确认相同摘录及精确范围:
    "Confirm the same quote and an exact range to repair",
  "修改已提交，删除日志待重试":
    "Changes saved. Deletion journal pending retry.",
  公开原件不可删除: "Public originals cannot be deleted",
  公开原件只读: "Public originals are read-only",
  "公开示例版本已更新，旧来源保留":
    "Example updated. Earlier source preserved.",
  "关联数量已变化，请重新确认": "Link count changed. Confirm again.",
  "删除已提交，原件清理或删除日志待重试":
    "Deletion committed. Original cleanup or journal pending retry.",
  原件版本不符: "Original version mismatch",
  学习记录参数无效: "Invalid study record",
  接口不存在: "Endpoint unavailable",
  文件大小或编码无效: "Invalid file size or encoding",
  文件格式错误: "Invalid file format",
  文档不存在: "Document unavailable",
  文档库容量不足: "Library storage full",
  方向变更请新建类型: "Create a new type to change direction",
  无效的来源类型: "Invalid source type",
  未知模式: "Unknown mode",
  "材料、配置或目标已变化，请重新预览确认":
    "Materials, settings or destination changed. Preview and confirm again.",
  材料无可用文本或有效译文: "No usable text or current translation",
  "版本冲突，请对照服务器记录":
    "Version conflict. Compare with the server copy.",
  "版本或影响范围已变化，请刷新后重新确认":
    "Version or impact changed. Refresh and confirm again.",
  目标语言或对齐版本无效: "Invalid target language or alignment version",
  短句对齐无效: "Invalid sentence alignment",
  示例版本已变化: "Example version changed",
  空段落或文字过长: "Empty or oversized paragraph",
  "笔记列表已变化，请刷新": "Note list changed. Refresh to continue.",
  类型名称已存在: "Type name already in use",
  类型已归档: "Type archived",
  缺少翻译来源: "Translation source missing",
  翻译任务已过期: "Translation task expired",
  记录不存在: "Record unavailable",
  记录不存在或不可用: "Record unavailable",
  记录不存在或已删除: "Record missing or deleted",
  该关系已存在: "Connection already exists",
  "请先处理使用此类型的关系，包括回收站中的关系":
    "Handle all links using this type first, including trashed links",
  请核对操作及确认范围: "Check the operation and confirmation scope",
  请检查关系参数: "Check connection details",
  请检查输入及长度: "Check input and length",
  请求参数无效: "Invalid request parameters",
  请选择不同笔记: "Select different notes",
  选区不能精确定位: "Selection cannot be precisely located",
  "需要 operationId": "Operation ID required",
  需要文档版本: "Document version required",
  预览不保存阅读位置: "Preview does not save reading position",
  有效整段译文: "Full translation",
  阅读助手: "Reading assistant",
  "离开将丢弃临时分析。已发出的请求仍可能计费。继续？":
    "Leaving discards temporary analysis. Requests already sent may incur charges. Continue?",
  请先停止当前任务: "Stop the current task first",
  "丢弃未保存的分析并离开？": "Discard unsaved analysis and leave?",
  "rrc. / 阅读助手": "rrc. / Reading assistant",
  新分析: "New analysis",
  分析历史: "Analysis history",
  个人框架: "My frameworks",
  建立关系: "Create connection",
  追加正文: "Append to note",
  "新建 ": "Create ",
  "AI 来源 · ": "AI sources · ",
  "添加引用 · ": "Add reference · ",
  已写入: "Saved",
  "已写入，列表刷新失败，请刷新查看": "Saved. Refresh to reload the list.",
  "正在核对此前的采纳结果…": "Checking the previous submission…",
  "已核实此前采纳成功 · ": "Previous submission confirmed · ",
  "，无需重复写入。": ". No need to submit again.",
  知道了: "Got it",
  "此前操作没有提交回执，确认已失效。请重新预览后决定是否采纳。":
    "No receipt found. Confirmation expired. Preview again before adopting.",
  "暂未收到采纳回执。可用原操作编号重新确认，已提交的内容不会重复写入。":
    "No receipt yet. Retry with the same operation ID to prevent duplicates.",
  确认重试原操作: "Retry original operation",
  重新核对: "Check again",
  放弃未提交操作: "Discard pending operation",
  "暂时无法确认此前写入，请恢复连接后核对。":
    "Reconnect to check the previous submission.",
  "笔记 · AI 来源": "Note · AI sources",
  "知识关系 · AI 来源": "Connection · AI sources",
  "暂无 AI 采纳记录": "No adopted content",
  "采纳于 ": "Adopted ",
  "生成于 ": "Generated ",
  实际采纳内容: "Adopted content",
  当前有效: "Current",
  "来源已变化 · 历史版本": "Source changed · Earlier version",
  来源不可用: "Source unavailable",
  "解析版本 ": "Parse version ",
  "材料版本 ": "Material version ",
  生成时已核验的引用: "Verified citations at generation",
  无已核验引用: "No verified citations",
  继续追问: "Follow up",
  从材料开始: "Start with materials",
  分析目的: "Purpose",
  反思框架: "Reflection framework",
  "本次指令 · 不修改框架": "Instructions for this request only",
  系统预设: "System preset",
  问题: "Question",
  "随附上一次问题与回答，可移除":
    "Include previous question and answer (optional)",
  移除上次问答: "Remove previous exchange",
  已选材料: "Selected materials",
  尚未选择材料: "No materials selected",
  移除: "Remove",
  "添加原文、译文、笔记、批注或关系":
    "Add original, translation, note, annotation or connection",
  添加: "Add ",
  授权站内检索个人笔记库: "Authorize local note search",
  "检索不调用模型。仅添加所选候选，发送前还可核对正文和摘录。":
    "Search does not call a model. Only selected items are added. Review content and excerpts before sending.",
  关键词: "Keywords",
  检索候选: "Find candidates",
  未找到候选: "No matches",
  预览外发内容: "Preview outgoing data",
  配置模型: "Configure model",
  验证连接: "Test connection",
  "待确认 · ": "Confirm · ",
  连接测试: "Connection test",
  "确认后才发送。服务商可能保留请求并计费。临时结果默认不入历史，关闭后丢弃。有效至 ":
    "Only sent after confirmation. The provider may store requests and charge fees. Temporary results are discarded on close unless saved. Valid until ",
  核对完整请求消息: "Review complete request",
  返回调整: "Back to edit",
  确认发送: "Confirm and send",
  请求中: "Request in progress",
  停止接收: "Stop receiving",
  "取消请求中 · 上游仍可能执行或计费":
    "Cancelling · Provider may still process or charge",
  生成中: "Generating",
  连接成功: "Connected",
  请求未完成: "Request incomplete",
  "已取消本地接收，上游仍可能执行或计费。":
    "Stopped receiving. The provider may still process or charge.",
  " · 上游可能已计费": " · Charges may apply",
  "取回结果（不重发）": "Retrieve result without resending",
  重新核对后重试: "Review and retry",
  调整材料: "Edit materials",
  部分完成: "Partial result",
  "AI 解读": "AI analysis",
  实际指令与框架: "Instructions and framework",
  "模型解释与推测，仅以下单独核验的摘录可视为材料原句。":
    "Model interpretation. Only individually verified excerpts below are source quotations.",
  "模型未返回完整回答，仅展示已收到的部分。":
    "Incomplete response. Only received text is shown.",
  当前: "Current",
  历史版本: "Earlier version",
  定位引文: "Locate quote",
  来源已变化: "Source changed",
  查看来源: "View source",
  复制回答: "Copy answer",
  保存分析: "Save analysis",
  已保存: "Saved",
  已保存至分析历史: "Saved to analysis history",
  基于历史新建: "Start from history",
  删除分析: "Delete analysis",
  "删除分析？已采纳的笔记与关系会保留。":
    "Delete analysis? Adopted notes and connections will remain.",
  "采纳为笔记 · 可编辑或仅保留部分":
    "Save as note · Edit or keep selected parts",
  写入目标: "Destination",
  "追加 · ": "Append · ",
  新笔记标题: "New note title",
  采纳内容: "Content to adopt",
  同时添加已核验的选区及批注引用:
    "Include verified selection and annotation references",
  预览笔记: "Preview note",
  "关联建议 · 查看或修改": "Suggested connection · Review or edit",
  手动选择关联: "Choose connection manually",
  依据与说明: "Evidence and explanation",
  预览关系: "Preview connection",
  拒绝建议: "Reject suggestion",
  "本机存储不可用，无法安全采纳。":
    "Local storage unavailable. Cannot safely adopt.",
  取消: "Cancel",
  确认写入: "Confirm write",
  "Reflect / 分析历史": "Reflect / Analysis history",
  搜索问题或结果: "Search questions or results",
  任务类型: "Task type",
  当前材料: "Current material",
  暂无分析: "No analysis yet",
  查询: "Search",
  个人反思框架: "Personal reflection frameworks",
  新建框架: "New framework",
  "复制 · ": "Copy · ",
  " · 已归档": " · Archived",
  "删除框架？历史分析不受影响。":
    "Delete framework? Past analyses will remain.",
  编辑框架: "Edit framework",
  描述: "Description",
  分析目标: "Analysis goal",
  指令: "Instructions",
  步骤: "Steps",
  输出结构: "Output structure",
  "材料建议（不会自动授权）": "Suggested context (no automatic consent)",
  保存框架: "Save framework",
  引用思考: "Reference reflection",
  理解: "Understand",
  总结: "Summarize",
  反思: "Reflect",
  自定义: "Custom",
  个人知识空间: "Personal knowledge space",
  请先创建另一条笔记: "Create another note first",
  "查看 AI 来源": "View AI sources",
  筛选关系: "Filter connections",
  未命名: "Untitled",
  "无法访问本地草稿，请勿离开。":
    "Local drafts unavailable. Stay on this page.",
  请打开文档并选择原文: "Open a document and select text",
  "本地保存失败，离开会丢失未提交内容。继续？":
    "Local save failed. Leave and lose unsent changes?",
  "正在确认上次提交…": "Checking previous submission…",
  "无法保护提交快照，请复制内容后重试":
    "Could not preserve this submission. Copy your work before retrying.",
  "服务器已确认，但本机草稿未清理": "Saved on server. Local draft remains.",
  "已提交，列表刷新失败：": "Saved. Could not refresh list: ",
  "记录已变化，未能读取最新版本。请联网刷新。":
    "Record changed. Reconnect and refresh to get the latest version.",
  " · 未覆盖，请核对后重试。":
    " · No changes overwritten. Review before retrying.",
  "服务器版本 · ": "Server version · ",
  "未确认保存：": "Save unconfirmed: ",
  " · 草稿已保留": " · Draft retained",
  "恢复草稿 · ": "Restore draft · ",
  "账号默认样式已同步，历史批注保持不变":
    "Default style synced. Existing annotations unchanged.",
  "仅另存正文、标题和标签，原笔记与引用保持不变？":
    "Save just the body, title and tags as a copy? Original note and references stay unchanged.",
  "原记录已变化或删除，请对照当前记录，保存不会覆盖新版本。":
    "Original changed or deleted. Compare with current data. Saving will not overwrite a newer version.",
  请选择原文档内相同摘录: "Select the same excerpt in the original document",
  "只修复这条记录的位置，保留原摘录？":
    "Repair this location only and keep the original quote?",
  "丢弃这份本地草稿？": "Discard this local draft?",
  "本地草稿不可用，请注意保护输入内容。":
    "Local drafts unavailable. Keep a copy of your work.",
  请在原文档内重新选择文字: "Reselect text in the original document",
  " · 来源已永久删除": " · Source permanently deleted",
  " · 来源在回收站": " · Source in trash",
  修复引用: "Repair reference",
  "将引用思考保留到正文？取消后可选择放弃思考。":
    "Keep your reflection in the note body? Cancel to review discarding it.",
  "移除这条引用？": "Remove this reference?",
  "移除这条引用及思考？": "Remove this reference and reflection?",
  "当前笔记尚未保存，是否放弃草稿并继续？":
    "Discard the unsaved note and continue?",
  "创建新解析版本？原有译文将保留在旧版本中。":
    "Create a new parse version? Existing translations stay with the old version.",
  "仅修复这个定位？原文摘录将保留。":
    "Repair only this location? The original excerpt will remain.",
  "仅解除这条关系？两端笔记均保留。":
    "Remove only this connection? Both notes will remain.",
  "永久删除以下 ": "Permanently delete ",
  "永久删除「": "Permanently delete “",
  "将「": "Move “",
  " 条引用、": " references, ",
  " 个标签关联、": " tag links, ",
  " 条知识关系，独立批注保留": " connections. Independent annotations stay.",
  " 条批注、": " annotations, ",
  " 条译文、": " translations, ",
  " 个定位、": " bookmarks, ",
  " 条进度。保留 ": " reading positions. Retain ",
  " 条独立摘录": " independent quotations",
  "使用 ": "Use ",
  " 翻译全文中未完成的段落至 ": " to translate remaining paragraphs into ",
  "只将所选 ": "Send only the selected ",
  " 段文字发送给 ": " passages to ",
  " 翻译至 ": " for translation into ",
  "原文有多处匹配，请重新确认。":
    "Multiple matches. Confirm the location again.",
  "阅读位置未同步：": "Reading position not synced: ",
  "只能保存到段落，无法验证文字位置。":
    "Saved to paragraph only. Text position unverified.",
  "仅恢复到原页，无法验证文字位置。":
    "Restored page only. Text position unverified.",
  "当前排版只能定位到页或段落，无法确认选区。":
    "Only page or paragraph positioning is available in this layout.",
  请重新打开文档确认位置: "Reopen the document to confirm location",
  "文档已变化，请刷新": "Document changed. Refresh to continue.",
  "记录已变化，请刷新": "Record changed. Refresh to continue.",
  原件校验失败: "Original file integrity check failed",
  导出校验失败: "Export verification failed",
  请先选择记录: "Select records first",
  本机布局未保存: "Device layout not saved",
  无法加载本机布局: "Could not load device layout",
  "账号偏好未同步，请稍后重试": "Preferences not synced. Try again later.",
  请先登录: "Sign in first",
  需要登录: "Sign in required",
  文档或来源不存在: "Document or source unavailable",
  "版本已变化，请重新打开": "Version changed. Reopen to continue.",
  文档不存在或无权访问: "Document unavailable",
  "请填写 API 密钥": "Enter your API key",
  请输入模型名称: "Enter a model name",
  "请输入有效的 API 地址": "Enter a valid API URL",
  "更换 API 地址时请重新填写密钥":
    "Re-enter your key when changing the API URL",
  "API 地址须为无账号、查询参数的 HTTPS 地址":
    "Use an HTTPS URL without credentials or query parameters",
  "文件上限 30 MB": "Maximum file size is 30 MB",
  "正在保存到你的文档库…": "Saving to your library…",
  "文档已保存到个人库，重新登录后仍可继续阅读。":
    "Saved to your library. Resume after signing in again.",
  "文档已保存，但未检测到文字层；扫描件暂不支持 OCR。":
    "Saved. No text layer found. OCR is unavailable.",
  "上传未完成：": "Upload failed: ",
  "；当前内容未保存，请重试。": ". Content not saved. Try again.",
  "个人 API 配置已加密保存。": "Model settings encrypted and saved.",
  "个人 API 配置已清除。": "Model settings cleared.",
  "已停止接收，上游可能仍在执行或计费。":
    "Stopped receiving. The provider may still process or charge.",
  "仅翻译选区，未覆盖已保存的整段译文。":
    "Selection translated. Saved paragraph translations unchanged.",
  "正在打开文档与笔记…": "Opening document and notes…",
  "无可靠文字层，仅支持按页阅读。":
    "No reliable text layer. Page reading only.",
  "旧引用有多处匹配，无法确定原位置。":
    "Multiple matches for the legacy quote. Location uncertain.",
  "引用无法定位，请重新打开文档。":
    "Reference unavailable. Reopen the document.",
  原件版本不一致: "Original version mismatch",
  "上轮问答\n": "Previous exchange\n",
  "只调整这条批注的范围？\n原摘录：":
    "Adjust only this annotation?\nOld quote: ",
  "\n新摘录：": "\nNew quote: ",
  " 项？不可撤销。旧备份可能暂存副本，恢复时将重放永久删除记录。\n":
    " items? Irreversible. Restore replays permanent deletions.\n",
  "」？此操作不可撤销。\n": "”? This cannot be undone.\n",
  "\n旧备份可能保留副本，恢复时将重放永久删除记录。":
    "\nRestores replay permanent deletions against backup copies.",
  "」移入回收站？\n": "” to trash?\n",
  "\n回收期间原件仍占用配额。":
    "\nTrashed originals still count towards quota.",
  "？": "?",
  "确认删除？其他独立记录会保留。":
    "Delete? Other independent records will remain.",
  请先登录后再试: "Sign in and try again",
  "登录已失效，请重新登录": "Session expired. Sign in again.",
});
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
      .replace(
        /^删除分类将解除 (\d+) 条关联，批注及其余分类保留。$/,
        "Remove $1 category links? Annotations and other categories stay.",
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
