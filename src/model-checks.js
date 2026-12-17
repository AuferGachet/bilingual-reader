import { browserProbe, OPENAI } from "./browser-model.js";
import { t } from "./experience/locale.js";
export function modelChecks(api) {
  const find = (s) => document.querySelector(s),
    form = find("#api-form"),
    cancel = find("#cancel-check");
  const buttons = [...form.querySelectorAll("[data-check]")];
  const fields = [...form.querySelectorAll("input,select")];
  const messages = {
    connected: "文本连接成功",
    verified: "图片理解验证通过",
    unsupported: "该接口或模型明确不支持图片输入。",
    uncertain: "图片回答不匹配，暂无法确认图片理解能力。",
  };
  let current;
  const panel = find("#probe-confirm");
  const [accept, decline] = panel.querySelectorAll("button");
  function dismiss() {
    panel.hidden = true;
    accept.onclick = null;
    panel.querySelector("p").textContent = "";
  }
  decline.onclick = dismiss;
  function lock(value) {
    for (const b of [
      ...buttons,
      ...fields,
      form.querySelector("[type=submit]"),
      find("#clear-api"),
    ])
      b.disabled = value;
    cancel.hidden = !value;
  }
  function reset() {
    dismiss();
    current?.abort();
    current = null;
    lock(false);
    for (const b of buttons) find("#check-" + b.dataset.check).textContent = "";
  }
  form.addEventListener("input", reset);
  find("#config").addEventListener("close", reset);
  cancel.onclick = () => current?.abort();
  for (const b of buttons)
    b.onclick = async () => {
      if (current || !form.reportValidity()) return;
      const kind = b.dataset.check;
      const baseUrl = find("#api-base").value.trim(),
        model = find("#api-model").value.trim(),
        apiKey = find("#api-key").value;
      const material = t(
        kind === "text" ? "固定文本 Reply OK" : "随机生成的四色图片和识别指令",
      );
      const direct = find("#api-mode").value === "browser";
      panel.querySelector("p").textContent = [
        t("确认发送测试请求？"),
        direct ? OPENAI : baseUrl,
        model,
        material,
        t("服务商可能计费。不会发送文档或笔记。"),
      ].join(" · ");
      panel.hidden = false;
      panel.scrollIntoView({ block: "nearest" });
      accept.onclick = async () => {
        dismiss();
        if (current || direct !== (find("#api-mode").value === "browser"))
          return;
        const op = (current = new AbortController()),
          start = performance.now();
        const out = find("#check-" + kind);
        const prefix = t(kind === "text" ? "文本" : "图片") + " · ";
        lock(true);
        find("#api-error").textContent = "";
        const tick = () =>
          current === op &&
          (out.textContent =
            prefix +
            t("正在测试") +
            " · " +
            Math.floor((performance.now() - start) / 1000) +
            " s");
        tick();
        const timer = setInterval(tick, 1000);
        try {
          const signal = AbortSignal.any([
            op.signal,
            AbortSignal.timeout(35000),
          ]);
          if (direct) await api("/config", { signal });
          const data = direct
            ? await browserProbe(kind, model, apiKey, signal)
            : await api("/config/test", {
                method: "POST",
                signal,
                body: { kind, model, baseUrl, apiKey, confirm: true },
              });
          if (current !== op) return;
          out.textContent =
            prefix +
            t(messages[data.result]) +
            " · " +
            (data.elapsedMs / 1000).toFixed(2) +
            " s";
        } catch (e) {
          if (current !== op) return;
          out.textContent =
            prefix +
            t(
              op.signal.aborted
                ? "已取消测试"
                : e.name === "TimeoutError"
                  ? "模型请求超时，请稍后重试。"
                  : e.message,
            );
        } finally {
          clearInterval(timer);
          if (current === op) {
            current = null;
            lock(false);
          }
        }
      };
    };
  return reset;
}
