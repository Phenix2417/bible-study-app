// Grammar of a passage (the web app's analyzeGrammar, public/app.js), with compromise 14.19.0 (MIT) running on the
// device. Every word gets its part of speech in Chinese; the sentence's subject, verb, rest, verbs (tense and voice),
// prepositional and noun phrases are listed. Each word and each part has an explanation of what it does there.

export type GrammarWord = { text: string; zh: string; en: string; kind: 'verb' | 'noun' | 'adj' | 'prep' | 'other'; explain: string };
export type GrammarRow = { key: string; value: string; count: number; explain: string };
export type GrammarSentence = { words: GrammarWord[]; rows: GrammarRow[] };

let nlpReady: Promise<any> | null = null;
function loadNlp() {
  nlpReady ??= import('compromise').then((m: any) => m.default || m).catch((e) => {
    nlpReady = null;
    throw e;
  });
  return nlpReady;
}

// Part of speech in Chinese (and English), most specific tag first.
const POS: [string, string, string][] = [
  ['Copula', '系动词', 'linking verb'], ['Modal', '情态动词', 'modal verb'], ['Auxiliary', '助动词', 'auxiliary'],
  ['Verb', '动词', 'verb'], ['Possessive', '物主代词', 'possessive'], ['Pronoun', '代词', 'pronoun'],
  ['ProperNoun', '专有名词', 'proper noun'], ['Noun', '名词', 'noun'], ['Adjective', '形容词', 'adjective'],
  ['Adverb', '副词', 'adverb'], ['Preposition', '介词', 'preposition'], ['Conjunction', '连词', 'conjunction'],
  ['QuestionWord', '关系词', 'relative/question word'], ['Value', '数词', 'number'], ['Negative', '否定词', 'negative'],
];
const ARTICLES = new Set(['the', 'a', 'an']);
function posOf(term: any): [string, string] {
  const tags = new Set<string>(term.tags || []);
  if (tags.has('Determiner')) return ARTICLES.has(term.normal) ? ['冠词', 'article'] : ['限定词', 'determiner'];
  const hit = POS.find(([t]) => tags.has(t));
  return hit ? [hit[1], hit[2]] : ['其他', 'other'];
}
const KIND: Record<string, GrammarWord['kind']> = {
  verb: 'verb', linking: 'verb', auxiliary: 'verb', modal: 'verb', noun: 'noun', proper: 'noun', pronoun: 'noun', possessive: 'noun',
  adjective: 'adj', adverb: 'adj', preposition: 'prep', conjunction: 'prep',
};
const TENSE: Record<string, string> = { PastTense: '过去时', PresentTense: '现在时', FutureTense: '将来时' };
function describeVerb(v: any) {
  const g = v.verb?.grammar || {};
  const form = g.form || '';
  const parts: string[] = [];
  // has/have/had + past participle is a perfect tense (the library reports "has been made" as plain present).
  const perfect = /\b(has|have|had)(n[’']t)?\s+\S/i.test(v.text) ? (/\bhad/i.test(v.text) ? '过去完成时' : '现在完成时') : '';
  if (perfect) parts.push(perfect);
  else if (/perfect/.test(form)) parts.push(g.tense === 'PastTense' ? '过去完成时' : g.tense === 'FutureTense' ? '将来完成时' : '现在完成时');
  else if (/progressive|continuous/.test(form)) parts.push(`${TENSE[g.tense] ? TENSE[g.tense].replace('时', '') : ''}进行时`);
  else if (g.tense && TENSE[g.tense]) parts.push(`一般${TENSE[g.tense]}`);
  if (g.passive || /passive/.test(form)) parts.push('被动语态');
  if (v.verb?.negative || /n[’']t\b|\bnot\b/i.test(v.text)) parts.push('否定');
  if (/infinitive/.test(form)) parts.push('不定式');
  return parts.join(' · ') || '动词';
}

// What each preposition usually tells you.
const PREP_ROLE: Record<string, string> = {
  in: '时间或地点（在…里/在…时候）', at: '时间或地点（在…）', on: '时间或地点（在…上）', into: '方向（进入…）',
  to: '方向或对象（到…/向…）', unto: '方向或对象（到…/向…）', toward: '方向（朝着…）', towards: '方向（朝着…）',
  from: '来源或起点（从…）', through: '途径或手段（借着/通过…）', by: '方式或动作的执行者（靠…/被…）',
  with: '伴随或方式（与…一起/用…）', without: '条件或方式（没有…）', for: '目的或对象（为了…/给…）',
  about: '涉及的内容（关于…）', after: '时间（在…之后）', before: '时间或位置（在…之前）', among: '范围（在…中间）',
  upon: '位置或对象（在…上/临到…）', under: '位置（在…下面）', over: '位置或范围（在…之上/遍及…）', of: '所属或性质（…的）',
  as: '身份或方式（作为…/像…）', like: '比较（像…）', against: '对立（反对…/对着…）', within: '范围（在…之内）', out: '方向（向外）',
};
const VERB_MEANING: Record<string, string> = {
  一般过去时: '一般过去时表示过去发生的动作或过去存在的状态。',
  一般现在时: '一般现在时表示现在的状态、经常发生的动作或普遍的真理。',
  一般将来时: '一般将来时（will/shall + 动词原形）表示将来要发生的动作。',
  现在完成时: '现在完成时（have/has + 过去分词）表示过去发生的动作对现在仍有影响，或一直持续到现在。',
  过去完成时: '过去完成时（had + 过去分词）表示在过去某个时间之前已经完成的动作。',
  将来完成时: '将来完成时（will have + 过去分词）表示到将来某时会已经完成的动作。',
  被动语态: '被动语态（be + 过去分词）：主语是动作的承受者，强调“被怎样”，不强调是谁做的。',
  否定: '句中有 not（或 n’t），表示否定。',
  不定式: '不定式（to + 动词原形）常表示目的或将要做的事。',
};
const q = (x: string) => `“${x}”`;

/** The grammar of a passage, sentence by sentence. Throws if the grammar tool can't be loaded. */
export async function analyzeGrammar(text: string): Promise<GrammarSentence[]> {
  const nlp = await loadNlp();
  return nlp(text)
    .sentences()
    .json()
    .map((sj: any) => analyzeSentence(nlp, sj));
}

function analyzeSentence(nlp: any, sj: any): GrammarSentence {
  const doc = nlp(sj.text);
  const terms: any[] = (doc.json()[0]?.terms || []).filter((t: any) => t.text.trim()); // drop the hidden "not" of contractions
  const tagsOf = (t: any) => new Set<string>(t?.tags || []);
  const strip = (x: any) => String(x || '').split(/[,.;:!?]/)[0].trim();
  const verbs: any[] = doc.verbs().json();
  const mainVerb = verbs[0];
  const isPassive = !!(mainVerb && (mainVerb.verb?.grammar?.passive || /passive/.test(mainVerb.verb?.grammar?.form || '')));
  const isCopula = !!(mainVerb && mainVerb.terms?.some((t: any) => (t.tags || []).includes('Copula')) && !isPassive);
  const isThere = terms[0]?.normal === 'there' && tagsOf(terms[1]).has('Verb');

  const labels = terms.map((t, i): [string, string] => {
    let [zh, en] = posOf(t);
    const next = terms[i + 1];
    if (i > 0 && ['that', 'which', 'who', 'whom', 'whose'].includes(t.normal) && next && ['Verb', 'Auxiliary', 'Copula', 'Modal'].some((g) => tagsOf(next).has(g))) [zh, en] = ['关系代词', 'relative pronoun'];
    if (i === 0 && isThere) [zh, en] = ['引导词', 'introductory there'];
    return [zh, en];
  });

  const rows: Omit<GrammarRow, 'count'>[] = [];
  const row = (key: string, value: string, explain: string) => rows.push({ key, value, explain });
  const s = sj.sentence || {};
  const firstSubj = terms.find((t) => t.normal === String(s.subject || '').split(' ')[0]);
  const verbText = strip(s.verb);
  const verbDesc = mainVerb ? describeVerb(mainVerb) : '';
  if (isThere && s.verb) {
    const subj = strip(s.predicate);
    row('主语 Subject', subj, `${q(subj)}是真正的主语。句子以 There 开头，There 只是引导词，本身没有意思；它让主语放到动词${q(verbText)}后面，用来引出一个新出现的人或事物（“有…来了/有…”）。`);
    row('谓语 Verb', verbText, `${q(verbText)}是谓语，说明主语${q(subj)}做了什么或怎样存在。这里是${verbDesc}。`);
  } else if (s.subject && s.verb && firstSubj && !tagsOf(firstSubj).has('Preposition')) {
    const subj = strip(s.subject);
    row('主语 Subject', subj, `${q(subj)}是主语，这句话讲的就是它。` + (isPassive
      ? `本句是被动语态，${q(subj)}是动作${q(verbText)}的承受者（“被…”），而不是发出者。`
      : isCopula ? `谓语是系动词${q(verbText)}，后面的部分用来说明${q(subj)}是什么或怎么样。` : `它是动作${q(verbText)}的发出者。`));
    row('谓语 Verb', verbText, `${q(verbText)}是谓语，说明主语${q(subj)}` + (isPassive ? '遭受了什么动作' : isCopula ? '是什么、在哪里或处于什么状态' : '做了什么') + `。这里是${verbDesc}。`);
    const rest = strip(s.predicate);
    if (rest) {
      const restFirst = terms.find((t) => t.normal === rest.split(' ')[0].toLowerCase());
      const prep = restFirst && tagsOf(restFirst).has('Preposition') ? restFirst.normal : null;
      row('其余 Rest', rest, prep
        ? `${q(rest)}以介词${q(prep)}开头，是介词短语作状语，表示${PREP_ROLE[prep] || '动作的相关情况'}，补充说明谓语${q(verbText)}。`
        : ['that', 'which', 'who', 'whom'].includes(rest.split(' ')[0].toLowerCase())
          ? `${q(rest)}是一个从句，修饰前面的名词，说明它是怎样的。`
          : isCopula ? `${q(rest)}是表语，跟在系动词${q(verbText)}后面，说明主语${q(subj)}是什么或怎么样。`
            : `${q(rest)}是宾语，是动作${q(verbText)}的对象（承受这个动作的人或事物）。`);
    }
  }
  for (const v of verbs) {
    const desc = describeVerb(v);
    const copula = v.terms?.some((t: any) => (t.tags || []).includes('Copula')) && !/被动语态/.test(desc);
    const meaning = desc.split(' · ').map((p) => VERB_MEANING[p] || '').join('');
    row('动词 Verb', `${strip(v.text)} — ${desc}`, `${q(strip(v.text))}：${meaning}` + (copula ? '它是系动词（be 的一种形式），本身意思很弱，作用是把主语和后面的说明部分连接起来。' : ''));
  }
  const prepPhrases: string[] = doc.match('#Preposition (#Determiner|#Possessive)? #Adjective? #Noun+').out('array').map(strip).filter(Boolean);
  const seen = new Set<string>();
  for (const p of prepPhrases) {
    if (seen.has('p' + p)) continue;
    seen.add('p' + p);
    const [prep, ...objWords] = p.split(/\s+/);
    const at = terms.findIndex((t) => t.text.replace(/[,.;:!?]+$/, '') === prep);
    const before = at > 0 ? terms[at - 1] : null;
    const modifiesNoun = prep.toLowerCase() === 'of' && before && tagsOf(before).has('Noun');
    row('介词短语', p, `${q(p)}是介词短语：介词${q(prep)} + ${q(objWords.join(' '))}。它表示${PREP_ROLE[prep.toLowerCase()] || '相关的情况'}，` +
      (modifiesNoun ? '用来修饰前面的名词（作定语）。' : '用来说明动作或状态发生的情况（作状语）。'));
  }
  const subjText = isThere ? strip(s.predicate) : strip(s.subject);
  for (const raw of doc.nouns().out('array') as string[]) {
    const np = strip(raw.replace(/^(and|or|but)\s+/i, ''));
    if (np.split(/\s+/).length < 2 || seen.has('n' + np)) continue;
    seen.add('n' + np);
    const head = np.split(/\s+/).pop()!;
    const inPrep = prepPhrases.find((p) => p.toLowerCase().endsWith(np.toLowerCase()));
    const role = np.toLowerCase() === subjText.toLowerCase() ? '作主语'
      : inPrep ? `作介词${q(inPrep.split(' ')[0])}的宾语，和介词一起组成介词短语${q(inPrep)}`
        : isCopula ? '作表语，说明主语是什么' : '作宾语，是动作的对象';
    row('名词短语', np, `${q(np)}是名词短语，中心词是${q(head)}，前面的词（冠词、形容词或物主代词）修饰它。在这句话里它${role}。`);
  }

  const clean = (t: any) => t.text.replace(/[,.;:!?]+$/, '');
  const nextContent = (i: number) => terms.slice(i + 1).find((x) => !tagsOf(x).has('Determiner') && !tagsOf(x).has('Adjective') && !tagsOf(x).has('Possessive')) || terms[i + 1];
  const subjWords = new Set(subjText.toLowerCase().split(/\s+/));
  const explainWord = (t: any, i: number) => {
    const [zh] = labels[i];
    const w = clean(t), lw = w.toLowerCase(), nx = nextContent(i), next = nx ? clean(nx) : '';
    const prev = terms.slice(0, i).reverse().find((x) => !tagsOf(x).has('Determiner') && !tagsOf(x).has('Adjective'));
    const phrase = prepPhrases.find((p) => p.split(/\s+/).map((x) => x.toLowerCase()).includes(lw));
    const verbOf = verbs.find((v) => v.terms?.some((x: any) => x.text.replace(/[,.;:!?]+$/, '').toLowerCase() === lw));
    const nounRole = () => {
      if (prev && tagsOf(prev).has('Preposition') && phrase) return `是介词${q(clean(prev))}的宾语，和它组成介词短语${q(phrase)}。`;
      if (subjWords.has(lw)) return isPassive ? '在这句话里属于主语部分，是动作的承受者。' : '在这句话里属于主语部分，是句子讲述的对象。';
      if (prev && tagsOf(prev).has('Copula')) return `跟在系动词${q(clean(prev))}后面作表语，说明主语是什么。`;
      if (prev && tagsOf(prev).has('Verb')) return `跟在动词${q(clean(prev))}后面作宾语，是这个动作的对象。`;
      return '';
    };
    switch (zh) {
      case '冠词': return lw === 'the'
        ? `${q(w)}是定冠词，表示特指——说的是特定的、双方都知道的那个${next ? q(next) : ''}。`
        : `${q(w)}是不定冠词，表示“一个”，泛指，常用来引出第一次提到的${next ? q(next) : ''}。`;
      case '限定词': return `${q(w)}是限定词，放在名词前面，限定${next ? q(next) : '后面名词'}的范围或数量。`;
      case '引导词': return `${q(w)}在这里是引导词，本身没有“那里”的意思，只是把真正的主语放到动词后面，引出新出现的人或事物。`;
      case '专有名词': return `${q(w)}是专有名词（首字母大写），表示特定的人、事物或称呼。` + nounRole();
      case '名词': return `${q(w)}是名词，表示人、事物或概念。` + nounRole();
      case '代词': return `${q(w)}是代词，代替前面提到过或彼此知道的人或事物，避免重复。` + nounRole();
      case '物主代词': return `${q(w)}是物主代词，表示“…的”，说明后面的${next ? q(next) : '事物'}属于谁。`;
      case '系动词': return `${q(w)}是系动词（be 的${t.tags?.includes('PastTense') ? '过去式' : '一种形式'}），意思是“是/在/存在”，作用是把主语和后面说明主语的部分连接起来。`;
      case '助动词': return `${q(w)}是助动词，本身没有完整意思，帮助${verbOf ? q(strip(verbOf.text)) : '主要动词'}构成时态、语态或否定（${verbOf ? describeVerb(verbOf) : ''}）。`;
      case '情态动词': return `${q(w)}是情态动词，表示能力、可能、允许或必须等语气，后面跟动词原形。`;
      case '动词': {
        const desc = verbOf ? describeVerb(verbOf) : '';
        if (/被动语态/.test(desc) && t.tags?.includes('PastTense')) return `${q(w)}是过去分词，和前面的 be 动词一起构成被动语态${q(strip(verbOf.text))}，表示主语“被${w}”。`;
        return `${q(w)}是动词，表示动作或状态。` + (desc ? `这里是${desc}。` : '');
      }
      case '介词': return `${q(w)}是介词，` + (phrase ? `引出介词短语${q(phrase)}，` : '') + `表示${PREP_ROLE[lw] || '相关的关系'}。`;
      case '连词': {
        const left = terms.slice(0, i).map(clean).join(' ').split(/\band\b|\bbut\b|\bor\b/i).pop()!.trim();
        const right = terms.slice(i + 1).map(clean).join(' ').split(/\band\b|\bbut\b|\bor\b/i)[0].trim();
        const kind = ({ and: '并列连词，表示“和/并且”，前后两部分地位相同', but: '转折连词，表示“但是”，后面的意思与前面相对', or: '选择连词，表示“或者”', for: '连词，表示原因“因为”', so: '连词，表示结果“所以”', nor: '连词，表示“也不”' } as Record<string, string>)[lw] || '连词，连接前后两部分';
        return `${q(w)}是${kind}。它连接${left ? q(left) : '前面的部分'}和${right ? q(right) : '后面的部分'}。`;
      }
      case '形容词': return prev && tagsOf(prev).has('Copula')
        ? `${q(w)}是形容词，跟在系动词后面作表语，描述主语的性质或状态。`
        : `${q(w)}是形容词，修饰后面的${next ? q(next) : '名词'}，说明它是什么样的。`;
      case '副词': return `${q(w)}是副词，修饰动词、形容词或整个句子，说明方式、程度、时间或地点。`;
      case '关系代词': return `${q(w)}是关系代词，引导一个从句来修饰前面的${prev ? q(clean(prev)) : '名词'}，说明它是怎样的。`;
      case '关系词': return `${q(w)}是关系词，引导从句，修饰或说明前面的${prev ? q(clean(prev)) : '名词'}。`;
      case '否定词': return `${q(w)}表示否定。`;
      case '数词': return `${q(w)}是数词，表示数量或顺序。`;
      default: return `${q(w)}：${zh}。`;
    }
  };

  const words = terms.map((t, i): GrammarWord => {
    const [zh, en] = labels[i];
    return { text: clean(t), zh, en, kind: KIND[en.split(/[ /]/)[0]] || 'other', explain: explainWord(t, i) };
  });
  // Identical parts (e.g. "was — 一般过去时" three times) are listed once, with a count.
  const merged: GrammarRow[] = [];
  for (const r of rows) {
    const same = merged.find((m) => m.key === r.key && m.value === r.value);
    if (same) same.count++;
    else merged.push({ ...r, count: 1 });
  }
  for (const m of merged) if (m.count > 1) m.explain += `（这句话里出现了 ${m.count} 次。）`;
  return { words, rows: merged };
}
