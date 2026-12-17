export function providerError(status, body) {
  let code, message;
  try {
    ({ code, message } = JSON.parse(body).error);
  } catch {}
  const imageRejected =
    [400, 415, 422].includes(status) &&
    (code === "unsupported_image_input" ||
      /(?:model (?:does not support|cannot accept) image|image (?:input|inputs|content) (?:is |are )?not supported|does not support (?:vision|image_url)|不支持图片输入)/i.test(
        String(message),
      ));
  const msg = imageRejected
    ? "该接口或模型明确不支持图片输入。"
    : status === 401 || status === 403
      ? "鉴权失败，请检查密钥和模型权限。"
      : code === "model_not_found"
        ? "找不到模型，请核对模型名称与权限。"
        : status === 404
          ? "找不到接口或模型，请检查基地址和模型名称。"
          : status === 429
            ? "请求受限，请检查额度或稍后重试。"
            : status === 408 || status === 504
              ? "模型请求超时，请稍后重试。"
              : status >= 500
                ? "模型服务暂不可用，请稍后重试。"
                : "模型服务拒绝请求，请核对接口格式与模型。";
  return Object.assign(Error(msg), { status: 502, imageRejected });
}
