// Blob bytes never leave the active account session. Metadata and permissions
// are fetched again on every open before an immutable digest can hit the cache.
export function originalCache(limit = 48 * 1024 * 1024) {
  const entries = new Map();
  let total = 0;
  return {
    async read(doc, download, hash, signal) {
      signal.throwIfAborted();
      const key = doc.id + ":" + doc.sha256;
      const cached = entries.get(key);
      if (cached) {
        entries.delete(key);
        entries.set(key, cached);
        return cached;
      }
      const blob = await download();
      const digest = await hash(await blob.arrayBuffer());
      signal.throwIfAborted();
      if (digest !== doc.sha256) throw Error("原件版本不一致");
      if (blob.size <= limit && !entries.has(key)) {
        while (total + blob.size > limit) {
          const oldest = entries.keys().next().value;
          total -= entries.get(oldest).size;
          entries.delete(oldest);
        }
        total += blob.size;
        entries.set(key, blob);
      }
      return blob;
    },
    clear() {
      entries.clear();
      total = 0;
    },
  };
}

export function targetPages(parse, target) {
  const byId = new Map(parse.segments.map((s) => [s.id, s.page]));
  const pages =
    target?.resolutionState === "exact"
      ? (target.ranges ?? []).map((r) => byId.get(r.segmentKey))
      : [byId.get(target?.segmentHint) ?? target?.pageHint];
  return [
    ...new Set(
      pages.filter(
        (n) => Number.isInteger(n) && n >= 1 && n <= parse.pageCount,
      ),
    ),
  ];
}

// Keep the verified text DOM for selections and anchors. Reclaim only the
// bitmap when the page leaves the preload window.
export async function pdfWindow({
  pdf,
  parse,
  left,
  signal,
  position,
  draw,
  onError,
}) {
  const width = Math.max(
    120,
    (left.clientWidth || Math.min(innerWidth, 800)) -
      (innerWidth < 760 ? 10 : 36),
  );
  const groups = new Map();
  for (const s of parse.segments) {
    if (!groups.has(s.page)) groups.set(s.page, []);
    groups.get(s.page).push(s);
  }
  const pages = await Promise.all(
    Array.from({ length: pdf.numPages }, async (_, i) => {
      const page = await pdf.getPage(i + 1);
      const viewport = page.getViewport({
        scale: width / page.getViewport({ scale: 1 }).width,
      });
      const wrap = document.createElement("div"),
        inner = document.createElement("div");
      wrap.className = "pdf-page";
      inner.className = "pdf-inner";
      wrap.dataset.page = i + 1;
      for (const dim of ["width", "height"]) {
        wrap.dataset[dim] = viewport[dim];
        wrap.style[dim] = inner.style[dim] = viewport[dim] + "px";
      }
      for (const key of ["--scale-factor", "--total-scale-factor"])
        wrap.style.setProperty(key, viewport.scale);
      wrap.append(inner);
      return {
        page,
        viewport,
        wrap,
        inner,
        groups: groups.get(i + 1) ?? [],
        visible: false,
      };
    }),
  );
  signal.throwIfAborted();
  left.replaceChildren(...pages.map((p) => p.wrap));
  function release(p) {
    if (p.job) return;
    const canvas = p.inner.querySelector("canvas");
    if (canvas) {
      canvas.remove();
      canvas.width = canvas.height = 0;
    }
  }
  function ensure(n) {
    signal.throwIfAborted();
    const p = pages[n - 1];
    if (!p || p.job) return p?.job;
    if (p.inner.querySelector("canvas")) return;
    p.job = draw(p)
      .then(() => {
        if (!signal.aborted) left.dispatchEvent(new Event("pdf-rendered"));
      })
      .finally(() => {
        p.job = null;
        if (signal.aborted || !p.visible) release(p);
      });
    return p.job;
  }
  const observer = new IntersectionObserver(
    (entries) => {
      if (signal.aborted) return;
      for (const entry of entries) {
        const n = Number(entry.target.dataset.page),
          p = pages[n - 1];
        p.visible = entry.isIntersecting;
        if (p.visible)
          Promise.resolve(ensure(n)).catch((e) => {
            if (!signal.aborted) onError(e);
          });
        else release(p);
      }
    },
    { root: left, rootMargin: "650px 0px" },
  );
  signal.addEventListener(
    "abort",
    () => {
      observer.disconnect();
      pages.forEach(release);
    },
    { once: true },
  );
  const initial = targetPages(parse, position?.target);
  if (!initial.length) initial.push(1);
  for (const n of initial) if (pages[n - 1]) pages[n - 1].visible = true;
  await Promise.all(initial.map(ensure));
  signal.throwIfAborted();
  return {
    observe() {
      if (!signal.aborted) for (const p of pages) observer.observe(p.wrap);
    },
    async prepare(target) {
      for (const n of targetPages(parse, target)) {
        const p = pages[n - 1];
        if (p && !p.inner.querySelector(".textLayer")) await ensure(n);
      }
      signal.throwIfAborted();
    },
  };
}
