const SVG = "http://www.w3.org/2000/svg";
const CENTER = 26, HUB = 7, SHORTEST = 10, REACH = 12;

function svg(tag, attrs) {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  return node;
}

/** The fingerprint drawn as a ring: one ray per byte, so different keys look different. */
export function seal(fpr) {
  const bytes = fpr.match(/../g).map(h => parseInt(h, 16));
  const hue = Math.round((bytes[0] * 256 + bytes[1]) / 65536 * 360);
  const rays = bytes.map((byte, i) => {
    const angle = i / bytes.length * 2 * Math.PI, end = SHORTEST + byte / 255 * REACH;
    const x = r => CENTER + r * Math.sin(angle), y = r => CENTER - r * Math.cos(angle);
    return svg("line", { x1: x(HUB), y1: y(HUB), x2: x(end), y2: y(end) });
  });
  const group = svg("g", { stroke: `hsl(${hue} 60% 88%)`, "stroke-width": 2.4, "stroke-linecap": "round" });
  group.append(...rays);
  const root = svg("svg", { viewBox: "0 0 52 52", class: "seal", "aria-hidden": "true" });
  root.append(svg("circle", { cx: CENTER, cy: CENTER, r: CENTER, fill: `hsl(${hue} 42% 32%)` }), group);
  return root;
}
