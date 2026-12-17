import { directInfo, browserCompletion } from "../browser-model.js";
import { t } from "./locale.js";
import { adoptionJournal } from "./adoption.js";
import { modes } from "./ai-presets.js";
import "./assistant.css";
const op = () => crypto.randomUUID();
function el(parent, tag, text) {
  const e = document.createElement(tag);
  parent.append(e);
  if (text !== undefined) e.textContent = text;
  return e;
}
function input(parent, label, value = "", options) {
  const l = el(parent, "label", label);
  const e = el(
    l,
    Array.isArray(options)
      ? "select"
      : options === "long"
        ? "textarea"
        : "input",
  );
  if (Array.isArray(options))
    for (const [v, text] of options) e.add(new Option(text, v));
  e.value = value;
  return e;
}
function expand(parent, title, open = false) {
  const d = el(parent, "details");
  el(d, "summary", title);
  d.open = open;
  return d;
}
export function assistant({ owner, api, signal, refresh, go }) {
  const call = (action, body = {}) =>
    api("/v2/ai/" + action, { method: "POST", body });
  return async function launch({
    note,
    selection,
    documentId,
    page = "new",
    asset,
  } = {}) {
    const labels = {
      note: t("笔记"),
      document: t("原文"),
      selection: t("选区"),
      annotation: t("批注"),
      translation: t("有效整段译文"),
      relation: t("关系"),
    };
    const choices = Object.entries(modes).map(([v, [label]]) => [v, t(label)]);
    const dialog = el(document.body, "dialog");
    dialog.className = "ai-sheet";
    dialog.dataset.private = "";
    dialog.setAttribute("aria-label", t("阅读助手"));
    const head = el(dialog, "header"),
      status = el(dialog, "p"),
      recovery = el(dialog, "div"),
      main = el(dialog, "section");
    status.setAttribute("role", "status");
    let generation = 0,
      running,
      localRun,
      dirty = false,
      cat,
      previous,
      historyId;
    const tasks = new Set(),
      chosen = new Map();
    const active = () => !signal.aborted && dialog.open;
    function view(title) {
      generation++;
      status.textContent = "";
      main.replaceChildren();
      dialog.scrollTop = 0;
      el(main, "h2", title);
    }
    function button(parent, label, fn, primary = false) {
      const b = el(parent, "button", label);
      b.type = "button";
      if (primary) b.className = "primary";
      b.onclick = async () => {
        const old = generation;
        b.disabled = true;
        try {
          await fn(b);
        } catch (e) {
          if (active() && (old === generation || !b.isConnected))
            status.textContent = t(e.message);
        } finally {
          b.disabled = false;
        }
      };
      return b;
    }
    function release() {
      localRun?.abort();
      for (const taskId of tasks) call("discard", { taskId }).catch(() => {});
      tasks.clear();
    }
    function leave() {
      if (
        (dirty || running) &&
        !confirm(t("离开将丢弃临时分析。已发出的请求仍可能计费。继续？"))
      )
        return false;
      release();
      dialog.close();
      return true;
    }
    const warn = (e) => {
      if (dirty || running) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    window.addEventListener("beforeunload", warn);
    signal.addEventListener("abort", () => dialog.close(), { once: true });
    dialog.onclose = () => {
      window.removeEventListener("beforeunload", warn);
      dialog.remove();
    };
    dialog.oncancel = (e) => {
      e.preventDefault();
      leave();
    };
    function reset() {
      if (running) throw Error(t("请先停止当前任务"));
      if (dirty && !confirm(t("丢弃未保存的分析并离开？"))) return false;
      release();
      dirty = false;
      previous = null;
      historyId = null;
      chosen.clear();
      return true;
    }
    el(head, "strong", t("rrc. / 阅读助手"));
    if (page !== "provenance") {
      button(head, t("新分析"), () => {
        if (reset()) compose();
      });
      button(head, t("分析历史"), () => {
        if (reset()) return history();
      });
      button(head, t("个人框架"), () => {
        if (reset()) frames();
      });
    }
    button(head, t("关闭"), leave);
    dialog.showModal();
    function journal() {
      return adoptionJournal(owner, call);
    }
    function showTarget(parent, { target, sources }) {
      el(
        parent,
        "h3",
        target.label +
          " · " +
          (target.kind === "relation"
            ? t("建立关系")
            : target.id
              ? t("追加正文")
              : t("新建 ") + target.title),
      );
      el(parent, "article", target.content);
      el(parent, "p", t("AI 来源 · ") + sources.map(label).join("、"));
      if (target.attach)
        for (const source of sources.filter((s) => s.ranges))
          el(
            parent,
            "blockquote",
            t("添加引用 · ") + source.label + "\n" + source.quoteSnapshot,
          );
    }
    async function acknowledged(entry) {
      if (!active()) return;
      journal().clear(entry);
      recovery.replaceChildren();
      status.textContent = t("已写入");
      try {
        await refresh();
        cat = await call("catalog");
      } catch {
        status.textContent = t("已写入，列表刷新失败，请刷新查看");
      }
    }
    // Looking up a receipt is read-only. Only a user's explicit retry can write.
    async function recover() {
      const store = journal(),
        entry = store.pending();
      if (!entry) return false;
      recovery.replaceChildren();
      dialog.scrollTop = 0;
      const line = el(recovery, "p", t("正在核对此前的采纳结果…"));
      try {
        const state = await store.check(entry);
        if (!active() || !line.isConnected) return true;
        if (state.status === "committed") {
          const r = state.receipt;
          line.textContent =
            t("已核实此前采纳成功 · ") +
            (entry.pending.kind === "relation"
              ? t("知识关系")
              : entry.pending.id
                ? t("追加正文")
                : t("新建笔记")) +
            " · " +
            r.id +
            " · v" +
            r.revision +
            t("，无需重复写入。");
          button(recovery, t("知道了"), async () => {
            await acknowledged(entry);
            await recover();
          });
        } else if (state.status === "expired") {
          line.textContent = t(
            "此前操作没有提交回执，确认已失效。请重新预览后决定是否采纳。",
          );
          button(recovery, t("知道了"), () => {
            store.clear(entry);
            recovery.replaceChildren();
            return recover();
          });
        } else {
          line.textContent = t(
            "暂未收到采纳回执。可用原操作编号重新确认，已提交的内容不会重复写入。",
          );
          showTarget(recovery, state);
          button(recovery, t("确认重试原操作"), async () => {
            try {
              await store.retry(entry);
              await acknowledged(entry);
            } catch (e) {
              line.textContent = t(e.message);
              if (!store.pending()) recovery.replaceChildren();
              status.textContent = t(e.message);
            }
          });
          button(recovery, t("重新核对"), recover);
          button(recovery, t("放弃未提交操作"), async () => {
            const result = await call("cancelAdoption", {
              ticket: entry.pending.operationId,
            });
            if (result.status === "expired") {
              store.clear(entry);
              recovery.replaceChildren();
            }
            await recover();
          });
        }
      } catch {
        line.textContent = t("暂时无法确认此前写入，请恢复连接后核对。");
        button(recovery, t("重新核对"), recover);
      }
      return true;
    }
    async function provenance() {
      view(
        asset.kind === "note" ? t("笔记 · AI 来源") : t("知识关系 · AI 来源"),
      );
      const g = generation;
      const records = await call("provenance", asset);
      if (!active() || generation !== g) return;
      if (!records.length) el(main, "p", t("暂无 AI 采纳记录"));
      for (const record of records) {
        const block = expand(
          main,
          t("采纳于 ") + new Date(record.adoptedAt).toLocaleString(),
          true,
        );
        el(
          block,
          "small",
          t(modes[record.mode][0]) +
            " · " +
            record.model.model +
            " · " +
            record.model.baseUrl,
        );
        el(
          block,
          "small",
          t("生成于 ") + new Date(record.time).toLocaleString(),
        );
        el(block, "strong", t("实际采纳内容"));
        el(block, "article", record.content);
        for (const [i, source] of record.sources.entries()) {
          const state = {
            current: t("当前有效"),
            changed: t("来源已变化 · 历史版本"),
            unavailable: t("来源不可用"),
          }[source.status];
          const row = expand(
            block,
            i +
              1 +
              ". " +
              labels[source.kind] +
              " · " +
              source.label +
              " · v" +
              source.revision +
              " · " +
              state,
            true,
          );
          if (source.parseId) el(row, "small", t("解析版本 ") + source.parseId);
          el(row, "small", t("材料版本 ") + source.version);
          if (source.quoteSnapshot) el(row, "blockquote", source.quoteSnapshot);
          const quotes = record.citations.filter((c) => c.source === i + 1);
          el(
            row,
            "small",
            quotes.length ? t("生成时已核验的引用") : t("无已核验引用"),
          );
          for (const c of quotes) el(row, "blockquote", c.quote);
        }
      }
    }
    function key(r) {
      return r.kind + ":" + r.id;
    }
    function choose(r) {
      chosen.set(key(r), r);
    }
    function label(r) {
      const id = r.id;
      const value =
        r.label ??
        (r.kind === "note"
          ? cat.notes.find((n) => n.id === id)?.title ||
            cat.notes.find((n) => n.id === id)?.sample
          : cat.documents.find((d) => d.id === id)?.name);
      return labels[r.kind] + " · " + (value || id);
    }
    const names = (n) => n.title || n.sample || n.id;
    function compose(seed = {}) {
      view(previous ? t("继续追问") : t("从材料开始"));
      const mode = input(
        main,
        t("分析目的"),
        seed.mode ?? "understand",
        choices,
      );
      const framework = input(main, t("反思框架"), "", []);
      const instructions = input(
        main,
        t("本次指令 · 不修改框架"),
        seed.instructions ?? modes[mode.value][1],
        "long",
      );
      function sync() {
        framework.replaceChildren(new Option(t("系统预设"), ""));
        for (const item of cat.frameworks.filter(
          (f) => !f.archived && f.mode === mode.value,
        ))
          framework.add(new Option(item.name, item.id));
      }
      sync();
      mode.onchange = () => {
        sync();
        instructions.value = modes[mode.value][1];
      };
      framework.onchange = () => {
        const f = cat.frameworks.find((f) => f.id === framework.value);
        instructions.value = f
          ? [f.goal, f.instructions, f.steps, f.outputStructure]
              .filter(Boolean)
              .join("\n")
          : modes[mode.value][1];
        hint.textContent = f?.contextSuggestion || "";
      };
      const hint = el(main, "small");
      if (seed.frameworkId) framework.value = seed.frameworkId;
      const question = input(main, t("问题"), seed.question ?? "", "long");
      if (previous) {
        const d = expand(main, t("随附上一次问题与回答，可移除"));
        el(d, "pre", previous.question + "\n" + previous.answer);
        button(d, t("移除上次问答"), () => {
          previous = null;
          d.remove();
        });
      }
      el(main, "h3", t("已选材料"));
      const selected = el(main, "div");
      function draw() {
        selected.replaceChildren();
        if (!chosen.size) el(selected, "small", t("尚未选择材料"));
        for (const [k, r] of chosen) {
          const line = el(selected, "div", label(r));
          button(line, t("移除"), () => {
            chosen.delete(k);
            draw();
          });
        }
      }
      draw();
      const picks = expand(
        main,
        t("添加原文、译文、笔记、批注或关系"),
        !chosen.size,
      );
      function pick(kind, items) {
        if (!items.length) return;
        const box = el(picks, "div");
        const select = input(box, labels[kind], items[0][0], items);
        button(box, t("添加") + labels[kind], () => {
          const id = select.value;
          choose({ kind, id, label: select.selectedOptions[0].text });
          draw();
        });
      }
      const docs = cat.documents.map((d) => [d.id, d.name]);
      pick("document", docs);
      pick("translation", docs);
      pick(
        "note",
        cat.notes.map((n) => [n.id, names(n)]),
      );
      pick(
        "annotation",
        cat.annotations.map((a) => [a.id, a.sample]),
      );
      pick(
        "relation",
        cat.relations.map((r) => [
          r.id,
          [r.fromNoteId, r.toNoteId]
            .map((id) => cat.notes.find((n) => n.id === id)?.title || id)
            .join(r.direction === "both" ? " ↔ " : " → ") +
            " · " +
            r.explanation,
        ]),
      );
      const search = expand(main, t("授权站内检索个人笔记库"));
      el(
        search,
        "small",
        t("检索不调用模型。仅添加所选候选，发送前还可核对正文和摘录。"),
      );
      const q = input(search, t("关键词")),
        tag = input(search, t("标签"), "", [
          ["", t("全部")],
          ...cat.tags.map((t) => [t.id, t.name]),
        ]),
        doc = input(search, t("来源"), "", [["", t("全部")], ...docs]);
      const hits = el(search, "div");
      button(search, t("检索候选"), async () => {
        const ids = q.value.trim()
          ? new Set(await call("search", { query: q.value }))
          : null;
        hits.replaceChildren();
        for (const n of cat.notes.filter(
          (n) =>
            (!ids || ids.has(n.id)) &&
            (!tag.value ||
              cat.links.some((l) => l.note === n.id && l.tag === tag.value)) &&
            (!doc.value ||
              cat.sources.some((l) => l.note === n.id && l.doc === doc.value)),
        )) {
          button(hits, "＋ " + names(n), () => {
            choose({ kind: "note", id: n.id });
            draw();
          });
        }
        if (!hits.childElementCount) hits.textContent = t("未找到候选");
      });
      button(
        main,
        t("预览外发内容"),
        () =>
          prepare({
            mode: mode.value,
            question: question.value,
            instructions: instructions.value,
            frameworkId: framework.value,
            frameworkRevision: cat.frameworks.find(
              (f) => f.id === framework.value,
            )?.revision,
            refs: [...chosen.values()],
            prior: previous?.taskId,
          }),
        true,
      );
      button(main, t("配置模型"), () =>
        document.querySelector("#settings").click(),
      );
      button(main, t("验证连接"), () => prepare({ mode: "test" }));
    }
    async function prepare(payload) {
      const g = generation;
      const direct = directInfo();
      if (direct && !direct.configured)
        throw Error(t("请重新输入本页直连密钥"));
      const preview = await call(
        "prepare",
        direct ? { ...payload, browserModel: direct.model } : payload,
      );
      if (!active() || g !== generation) {
        if (!signal.aborted)
          call("discard", { taskId: preview.taskId }).catch(() => {});
        return;
      }
      tasks.add(preview.taskId);
      view(t("待确认 · ") + (t(modes[payload.mode]?.[0]) ?? t("连接测试")));
      el(
        main,
        "strong",
        (preview.browser ? t("浏览器直连") + " · " : "") +
          preview.model.model +
          " · " +
          preview.model.baseUrl +
          "/chat/completions",
      );
      el(
        main,
        "p",
        t(
          "确认后才发送。服务商可能保留请求并计费。临时结果默认不入历史，关闭后丢弃。有效至 ",
        ) + new Date(preview.expires).toLocaleString(),
      );
      if (payload.mode === "test") el(main, "article", "Reply OK");
      else {
        const data = JSON.parse(preview.messages.at(-1).content);
        el(
          main,
          "article",
          [data.instructions, data.question].filter(Boolean).join("\n"),
        );
        if (data.previous)
          el(
            main,
            "article",
            t("上轮问答\n") +
              data.previous.question +
              "\n" +
              data.previous.answer,
          );
        for (const [i, s] of preview.sources.entries()) {
          const d = expand(
            main,
            i + 1 + ". " + label(s) + " · v" + s.revision,
            true,
          );
          el(d, "article", data.materials[i].text);
        }
      }
      const raw = expand(main, t("核对完整请求消息"));
      for (const m of preview.messages)
        el(raw, "pre", m.role + "\n" + m.content);
      button(main, t("返回调整"), () => {
        call("discard", { taskId: preview.taskId }).catch(() => {});
        compose(payload.mode === "test" ? {} : payload);
      });
      button(main, t("确认发送"), () => run(preview, payload), true);
    }
    async function run({ taskId, browser, messages, model }, payload) {
      const local = directInfo();
      if (!!local !== !!browser || (local && local.model !== model.model))
        throw Error(t("直连配置已变化，请重新确认。"));
      localRun = new AbortController();
      view(t("请求中"));
      running = taskId;
      const g = generation;
      const stop = button(main, t("停止接收"), async () => {
        status.textContent = t("取消请求中 · 上游仍可能执行或计费");
        localRun?.abort();
        await call("cancel", { taskId });
      });
      const timer = setInterval(async () => {
        try {
          const r = await call("status", { taskId });
          if (active() && running === taskId && r.status === "generating")
            main.querySelector("h2").textContent = t("生成中");
        } catch {}
      }, 2000);
      try {
        let r = await call("run", { taskId, confirm: true, browser });
        if (browser) {
          if (!r.browser || !active())
            throw Error(t("直连配置已变化，请重新确认。"));
          const abort = AbortSignal.any([signal, localRun.signal]);
          try {
            const result = await browserCompletion(
              model.model,
              messages,
              abort,
            );
            abort.throwIfAborted();
            r = await call("browser-result", {
              taskId,
              confirm: true,
              browser: true,
              ...result,
            });
          } catch (e) {
            if (active()) await call("cancel", { taskId }).catch(() => {});
            throw e;
          }
        }
        if (!active() || g !== generation) return;
        if (payload.mode === "test") {
          compose();
          status.textContent = t("连接成功");
          return;
        }
        dirty = true;
        result(r, { taskId });
      } catch (e) {
        if (!active() || g !== generation) return;
        view(t("请求未完成"));
        let state;
        try {
          state = (await call("status", { taskId })).status;
        } catch {}
        if (!active()) return;
        el(
          main,
          "p",
          state === "cancelled" && (!browser || localRun?.signal.aborted)
            ? t("已取消本地接收，上游仍可能执行或计费。")
            : t(e.message) + t(" · 上游可能已计费"),
        );
        if (["complete", "partial"].includes(state))
          button(main, t("取回结果（不重发）"), async () => {
            const r = await call("detail", { taskId });
            dirty = true;
            result(r, { taskId });
          });
        button(main, t("重新核对后重试"), () => prepare(payload));
        button(main, t("调整材料"), () =>
          compose(payload.mode === "test" ? {} : payload),
        );
      } finally {
        clearInterval(timer);
        localRun = null;
        running = null;
        stop.remove();
      }
    }
    function result(r, ref) {
      if (!active()) return;
      historyId = ref.analysisId;
      view(
        (r.partial ? t("部分完成") : t("AI 解读")) +
          " · " +
          t(modes[r.mode][0]),
      );
      el(
        main,
        "small",
        r.model.model +
          " · " +
          r.model.baseUrl +
          " · " +
          new Date(r.time).toLocaleString(),
      );
      el(main, "p", r.question);
      const meta = expand(main, t("实际指令与框架"));
      el(
        meta,
        "pre",
        (r.framework
          ? r.framework.name + " · v" + r.framework.revision + "\n"
          : "") + r.instructions,
      );
      el(
        main,
        "small",
        t("模型解释与推测，仅以下单独核验的摘录可视为材料原句。"),
      );
      el(main, "article", r.answer);
      if (r.partial)
        el(main, "p", t("模型未返回完整回答，仅展示已收到的部分。"));
      for (const [i, s] of r.sources.entries()) {
        const d = expand(
          main,
          i +
            1 +
            ". " +
            label(s) +
            " · v" +
            s.revision +
            " · " +
            {
              current: t("当前"),
              changed: t("历史版本"),
              unavailable: t("来源不可用"),
            }[s.status],
          true,
        );
        if (s.parseId) el(d, "small", t("解析版本 ") + s.parseId);
        for (const c of r.citations.filter((c) => c.source === i + 1)) {
          el(d, "blockquote", c.quote);
          if (c.ranges && s.status === "current")
            button(d, t("定位引文"), async () => {
              const latest = await call("detail", ref);
              if (latest.sources[i].status !== "current")
                throw Error(t("来源已变化"));
              if (leave()) await go({ ...s, ranges: c.ranges });
            });
        }
        if (s.status === "current" && (s.documentId || s.kind === "note"))
          button(d, t("查看来源"), async () => {
            const latest = await call("detail", ref);
            if (latest.sources[i].status !== "current")
              throw Error(t("来源已变化"));
            if (leave()) await go(s);
          });
      }
      button(main, t("复制回答"), () =>
        navigator.clipboard.writeText(r.answer),
      );
      if (!historyId)
        button(main, t("保存分析"), async (b) => {
          const saved = await call("save", { ...ref, confirm: true });
          dirty = false;
          b.textContent = t("已保存");
          b.onclick = null;
          status.textContent = t("已保存至分析历史");
        });
      button(main, historyId ? t("基于历史新建") : t("继续追问"), () => {
        chosen.clear();
        for (const s of r.sources.filter((s) => s.status === "current"))
          choose(s);
        previous = historyId
          ? null
          : { taskId: ref.taskId, question: r.question, answer: r.answer };
        compose({
          mode: historyId ? r.mode : "custom",
          instructions: historyId ? r.instructions : "",
          question: historyId ? r.question : "",
        });
      });
      if (historyId)
        button(main, t("删除分析"), async () => {
          if (!confirm(t("删除分析？已采纳的笔记与关系会保留。"))) return;
          await call("delete", {
            confirm: true,
            id: historyId,
            revision: r.revision,
            operationId: op(),
          });
          await history();
        });
      else
        button(main, t("丢弃"), () => {
          if (reset()) compose();
        });
      const adoption = expand(main, t("采纳为笔记 · 可编辑或仅保留部分"));
      const dest = input(adoption, t("写入目标"), "", [
        ["", t("新建笔记")],
        ...cat.notes.map((n) => [n.id, t("追加 · ") + names(n)]),
      ]);
      const title = input(
        adoption,
        t("新笔记标题"),
        r.question.slice(0, 80) || t(modes[r.mode][0]),
      );
      const body = input(adoption, t("采纳内容"), r.answer, "long");
      const attach = el(
        el(adoption, "label", t("同时添加已核验的选区及批注引用")),
        "input",
      );
      attach.type = "checkbox";
      attach.parentElement.hidden =
        !r.sources.some((s) => s.ranges) ||
        r.sources.some((s) => s.ranges && s.status !== "current");
      button(adoption, t("预览笔记"), () =>
        previewWrite({
          kind: "note",
          attach: attach.checked,
          id: dest.value,
          title: title.value,
          content: body.value,
        }),
      );
      function edge(e) {
        const d = expand(
          main,
          e ? t("关联建议 · 查看或修改") : t("手动选择关联"),
          !!e,
        );
        const notes = cat.notes.map((n) => [n.id, names(n)]);
        const from = input(d, t("起点"), e?.from ?? notes[0]?.[0], notes),
          to = input(d, t("终点"), e?.to ?? notes[1]?.[0], notes);
        const type = input(
          d,
          t("关系"),
          e?.type ?? "similar",
          cat.relationTypes
            .filter((t) => !t.archived)
            .map((t) => [
              t.id,
              t.name + (t.direction === "both" ? " ↔" : " →"),
            ]),
        );
        const reason = input(d, t("依据与说明"), e?.reason ?? "", "long");
        button(d, t("预览关系"), () =>
          previewWrite({
            kind: "relation",
            fromNoteId: from.value,
            toNoteId: to.value,
            typeId: type.value,
            content: reason.value,
          }),
        );
        if (e) button(d, t("拒绝建议"), () => d.remove());
      }
      if (cat.notes.length >= 2) {
        for (const e of r.suggestions) edge(e);
        edge();
      }
      async function previewWrite(target) {
        try {
          if (await recover()) return;
        } catch {
          throw Error(t("本机存储不可用，无法安全采纳。"));
        }
        const data = await call("preview", { ...ref, target });
        if (!active()) return;
        const confirmBox = el(dialog, "dialog");
        confirmBox.className = "ai-sheet";
        showTarget(confirmBox, data);
        const msg = el(confirmBox, "p");
        button(confirmBox, t("取消"), () => confirmBox.close());
        button(
          confirmBox,
          t("确认写入"),
          async () => {
            const store = journal();
            try {
              if (store.pending()) {
                confirmBox.close();
                await recover();
                return;
              }
              const { entry } = await store.start(data);
              confirmBox.close();
              await acknowledged(entry);
            } catch (e) {
              msg.textContent = t(e.message);
              if (active() && store.pending()) {
                confirmBox.close();
                await recover();
              }
            }
          },
          true,
        );
        confirmBox.onclose = () => confirmBox.remove();
        confirmBox.showModal();
      }
    }
    async function history() {
      view(t("Reflect / 分析历史"));
      const q = input(main, t("搜索问题或结果")),
        kind = input(main, t("任务类型"), "", [["", t("全部")], ...choices]),
        sort = input(main, t("顺序"), "new", [
          ["new", t("最新优先")],
          ["old", t("最早优先")],
        ]);
      const related = note?.id || documentId;
      const scope = input(
        main,
        t("范围"),
        "",
        related
          ? [
              ["", t("全部")],
              [related, t("当前材料")],
            ]
          : [["", t("全部")]],
      );
      const list = el(main, "div");
      async function draw() {
        const rows = await call("history", { query: q.value });
        list.replaceChildren();
        for (const r of sort.value === "old" ? rows.reverse() : rows) {
          if (
            (scope.value && !r.ids.includes(scope.value)) ||
            (kind.value && r.mode !== kind.value) ||
            (!r.match && !r.question.includes(q.value))
          )
            continue;
          button(
            list,
            t(modes[r.mode][0]) +
              " · " +
              r.created.slice(0, 10) +
              " · " +
              (r.question || r.sample),
            async () => {
              const ref = { analysisId: r.id };
              result(await call("detail", ref), ref);
            },
          );
        }
        if (!list.childElementCount) list.textContent = t("暂无分析");
      }
      button(main, t("查询"), draw);
      await draw();
    }
    function frames() {
      view(t("个人反思框架"));
      button(main, t("新建框架"), () => edit({}));
      for (const [mode, name] of choices.slice(0, 5))
        button(main, t("复制 · ") + name, () =>
          edit({ name, mode, instructions: modes[mode][1] }),
        );
      for (const f of cat.frameworks) {
        const row = el(
          main,
          "div",
          f.name + " · v" + f.revision + (f.archived ? t(" · 已归档") : ""),
        );
        button(row, t("编辑"), () => edit(f));
        button(row, t("复制"), () =>
          edit({ ...f, id: undefined, revision: 0, archived: false }),
        );
        for (const action of ["archive", "delete"])
          button(
            row,
            action === "delete"
              ? t("删除")
              : f.archived
                ? t("恢复")
                : t("归档"),
            async () => {
              if (
                action === "delete" &&
                !confirm(t("删除框架？历史分析不受影响。"))
              )
                return;
              await save({ ...f, action, archived: !f.archived });
            },
          );
      }
      async function save(value) {
        await call("framework", { ...value, operationId: op() });
        cat = await call("catalog");
        frames();
      }
      function edit(f) {
        view(t("编辑框架"));
        const fields = {
          mode: input(main, t("模式"), f.mode ?? "reflect", choices),
        };
        for (const [k, label] of Object.entries({
          name: t("名称"),
          description: t("描述"),
          goal: t("分析目标"),
          instructions: t("指令"),
          steps: t("步骤"),
          outputStructure: t("输出结构"),
          contextSuggestion: t("材料建议（不会自动授权）"),
        }))
          fields[k] = input(
            main,
            label,
            f[k] ?? "",
            k === "instructions" ? "long" : undefined,
          );
        button(
          main,
          t("保存框架"),
          () =>
            save({
              revision: f.revision ?? 0,
              id: f.id,
              archived: f.archived,
              ...Object.fromEntries(
                Object.entries(fields).map(([k, v]) => [k, v.value]),
              ),
            }),
          true,
        );
      }
    }
    try {
      if (page === "provenance") return await provenance();
      cat = await call("catalog");
      if (!active()) return;
      try {
        await recover();
      } catch {
        el(recovery, "p", t("本机存储不可用，无法安全采纳。"));
      }
      if (!active()) return;
      if (note) choose({ kind: "note", id: note.id });
      if (selection)
        choose({ ...selection, kind: "selection", id: documentId });
      if (page === "history") await history();
      else if (page === "frames") frames();
      else compose();
    } catch (e) {
      status.textContent = t(e.message);
    }
  };
}
