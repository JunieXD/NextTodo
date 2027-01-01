// A style sheet many shadow roots have, its rules there once: adopted by each. Safari before 16.4 can't make one to share (docs/web.md#浏览器):
// there each root has them in an element of its own, put back as the root is filled anew.

const shares = () => "adoptedStyleSheets" in document;

export class Sheet {
  /** What roots adopt, where they can. */
  readonly shared = shares() ? new CSSStyleSheet() : null;
  /** Where they can't, the elements with its rules. */
  readonly #elements = new Set<WeakRef<HTMLStyleElement>>();
  #css = "";

  constructor(css: string) {
    this.set(css);
  }

  /** Has it be of the rules `css` from now on, wherever it is. */
  set(css: string) {
    if (this.shared) return this.shared.replaceSync(css);
    this.#css = css;
    for (const ref of this.#elements) {
      const element = ref.deref();
      if (element) element.textContent = css;
      else this.#elements.delete(ref);
    }
  }

  element(): HTMLStyleElement {
    const element = Object.assign(document.createElement("style"), { textContent: this.#css });
    this.#elements.add(new WeakRef(element));
    return element;
  }
}

/** Has `root` styled by `sheet`, over the style elements it is filled with, now and later. */
export function adopt(root: ShadowRoot, sheet: Sheet) {
  if (sheet.shared) {
    root.adoptedStyleSheets = [sheet.shared];
    return;
  }
  const element = sheet.element();
  const put = () => element.parentNode !== root && root.append(element);
  put();
  new MutationObserver(put).observe(root, { childList: true });
}

/** Fills `root` with `content`, a plugin's, styled by `sheets`. */
export function fill(root: ShadowRoot, sheets: Sheet[], content: DocumentFragment) {
  if (shares()) {
    root.adoptedStyleSheets = sheets.map((s) => s.shared!);
    root.replaceChildren(content);
    return;
  }
  // By itself, for `:last-child` and the like to go by it alone; nor is text in it smaller once more by a rule for all there is.
  const apart = document.createElement("nt-content");
  Object.assign(apart.style, { display: "contents", fontSize: "inherit" });
  apart.append(content);
  root.replaceChildren(apart, ...sheets.map((s) => s.element()));
}
