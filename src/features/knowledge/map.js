// Bounded SVG view. User text is inserted only via textContent.
export function drawMap(
  parent,
  { nodes, edges },
  { title, select, selected, center, edgeLabel, inspect, view },
) {
  const svg = (tag, parent, attrs, text) => {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    if (text) el.textContent = text;
    parent.append(el);
    return el;
  };
  const canvas = svg("svg", parent, {
    class: "network",
    "aria-label": "知识图谱",
  });
  const defs = svg("defs", canvas, {});
  const marker = svg("marker", defs, {
    id: "k-arrow",
    orient: "auto-start-reverse",
    markerWidth: 7,
    markerHeight: 7,
    refX: 6,
    refY: 3,
  });
  svg("path", marker, { d: "M0 0L6 3L0 6Z", fill: "#dc9eb5" });
  const coords = new Map(),
    others = nodes.filter((n) => n.id !== center);
  if (center) coords.set(center, [0, 0]);
  others.forEach((n, i) => {
    const ring = Math.floor(i / 8) + 1,
      angle =
        (2 * Math.PI * (i % 8)) / Math.min(8, others.length - 8 * (ring - 1));
    coords.set(n.id, [
      Math.cos(angle) * ring * 265,
      Math.sin(angle) * ring * 185,
    ]);
  });
  function fit() {
    const w = canvas.clientWidth || 680,
      h = canvas.clientHeight || 470;
    canvas.setAttribute(
      "viewBox",
      [
        view.x - w / view.zoom / 2,
        view.y - h / view.zoom / 2,
        w / view.zoom,
        h / view.zoom,
      ].join(" "),
    );
  }
  fit();
  canvas.onpointerdown = (e) => {
    if (e.target !== canvas) return;
    canvas.setPointerCapture(e.pointerId);
    let x = e.clientX,
      y = e.clientY;
    canvas.onpointermove = (p) => {
      view.x += (x - p.clientX) / view.zoom;
      view.y += (y - p.clientY) / view.zoom;
      x = p.clientX;
      y = p.clientY;
      fit();
    };
    canvas.onlostpointercapture = () => (canvas.onpointermove = null);
  };
  function clickable(el, fn, label) {
    el.setAttribute("tabindex", "0");
    el.setAttribute("role", "button");
    el.setAttribute("aria-label", label);
    el.onclick = fn;
    el.onkeydown = (e) => {
      if (["Enter", " "].includes(e.key)) {
        e.preventDefault();
        fn();
      }
    };
  }
  const pairs = new Map();
  for (const e of edges) {
    const [a, b] = [e.fromNoteId, e.toNoteId].sort(),
      key = a + b;
    const count = pairs.get(key) ?? 0;
    pairs.set(key, count + 1);
    const [x, y] = coords.get(a),
      [u, v] = coords.get(b);
    const len = Math.hypot(u - x, v - y),
      dx = (u - x) / len,
      dy = (v - y) / len;
    const offset = Math.ceil(count / 2) * (count % 2 ? 1 : -1) * 58;
    const cx = (x + u) / 2 - dy * offset,
      cy = (y + v) / 2 + dx * offset;
    const pad = Math.min(
      0.39,
      1 / Math.max(Math.abs(cx - x) / 69, Math.abs(cy - y) / 24),
    );
    const end = Math.min(
      0.39,
      1 / Math.max(Math.abs(cx - u) / 69, Math.abs(cy - v) / 24),
    );
    const g = svg("g", canvas, { class: "edge" });
    svg("path", g, {
      d: [
        "M",
        x + (cx - x) * pad,
        y + (cy - y) * pad,
        "Q",
        cx,
        cy,
        u + (cx - u) * end,
        v + (cy - v) * end,
      ].join(" "),
      fill: "none",
      stroke: "#dc9eb5",
      "stroke-width": 1.6,
      "marker-end":
        e.direction === "both" || e.fromNoteId === a ? "url(#k-arrow)" : "none",
      "marker-start":
        e.direction === "both" || e.fromNoteId !== a ? "url(#k-arrow)" : "none",
    });
    svg(
      "text",
      g,
      { x: cx + (dy * offset) / 2, y: cy - (dx * offset) / 2 },
      edgeLabel(e),
    );
    svg("title", g, {}, e.explanation || edgeLabel(e));
    clickable(g, () => inspect(e), edgeLabel(e));
  }
  for (const n of nodes) {
    const [x, y] = coords.get(n.id),
      label = title(n);
    const g = svg("g", canvas, {
      transform: "translate(" + x + " " + y + ")",
      class: n.id === selected ? "chosen" : "node",
    });
    svg("rect", g, { x: -66, y: -21, width: 132, height: 42, rx: 15 });
    svg("text", g, {}, Array.from(label).slice(0, 9).join(""));
    svg("title", g, {}, label);
    clickable(g, () => select(n.id), label);
  }
}
