export function accountSession(clear, send = fetch) {
  let scope = new AbortController(),
    owner;
  function reset(user) {
    scope.abort();
    scope = new AbortController();
    owner = user?.id;
    clear(user);
  }
  async function api(route, options = {}, file = false) {
    const signal = options.signal
      ? AbortSignal.any([scope.signal, options.signal])
      : scope.signal;
    signal.throwIfAborted();
    const response = await send("./api" + route, {
      ...options,
      signal,
      headers: {
        "Content-Type": "application/json",
        "X-Reader-Account": owner ?? "anonymous",
        ...options.headers,
      },
      body:
        options.body === undefined ? undefined : JSON.stringify(options.body),
    });
    signal.throwIfAborted();
    if (response.status === 401) {
      if (route !== "/login") reset(null);
      throw Object.assign(
        Error(route === "/login" ? "账号或密码错误" : "请重新登录"),
        { status: 401 },
      );
    }
    if (response.ok && typeof file === "function" && response.body?.getReader) {
      const reader = response.body.getReader(),
        chunks = [];
      let received = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          signal.throwIfAborted();
          if (done) break;
          chunks.push(value);
          received += value.byteLength;
          file(received);
        }
        return new Blob(chunks, {
          type: response.headers.get("Content-Type") || "",
        });
      } finally {
        reader.releaseLock();
      }
    }
    const value = await (file && response.ok
      ? response.blob()
      : response.json().catch(() => {
          signal.throwIfAborted();
          throw Object.assign(Error("服务器响应异常，请稍后重试"), {
            status: response.status,
          });
        }));
    signal.throwIfAborted();
    if (!response.ok)
      throw Object.assign(Error(value?.error || "操作失败"), {
        status: response.status,
      });
    return value;
  }
  return {
    reset,
    api,
    get signal() {
      return scope.signal;
    },
  };
}
