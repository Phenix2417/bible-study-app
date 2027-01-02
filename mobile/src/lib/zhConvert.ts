// Chinese text between simplified and traditional characters, one character for one (so a note's place, counted in
// characters, is the same in both). The tables (public/zh/convert.json, made from OpenCC's) come from the server when
// first needed: characters, and the phrases in which a character is written otherwise (头发 髮, 发生 發).
export type Script = 'zh-Hans' | 'zh-Hant';
type Table = { from: string; to: string; phrases: string; phrasesTo: string };
export type Converter = (text: string) => string;

const made = new Map<string, Promise<Record<Script, Converter>>>();

function converterOf(t: Table): Converter {
  const chars = new Map<string, string>();
  for (let i = 0; i < t.from.length; i++) chars.set(t.from[i], t.to[i]);
  // (the phrases by their first character, the longest first)
  const phrases = new Map<string, [string, string][]>();
  const to = t.phrasesTo.split(' ');
  t.phrases.split(' ').forEach((p, i) => { const list = phrases.get(p[0]); if (list) list.push([p, to[i]]); else phrases.set(p[0], [[p, to[i]]]); });
  for (const list of phrases.values()) list.sort((a, b) => b[0].length - a[0].length);
  return (s) => {
    let out = '';
    for (let i = 0; i < s.length;) {
      const hit = phrases.get(s[i])?.find(([p]) => s.startsWith(p, i));
      if (hit) { out += hit[1]; i += hit[0].length; } else { out += chars.get(s[i]) ?? s[i]; i++; }
    }
    return out;
  };
}

/** Turns text into this script. Rejects when the tables can't be fetched (no connection, the first time). */
export async function zhConverter(server: string, script: Script): Promise<Converter> {
  let p = made.get(server);
  if (!p) {
    p = fetch(`${server}/zh/convert.json`).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
      .then((d: { toSimplified: Table; toTraditional: Table }) => ({ 'zh-Hans': converterOf(d.toSimplified), 'zh-Hant': converterOf(d.toTraditional) }));
    made.set(server, p);
    p.catch(() => made.delete(server));
  }
  return (await p)[script];
}
