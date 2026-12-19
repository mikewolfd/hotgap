function formatDollars(amount, signed) {
  const rounded = Math.round(amount);
  const absText = Math.abs(rounded).toLocaleString("en-US");
  if (signed) {
    if (rounded > 0) return "+" + "$" + absText;
    if (rounded < 0) return "-" + "$" + absText;
    return "$0";
  }
  return rounded < 0 ? "-$" + absText : "$" + absText;
}

function formatThousands(amount) {
  return "$" + Math.round(amount / 1000) + "k";
}

function createEl(tag, attrs, ...children) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [key, val] of Object.entries(attrs)) {
      if (val === null || val === undefined || val === false) continue;
      if (key === "class") node.className = val;
      else if (key === "checked") node.checked = Boolean(val);
      else if (key === "style" && typeof val === "object") Object.assign(node.style, val);
      else if (key.startsWith("on") && typeof val === "function") node.addEventListener(key.slice(2), val);
      else node.setAttribute(key, val === true ? "" : String(val));
    }
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(typeof child === "string" || typeof child === "number" ? document.createTextNode(String(child)) : child);
  }
  return node;
}

function createSvg(tag, attrs, ...children) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  if (attrs) {
    for (const [key, val] of Object.entries(attrs)) {
      if (val === null || val === undefined || val === false) continue;
      node.setAttribute(key, String(val));
    }
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(typeof child === "string" || typeof child === "number" ? document.createTextNode(String(child)) : child);
  }
  return node;
}
