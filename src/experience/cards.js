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
export function neighbor(index, step, length) {
  return length > 1 ? (index + step + length) % length : index;
}

// Transform the actual incoming sheet, then promote that same DOM node.
// The caller owns the round and never changes its cursor during motion.
export function paper(stack, current, adjacent, commit, inspect) {
  let drag,
    busy = false;
  const selected = () => !getSelection()?.isCollapsed;
  const shift = (dx) =>
    "translate3d(" +
    dx +
    "px,0,0) rotate(" +
    Math.max(-9, Math.min(9, dx * 0.025)) +
    "deg)";
  function reveal(dx) {
    const step = dx < 0 ? 1 : -1;
    const next = adjacent(step);
    if (!next) {
      current().style.transform = "";
      return;
    }
    for (const sheet of stack.children) {
      if (sheet === current()) continue;
      sheet.classList.toggle("incoming", sheet === next);
      sheet.style.transform = "";
    }
    const progress = Math.min(1, Math.abs(dx) / current().offsetWidth);
    next.style.transform =
      "translateY(" +
      (1 - progress) * 7 +
      "px) scale(" +
      (0.98 + 0.02 * progress) +
      ")";
    current().style.transform = shift(dx);
  }
  async function settle(step) {
    if (busy) return;
    const card = current();
    const next = step ? adjacent(step) : stack.querySelector(".incoming");
    if (!card || !next) return;
    busy = true;
    next.classList.add("incoming");
    const distance = (stack.clientWidth + card.offsetWidth) / 2 + 100;
    const end = step ? shift(-step * distance) : "none";
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const timing = {
        duration: step ? 280 : 210,
        easing: "cubic-bezier(.22,.75,.22,1)",
        fill: "forwards",
      };
      const animations = [
        card.animate(
          [{ transform: getComputedStyle(card).transform }, { transform: end }],
          timing,
        ),
        next.animate(
          [
            { transform: getComputedStyle(next).transform },
            { transform: step ? "none" : "translateY(7px) scale(.98)" },
          ],
          timing,
        ),
      ];
      await Promise.allSettled(animations.map((a) => a.finished));
      for (const a of animations) a.cancel();
    }
    card.style.transform = next.style.transform = "";
    next.classList.remove("incoming");
    if (step && stack.isConnected) commit(step, next);
    busy = false;
  }
  function flip(step) {
    if (!drag && !busy) void settle(step);
  }
  stack.onpointerdown = (e) => {
    if (
      busy ||
      !e.isPrimary ||
      e.button ||
      !current()?.contains(e.target) ||
      e.target.closest("button,summary,input,a")
    )
      return;
    drag = { x: e.clientX, y: e.clientY, time: e.timeStamp, id: e.pointerId };
  };
  stack.onpointermove = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y;
    if (!drag.active) {
      if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx)) {
        drag = null;
        return;
      }
      if (
        e.timeStamp - drag.time < 110 ||
        Math.abs(dx) < 6 ||
        selected() ||
        !adjacent(dx < 0 ? 1 : -1)
      )
        return;
      drag.active = true;
      current().setPointerCapture(e.pointerId);
      current().classList.add("holding");
    }
    reveal(dx);
  };
  function release(e, cancel) {
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y,
      elapsed = e.timeStamp - drag.time;
    const active = drag.active;
    drag = null;
    current().classList.remove("holding");
    if (active) {
      const step =
        cancel || selected()
          ? 0
          : stepFor(dx, dy, current().offsetWidth, elapsed);
      if (step) reveal(dx);
      void settle(step && adjacent(step) ? step : 0);
    } else if (
      !cancel &&
      !selected() &&
      Math.hypot(dx, dy) < 6 &&
      elapsed < 350
    )
      inspect();
  }
  stack.onpointerup = (e) => release(e, false);
  stack.onpointercancel = (e) => release(e, true);
  stack.onlostpointercapture = (e) => {
    if (e.target === current()) release(e, true);
  };
  stack.onkeydown = (e) => {
    if (
      (e.target === current() || e.target.classList.contains("k-content")) &&
      ["ArrowRight", "ArrowLeft", "Enter"].includes(e.key) &&
      !e.shiftKey &&
      !selected()
    ) {
      e.preventDefault();
      if (e.key === "Enter") {
        if (!busy && !drag) inspect();
      } else flip(e.key === "ArrowRight" ? 1 : -1);
    }
  };
  return flip;
}
