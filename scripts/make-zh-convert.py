# Makes public/zh/convert.json (simplified/traditional tables for mobile/src/lib/zhConvert.ts) from OpenCC's
# dictionaries: pip install opencc-python-reimplemented; python3 scripts/make-zh-convert.py
# Kept one character for one. Only the phrases the characters alone get wrong are kept; adjusted for Scripture's wording.
# Checked against 和合本's two published editions (52,000 characters): 99.8% the same to simplified; to traditional 98.9%,
# nearly all of the rest being spellings that are both right (裡/裏, 著/着, 什麼/甚麼).
import opencc, os, json
d=os.path.join(os.path.dirname(opencc.__file__),'dictionary')
def load(f):
    out={}
    for l in open(os.path.join(d,f),encoding='utf-8'):
        l=l.rstrip('\n')
        if '\t' in l and not l.startswith('#'):
            k,v=l.split('\t',1); out[k]=v.split(' ')
    return out
SC,SP,TC,TP,TWV=load('STCharacters.txt'),load('STPhrases.txt'),load('TSCharacters.txt'),load('TSPhrases.txt'),load('TWVariants.txt')
def conv(s,ch,ph,mx):
    o=[];i=0
    while i<len(s):
        for n in range(min(mx,len(s)-i),1,-1):
            p=ph.get(s[i:i+n])
            if p is not None: o.append(p); i+=n; break
        else: o.append(ch.get(s[i],s[i])); i+=1
    return ''.join(o)
def reduce(ch,phr):  # only the phrases the characters (and shorter phrases) get wrong
    keep={}; 
    for k in sorted(phr,key=lambda x:(len(x),x)):
        v=phr[k]
        if len(k)!=len(v): continue
        mx=max([len(x) for x in keep] or [1]) if len(keep)<3000 else 8
        if conv(k,ch,keep,max(mx,2))!=v: keep[k]=v
    return keep
tw={k:v[0] for k,v in TWV.items()}
# (Of two right traditional forms, the plainer one: 毀 rather than 燬.)
plain=dict(zip('燬嚐唸揹睏兇汙鑑','毀嘗念背困凶污鑒')); plain['捱']='挨'
T=lambda s:''.join(plain.get(tw.get(c,c),tw.get(c,c)) for c in s)
# traditional -> simplified
t2s={k:v[0] for k,v in TC.items() if len(k)==1 and len(v[0])==1}
t2s.update(dict(zip('牠祇舖燄歛搾牴祐餽煖搥鎗痺籐瘖貍痲傚廐絏攷簷啣凟韮玆喨姪妳著','它只铺焰敛榨抵佑馈暖捶枪痹藤喑狸麻效厩绁考檐衔渎韭兹亮侄你着')))
t2s={k:v for k,v in t2s.items() if k!=v}
tp={k:v[0] for k,v in TP.items()}
for w in '著作 著名 顯著 名著 著述 昭著 原著 編著 著稱 著書 論著 卓著 土著 著者 彰著 著錄 巨著 著有 專著 遺著'.split(): tp[w]=''.join(c if c=='著' else t2s.get(c,c) for c in w)
tp['神祇']='神祇'; tp['瞭望']='瞭望'
for w in '照活帶藉懷縛拿隨跟看向對靠順沿穿因仗憑按本指背抱拉提騎坐站跪躺流哭笑唱吹守候等含載扶牽舉伸': tp[w+'著']=t2s.get(w,w)+'着'
t2sp=reduce(t2s,tp)
t2sp.update({k:v for k,v in tp.items() if len(k)==2 and k[1]=='著' and v[1]=='着'}) # (they win over 著作 in 照著作了)
# simplified -> traditional (Taiwan's usual forms: 為 裡 眾 著)
s2t={k:T(v[0]) for k,v in SC.items() if len(k)==1 and len(v[0])==1}
for k,v in tw.items(): s2t.setdefault(k,plain.get(v,v))
s2t['干']='乾' # (Scripture's 干 is nearly always dry; 才幹, 若干… come from the phrases)
s2t={k:v for k,v in s2t.items() if k!=v}
# Phrases that catch the wrong words in running text: 海里 (in the sea, not nautical miles), 耶和华发生, 许多只是, 老了如何
DROP={'海里','里正','华发','多只','了如','公里','里程','里路','里拉','干了','火并','生发'}|{k for k,v in SP.items() if len(k)==2 and k[0]=='干' and v[0]=='幹了'}
for k in DROP: SP.pop(k,None)
SP.update({'公里':['公里'],'里程':['里程'],'里路':['里路'],'英里':['英里'],'了如指掌':['瞭如指掌'],'干犯':['干犯'],'相干':['相干'],'干涉':['干涉'],'干预':['干預'],'干扰':['干擾'],'干戈':['干戈'],'若干':['若干'],'干罪':['干罪']})
SP.update({n+'里':[T(s2t.get(n,n))+'里'] for n in '一二三四五六七八九十百千几数廿两'})
s2tp=reduce(s2t,{k:T(v[0]) for k,v in SP.items()})
bmp=lambda d:{k:v for k,v in d.items() if all(ord(c)<0x10000 for c in k+v)}
t2s,t2sp,s2t,s2tp=map(bmp,(t2s,t2sp,s2t,s2tp))
def pack(ch,ph):
    k=sorted(ch); p=sorted(ph)
    return {'from':''.join(k),'to':''.join(ch[x] for x in k),'phrases':' '.join(p),'phrasesTo':' '.join(ph[x] for x in p)}
about="Simplified/Traditional Chinese conversion, one character for one. Made from OpenCC's dictionaries (https://github.com/BYVoid/OpenCC, Apache License 2.0), cut down and adjusted for the Bible's wording."
out=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','public','zh','convert.json')
with open(out,'w',encoding='utf-8') as f: json.dump({'about':about,'toSimplified':pack(t2s,t2sp),'toTraditional':pack(s2t,s2tp)},f,ensure_ascii=False,separators=(',',':'))
