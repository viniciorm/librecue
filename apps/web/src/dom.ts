export interface ElementProps {
  className?: string;
  id?: string;
  text?: string;
  title?: string;
  attrs?: Record<string, string | number | boolean | undefined>;
  dataset?: Record<string, string | undefined>;
  on?: Partial<{
    [K in keyof HTMLElementEventMap]: (ev: HTMLElementEventMap[K]) => void;
  }>;
}

/**
 * Constructor DOM seguro contra XSS sobre cualquier `Document` (ventana principal,
 * Document Picture-in-Picture o ventana compacta): utiliza exclusivamente `textContent`,
 * `setAttribute` y `append` sobre nodos reales (jamás `innerHTML`).
 */
export function hDoc<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  props?: ElementProps | null,
  ...children: Array<Node | string | null | undefined | false>
): HTMLElementTagNameMap[K] {
  const el = doc.createElement(tag);

  if (props) {
    if (props.className) el.className = props.className;
    if (props.id) el.id = props.id;
    if (props.text !== undefined) el.textContent = props.text;
    if (props.title) el.title = props.title;

    if (props.attrs) {
      for (const [key, val] of Object.entries(props.attrs)) {
        if (val === undefined || val === false) continue;
        if (val === true) {
          el.setAttribute(key, "");
          if (key === "muted" && "defaultMuted" in el) {
            (el as HTMLMediaElement).defaultMuted = true;
            (el as HTMLMediaElement).muted = true;
          }
        } else {
          el.setAttribute(key, String(val));
        }
      }
      if (tag === "input") {
        const inp = el as HTMLInputElement;
        if (props.attrs.value !== undefined && typeof props.attrs.value !== "boolean") {
          inp.value = String(props.attrs.value);
        }
        if (typeof props.attrs.checked === "boolean") {
          inp.checked = props.attrs.checked;
        }
      }
    }

    if (props.dataset) {
      for (const [k, v] of Object.entries(props.dataset)) {
        if (v !== undefined) {
          el.dataset[k] = v;
        }
      }
    }

    if (props.on) {
      for (const [eventName, handler] of Object.entries(props.on)) {
        if (typeof handler === "function") {
          el.addEventListener(eventName, handler as EventListener);
        }
      }
    }
  }

  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (typeof child === "string") {
      el.append(doc.createTextNode(child));
    } else {
      el.append(child);
    }
  }

  return el;
}

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props?: ElementProps | null,
  ...children: Array<Node | string | null | undefined | false>
): HTMLElementTagNameMap[K] {
  return hDoc(document, tag, props, ...children);
}
