import { providerError } from "./provider-error.js";
export const OPENAI = "https://api.openai.com/v1";

function validate(model, key) {
  if (!model.trim() || model.length > 150) throw Error("请输入模型名称");
  if (!key || !/^[!-~]+$/.test(key)) throw Error("请重新输入本页直连密钥");
  if (model.includes(key) || /^sk-/i.test(model.trim()))
    throw Error("请输入模型名称");
}

// The browser key stays inside this module. Only a non-secret mode preference
// survives reload; never fall back to server credentials after an error.
let owner,
  enabled = false,
  current,
  lifetime = new AbortController();
const preference = () => "rrc:browser-openai:" + owner;
export function resetDirect(id) {
  lifetime.abort();
  lifetime = new AbortController();
  current = undefined;
  owner = id;
  enabled = false;
  try {
    enabled = !!id && sessionStorage.getItem(preference()) === "1";
  } catch {}
}
export function directInfo() {
  return enabled
    ? {
        browser: true,
        configured: !!current,
        baseUrl: OPENAI,
        model: current?.model ?? "",
      }
    : null;
}
export function setDirect(model, key) {
  if (!owner) throw Error("请重新登录");
  if (model !== null) {
    key = key.trim() || current?.key;
    validate(model, key);
  }
  lifetime.abort();
  lifetime = new AbortController();
  enabled = model !== null;
  current = enabled ? { model: model.trim(), key } : undefined;
  try {
    if (enabled) sessionStorage.setItem(preference(), "1");
    else sessionStorage.removeItem(preference());
  } catch {}
}
async function request({ model, key }, messages, signal) {
  validate(model, key);
  signal.throwIfAborted();
  let response, body;
  try {
    response = await fetch(OPENAI + "/chat/completions", {
      method: "POST",
      mode: "cors",
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + key,
      },
      body: JSON.stringify({ model, messages, store: false }),
    });
    body = await response.text();
  } catch {
    signal.throwIfAborted();
    throw Error("浏览器无法直连 OpenAI，请检查网络或跨域限制。");
  }
  signal.throwIfAborted();
  if (!response.ok) throw providerError(response.status, body);
  let choice;
  try {
    choice = JSON.parse(body).choices?.[0];
  } catch {}
  const content = choice?.message?.content;
  if (
    typeof content !== "string" ||
    !content.trim() ||
    content.length > 200000 ||
    content.includes(key)
  )
    throw Error("模型响应无效，请重试。");
  return {
    content,
    partial: !!choice.finish_reason && choice.finish_reason !== "stop",
  };
}
export async function browserCompletion(model, messages, signal) {
  if (!enabled || !current || current.model !== model)
    throw Error("直连配置已变化，请重新确认。");
  return request(
    current,
    messages,
    AbortSignal.any([signal, lifetime.signal, AbortSignal.timeout(90000)]),
  );
}
function challenge() {
  const canvas = document.createElement("canvas");
  canvas.width = 384;
  canvas.height = 96;
  const ctx = canvas.getContext("2d");
  const pool = ["red", "green", "blue", "yellow", "black", "white"];
  const colors = Array.from(
    crypto.getRandomValues(new Uint32Array(4)),
    (n, i) => {
      const [name] = pool.splice(n % pool.length, 1);
      ctx.fillStyle = name;
      ctx.fillRect(i * 96, 0, 96, 96);
      return name;
    },
  );
  return {
    answer: colors.join(" "),
    content: [
      {
        type: "text",
        text: "Name the four equal color bands from left to right. Use only red green blue yellow black white. Return exactly four words.",
      },
      { type: "image_url", image_url: { url: canvas.toDataURL("image/png") } },
    ],
  };
}
export async function browserProbe(kind, model, key, signal) {
  const { answer, content } =
    kind === "image" ? challenge() : { content: "Reply OK" };
  const start = performance.now();
  let result;
  try {
    const reply = await request(
      { model: model.trim(), key: key.trim() || current?.key },
      [{ role: "user", content }],
      AbortSignal.any([signal, lifetime.signal]),
    );
    result = !answer
      ? "connected"
      : !reply.partial &&
          reply.content
            .toLowerCase()
            .replace(/[^a-z]+/g, " ")
            .trim() === answer
        ? "verified"
        : "uncertain";
  } catch (e) {
    if (!answer || !e.imageRejected) throw e;
    result = "unsupported";
  }
  return { result, elapsedMs: Math.round(performance.now() - start) };
}
