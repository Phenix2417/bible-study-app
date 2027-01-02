// A small document tree for reading ebook pages without a browser (phones have no DOMParser): elements with their
// attributes and children, text nodes, and the few lookups the web app's book code makes (getElementsByTagNameNS,
// textContent, closest…). Built with htmlparser2.
import { decodeHTML } from 'entities';
import { Parser } from 'htmlparser2';

import type { Slices } from '../../lib/slices';

export type DText = { type: 'text'; value: string; parent: DElement | null };
export type DElement = { type: 'el'; name: string; local: string; attrs: Record<string, string>; children: DNode[]; parent: DElement | null };
export type DNode = DText | DElement;

/** Parse a page. xml: an XHTML / XML file (self-closing tags kept, namespaced names as written); else as HTML. */
export function parseDoc(text: string, opts: { xml?: boolean } = {}): DElement {
  const { parser, root } = builder(opts);
  parser.write(text);
  parser.end();
  return root;
}
/** The same, a slice at a time (cut after a tag, never inside one or inside an &entity;). */
export async function parseDocInSlices(text: string, opts: { xml?: boolean }, s: Slices): Promise<DElement> {
  const { parser, root } = builder(opts);
  for (let i = 0; i < text.length; ) {
    let z = Math.min(text.length, i + 12000);
    if (z < text.length) { const cut = text.lastIndexOf('>', z); z = cut >= i ? cut + 1 : text.indexOf('>', z) + 1 || text.length; }
    parser.write(text.slice(i, z));
    i = z;
    if (s.due()) await s.rest();
  }
  parser.end();
  return root;
}
function builder({ xml = true }: { xml?: boolean }) {
  const root: DElement = { type: 'el', name: '#document', local: '#document', attrs: {}, children: [], parent: null };
  let cur = root;
  const decode = (s: string) => (xml && s.includes('&') ? decodeHTML(s) : s);
  const parser = new Parser(
    {
      onopentag(name, attribs) {
        const attrs: Record<string, string> = {};
        for (const k in attribs) attrs[k] = decode(attribs[k]);
        const el: DElement = { type: 'el', name, local: (name.includes(':') ? name.slice(name.indexOf(':') + 1) : name).toLowerCase(), attrs, children: [], parent: cur };
        cur.children.push(el);
        cur = el;
      },
      onclosetag() {
        if (cur.parent) cur = cur.parent;
      },
      ontext(data) {
        const last = cur.children[cur.children.length - 1];
        if (last && last.type === 'text') last.value += decode(data);
        else cur.children.push({ type: 'text', value: decode(data), parent: cur });
      },
    },
    xml ? { xmlMode: true, decodeEntities: false, recognizeSelfClosing: true, recognizeCDATA: true } : { lowerCaseTags: true, lowerCaseAttributeNames: true, recognizeSelfClosing: true },
  );
  return { parser, root };
}

/** Every element with this local name (any namespace), in document order. */
export function byTag(root: DElement, local: string): DElement[] {
  const out: DElement[] = [];
  const walk = (el: DElement) => {
    for (const c of el.children) if (c.type === 'el') { if (c.local === local) out.push(c); walk(c); }
  };
  walk(root);
  return out;
}
/** Every element below root for which test is true, in document order. */
export function findAll(root: DElement, test: (el: DElement) => boolean): DElement[] {
  const out: DElement[] = [];
  const walk = (el: DElement) => {
    for (const c of el.children) if (c.type === 'el') { if (test(c)) out.push(c); walk(c); }
  };
  walk(root);
  return out;
}
export function findFirst(root: DElement, test: (el: DElement) => boolean): DElement | null {
  for (const c of root.children) {
    if (c.type !== 'el') continue;
    if (test(c)) return c;
    const d = findFirst(c, test);
    if (d) return d;
  }
  return null;
}
export const textContent = (n: DNode): string => (n.type === 'text' ? n.value : n.children.map(textContent).join(''));
export const elementChildren = (el: DElement) => el.children.filter((c): c is DElement => c.type === 'el');
export function attr(el: DElement, name: string): string | null {
  if (name in el.attrs) return el.attrs[name];
  // (a namespaced attribute, written with any prefix: xlink:href, epub:type)
  for (const k in el.attrs) if (k.endsWith(`:${name}`)) return el.attrs[k];
  return null;
}
export function closest(n: DNode, test: (el: DElement) => boolean): DElement | null {
  for (let el = n.type === 'el' ? n : n.parent; el; el = el.parent) if (test(el)) return el;
  return null;
}
export const body = (doc: DElement) => byTag(doc, 'body')[0] || doc;
