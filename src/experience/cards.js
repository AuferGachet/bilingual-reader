export function restoreRound(owner, storage) {
  try {
    const saved = JSON.parse(
      (storage ?? localStorage).getItem("rrc:round:" + owner),
    );
    if (
      saved &&
      Array.isArray(saved.ids) &&
      saved.ids.every((x) => typeof x === "string") &&
      Number.isInteger(saved.index) &&
      saved.index >= 0 &&
      saved.index < saved.ids.length &&
      typeof saved.key === "string"
    )
      return saved;
  } catch {}
}
export function rememberRound(owner, round, key, storage) {
  try {
    (storage ?? localStorage).setItem(
      "rrc:round:" + owner,
      JSON.stringify({ ids: round.ids, index: round.index, key }),
    );
    return true;
  } catch {
    return false;
  }
}
export function stepFor(dx, dy, width, held) {
  return held >= 110 &&
    Math.abs(dx) >= Math.min(84, Math.max(45, width * 0.23)) &&
    Math.abs(dx) > Math.abs(dy) * 1.35
    ? Math.sign(-dx)
    : 0;
}
export function paper(card, flip, inspect) {
  let drag;
  function reset() {
    drag = null;
    card.classList.remove("holding");
    card.style.transform = "";
  }
  card.onpointerdown = (e) => {
    if (!e.isPrimary || e.button || e.target.closest("button,summary,input,a"))
      return;
    drag = { x: e.clientX, y: e.clientY, time: e.timeStamp, id: e.pointerId };
  };
  card.onpointermove = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y;
    if (!drag.active) {
      if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx)) return reset();
      if (
        e.timeStamp - drag.time < 110 ||
        Math.abs(dx) < 6 ||
        !getSelection()?.isCollapsed
      )
        return;
      drag.active = true;
      card.setPointerCapture(e.pointerId);
      card.classList.add("holding");
    }
    card.style.transform =
      "translateX(" + dx + "px) rotate(" + dx * 0.025 + "deg)";
  };
  card.onpointerup = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y,
      elapsed = e.timeStamp - drag.time;
    const step = stepFor(dx, dy, card.offsetWidth, elapsed);
    reset();
    if (!getSelection()?.isCollapsed) return;
    if (step) flip(step);
    else if (Math.hypot(dx, dy) < 6 && elapsed < 350) inspect();
  };
  card.onpointercancel = reset;
  card.onlostpointercapture = (e) => {
    if (e.target === card) reset();
  };
  card.onkeydown = (e) => {
    if (
      (e.target === card || e.target.tagName === "P") &&
      ["ArrowRight", "ArrowLeft", "Enter"].includes(e.key)
    ) {
      e.preventDefault();
      if (e.key === "Enter") inspect();
      else flip(e.key === "ArrowRight" ? 1 : -1);
    }
  };
}
