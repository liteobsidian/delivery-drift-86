export type Control = {
  label: string;
  action: () => void;
  primary?: boolean;
  back?: boolean;
  disabled?: boolean;
  title?: string;
};

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  return node;
}

/** One return affordance for both DOM and template-based screens. */
export function markBack(node: HTMLButtonElement, label: string) {
  node.classList.add("nav-back");
  node.title = label;
  node.setAttribute("aria-label", label);
  node.innerHTML = '<svg class="instrument-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12H3m8-8-8 8 8 8"/></svg>';
}

export function backMarkup(label: string, action = "back", classes = "btn") {
  const node = element("button", classes);
  node.type = "button";
  node.dataset.a = action;
  markBack(node, label);
  return node.outerHTML;
}

export function button(options: Control): HTMLButtonElement {
  const node = element("button", options.primary ? "shift-button is-primary" : "shift-button", options.label);
  node.type = "button";
  if (options.back) markBack(node, options.label);
  if (options.disabled) node.disabled = true;
  if (options.title) node.title = options.title;
  node.addEventListener("click", options.action);
  return node;
}

export function controls(...options: (Control | false | undefined)[]): HTMLElement {
  const row = element("div", "shift-actions");
  for (const option of options) if (option) row.append(button(option));
  return row;
}

export function panel(root: HTMLElement, heading: string, context: string, className = "") {
  root.style.display = "flex";
  const section = element("section", `shift-panel ${className}`);
  section.setAttribute("aria-label", heading);
  const subtitle = element("p", "shift-context", context);
  const title = element("h1", "shift-title", heading);
  const body = element("div", "shift-body");
  const status = element("p", "shift-status");
  status.setAttribute("role", "status");
  section.append(subtitle, title, body, status);
  root.replaceChildren(section);
  return { section, body, status };
}

export function optionalImage(url: string | undefined, className: string, ...fallbacks: (string | undefined)[]) {
  if (!url) return undefined;
  const image = element("img", className);
  image.alt = "";
  image.decoding = "async";
  image.src = url;
  const sources = [...new Set(fallbacks.filter((entry): entry is string => !!entry && entry !== url))];
  image.onerror = () => {
    const next = sources.shift();
    if (next) image.src = next;
    else image.hidden = true;
  };
  return image;
}
