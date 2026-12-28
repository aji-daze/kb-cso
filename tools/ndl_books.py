"""NDL の OCR（次世代デジタルライブラリーの行の位置つきデータ）を、ぽちゃ文庫で読める本に組み直す。

先に https://lab.ndl.go.jp/dl/api/book/fulltext-json/{ID} を {ID}.json に落としてから、同じ場所で動かす。
入れてよいのは dl.ndl.go.jp の rights が pdm（保護期間満了）のものだけ。出来た zip は docs/read/books/ に置き、
index.json に ndl（ID）つきで足す。
"""
import difflib as D,json,re,sys,urllib.request,statistics as S
OLD='亞惡壓圍醫爲壹逸隱榮營衞驛謁圓鹽緣艷應歐毆櫻奧橫溫穩假價禍畫會壞悔懷海繪慨槪擴殼覺學嶽樂喝渴褐勸卷寬歡漢罐觀關陷顏器既歸氣祈龜僞戲犧舊據擧虛峽挾狹鄕響曉勤謹區驅勳薰徑惠揭溪經繼莖螢輕鷄藝擊縣儉劍圈檢權獻硏險顯驗嚴效廣恆鑛號國黑穀碎濟齋劑櫻雜參慘棧蠶贊殘祉絲視齒兒辭濕實舍寫煮社者釋壽收臭從澁獸縱祝肅處暑緖署諸敍尙奬將燒祥稱證乘剩壤孃條淨狀疊讓釀囑觸寢愼晉眞神盡圖粹醉隨髓數樞瀨聲靜齊攝竊節專戰淺潛纖踐錢禪祖僧雙壯層搜插巢爭瘦總莊裝騷增憎藏贈臟卽屬續墮體對帶滯臺瀧擇澤單嘆擔膽團彈斷癡遲晝蟲鑄著廳徵懲聽鎭塚遞鐵轉點傳都黨盜燈當鬭德獨讀突屆難貳惱腦霸廢拜梅賣麥發髮拔繁晚蠻卑碑祕濱賓頻敏甁侮福拂佛倂塀竝變邊勉辨瓣辯步穗寶萠褒豐墨沒飜每萬滿免麵默彌戾譯藥與豫餘譽搖樣謠來賴亂欄覽隆龍虜兩獵綠壘淚類勵禮隸靈齡曆歷戀練鍊爐勞廊朗樓郞祿錄灣敎靑淸內產說銳悅閱絕强旣黃增卷敕爲冰賤姬飮攜屛稻荊閒兔柳凉囘逹迴劒舖豬者着'
NEW='亜悪圧囲医為壱逸隠栄営衛駅謁円塩縁艶応欧殴桜奥横温穏仮価禍画会壊悔懐海絵慨概拡殻覚学岳楽喝渇褐勧巻寛歓漢缶観関陥顔器既帰気祈亀偽戯犠旧拠挙虚峡挟狭郷響暁勤謹区駆勲薫径恵掲渓経継茎蛍軽鶏芸撃県倹剣圏検権献研険顕験厳効広恒鉱号国黒穀砕済斎剤桜雑参惨桟蚕賛残祉糸視歯児辞湿実舎写煮社者釈寿収臭従渋獣縦祝粛処暑緒署諸叙尚奨将焼祥称証乗剰壌嬢条浄状畳譲醸嘱触寝慎晋真神尽図粋酔随髄数枢瀬声静斉摂窃節専戦浅潜繊践銭禅祖僧双壮層捜挿巣争痩総荘装騒増憎蔵贈臓即属続堕体対帯滞台滝択沢単嘆担胆団弾断痴遅昼虫鋳著庁徴懲聴鎮塚逓鉄転点伝都党盗灯当闘徳独読突届難弐悩脳覇廃拝梅売麦発髪抜繁晩蛮卑碑秘浜賓頻敏瓶侮福払仏併塀並変辺勉弁弁弁歩穂宝萌褒豊墨没翻毎万満免麺黙弥戻訳薬与予余誉揺様謡来頼乱欄覧隆竜虜両猟緑塁涙類励礼隷霊齢暦歴恋練錬炉労廊朗楼郎禄録湾教青清内産説鋭悦閲絶強既黄増巻勅為氷賎姫飲携屏稲荊間兎柳涼回達回剣舗猪者着'
assert len(OLD)==len(NEW),(len(OLD),len(NEW))
T=str.maketrans(OLD,NEW); T.update(str.maketrans('﨑髙飢晢硏祕兪狀靈狹甞爾續舉攷儘彈疎豐凾蓋辨顚僭屬摸屢鬱姸懼聯繫','崎高飢晢研秘兪状霊狭嘗爾続挙考儘弾疎豊函蓋弁顛僭属摸屡鬱妍懼聯繋'))
def fix(t):
    t=re.sub(r'宗〓|宗敎','宗教',t); t=re.sub(r'〓(?=[育会會授師義徒訓養壇理皇派科化員官])','教',t); t=re.sub(r'(?<=[文政国國調仏佛儒説異回新旧])〓(?=[のをはがにと、。])','教',t)
    t=re.sub(r'([ぁ-んァ-ヶ]{2})〓〓',lambda m:m[1]*2,t); t=re.sub(r'([一-龠]々?[ぁ-ん])〓〓',lambda m:m[1]*2,t)
    t=re.sub(r'ヽ{2,}|·{2,}|・{4,}|-{3,}','……',t).replace('·','・')
    return t.translate(T)
def load(i):
    b=json.load(urllib.request.urlopen(f'https://lab.ndl.go.jp/dl/api/book/{i}',timeout=40))
    d=json.load(open(f'{i}.json')); L=d['list'] if isinstance(d,dict) else d
    return b,{int(x['page']):x for x in L}
def cols(x,small=.6):
    """1コマを、位置だけから読む順の行(列)に組み直す。左右のページごとの行の並びを返す"""
    j=json.loads(x.get('coordjson') or '[]'); seen=[]; J=[]
    for q in j:
        q=dict(q,c=(q['xmin']+q['xmax'])/2,m=(q['ymin']+q['ymax'])/2,w=q['xmax']-q['xmin'],h=q['ymax']-q['ymin'])
        if q['h']<q['w']*.6 and len(q['contenttext'])>1: continue
        if any(abs(q['c']-r['c'])<q['w']*.5 and min(q['ymax'],r['ymax'])-max(q['ymin'],r['ymin'])>.6*min(q['h'],r['h']) for r in J): continue
        J.append(q)
    if not J: return []
    n=S.median([q['w'] for q in J if len(q['contenttext'])>4] or [60])
    X=sorted(q['c'] for q in J); lo,hi=X[0],X[-1]; g=[(b-a,(a+b)/2) for a,b in zip(X,X[1:]) if lo+(hi-lo)*.36<(a+b)/2<lo+(hi-lo)*.64]
    cut=max(g)[1] if g and max(g)[0]>n*1.9 else (lo+hi)/2 if hi-lo>n*26 else lo-1
    res=[]
    for half in ([q for q in J if q['c']>cut],[q for q in J if q['c']<=cut]):
        if not half: continue
        body=[q for q in half if q['w']>n*(small if len(q['contenttext'])>2 else .6)]
        if not body: continue
        best=min((len({round((q['c']-k*q['m'])/(n*.16)) for q in body})+abs(k)*5,k) for k in [i/400 for i in range(-26,27)])[1]
        body.sort(key=lambda q:-(q['c']-best*q['m'])); L=[]
        for q in body:
            z=q['c']-best*q['m']
            if L and abs(L[-1][0]-z)<n*.55: L[-1][1].append(q)
            else: L.append([z,[q]])
        P=[]
        for z,Q in L:
            Q.sort(key=lambda q:q['ymin']); t='';y=None
            for q in Q:
                if y is not None and q['ymin']-y>n*2.2: t+='　'
                t+=q['contenttext']; y=q['ymax']
            P.append({'c':z,'y1':Q[0]['ymin'],'y2':y,'t':t,'w':S.median(q['w'] for q in Q),'n':n})
        res.append(P)
    return res
NUM=re.compile(r'^[〇一二三四五六七八九十百0-9０-９OolI\s\-—・.]+$')
def body(i,title,start=None,end=None,small=.6):
    b,P=load(i); idx=[]
    for s in b.get('index',[]):
        m=re.match(r'(.*?)\s*\((\d+)\.jp2\)',s)
        if m:
            t=re.sub(r'\s*/\s*[\d～〜~-]*$','',m[1].strip()).replace('　',' ').strip()
            if re.match('標題|目次|奥付|表紙',t): continue
            idx.append((int(m[2]),fix(t)))
    s0=start or (idx[0][0] if idx else 1); e0=end or max(P)
    out=[]; ch={}
    k=lambda t:re.sub(r'[\s　、。・「」『』()（）―-]','',fix(t))
    for p,t in idx: ch.setdefault(p,[]).append(t)
    done=0; prev_open=False
    heads=[k(h) for _,h in idx]+[k(title)]
    for p in range(s0,e0+1):
        todo=list(ch.get(p,[])); at=len(out)
        for C in cols(P.get(p,{}),small):
            C=[c for c in C if not NUM.match(c['t'])]
            long=[c for c in C if len(c['t'])>12]
            if not long: continue
            tops=sorted(c['y1'] for c in long); top=tops[int(len(tops)*.35)]; bot=S.quantiles([c['y2'] for c in long],n=10)[8] if len(long)>2 else long[0]['y2']
            for ci,c in enumerate(C):
                n=c['n']; t=fix(c['t']); kt=k(t)
                hit=next((h for h in todo if len(kt)>=2 and len(kt)<len(k(h))+7 and (kt in k(h) or k(h) in kt or D.SequenceMatcher(None,kt,k(h)).ratio()>.6)),None)
                if hit:
                    for h in todo[:todo.index(hit)+1]: out.append(('h',h))
                    todo=todo[todo.index(hit)+1:]; prev_open=False; continue
                if len(kt)<2 and c['w']<n*.8: continue
                if len(t)<28 and len(kt)>=2 and any(kt in x or (len(x)>3 and x in kt and len(kt)<len(x)+5) for x in heads): continue
                if ci in (0,len(C)-1) and len(kt)<=4 and all(q in k(title) for q in kt): continue
                ind=n*.45<c['y1']-top<n*2.6
                if ind or not prev_open or not out or out[-1][0]=='h': out.append(['p',t])
                else: out[-1][1]+=t
                prev_open=not(c['y2']<bot-n*1.6 and re.search('[。」』）)?？!！]$',t))
        if todo: out[at:at]=[('h',h) for h in todo]   # 見つからない章題はページの頭に置く
    if not idx:   # 目次の無い本は、「第一章 …」だけの短い行を章題にする
        out=[('h',re.sub(r'[\s　]+',' ',t).strip()) if a=='p' and len(t)<44 and re.match(r'[\s　]*[（(]?第?[\s　]*[一二三四五六七八九十]+[\s　]*[）)章篇]',t) and not re.search('[。、]$',t) else (a,t) for a,t in out]
    return b,[(a,re.sub(r'(?<=[ぁ-ん一-龠])-(?=[ぁ-ん一-龠])','―',t)) for a,t in out if a=='h' or len(re.sub(r'\W','',t))>3]
DATE=re.compile(r'(昭和|大正|明治)[^。、]{2,14}日[^。]{0,8}(印刷|発行)|(印刷|発行)[^。、]{0,8}(昭和|大正|明治)[^。]{2,12}日')
TAIL=re.compile(r'^[\s　]*索[\s　]*引|版権|定価|正価|会費|続々刊行|刊行書目|発行所|柳田泉訳|原著の採択は厳密に|発行者|初版印刷')
def trim(o,cut=None):
    """巻末の奥付・索引・広告と、巻頭の読み取りくず（請求記号など）を落とす。落としたものは cut に入れる。
    本文の言葉で切らないよう、日付つきの奥付は末尾8%、それ以外の語は末尾3%でだけ見る"""
    n=sum(len(t) for _,t in o); c=0
    for j,(k,t) in enumerate(o):
        m=(c>n*.92 and DATE.search(t)) or (c>n*.97 and TAIL.search(t))
        if m:
            keep=t[:m.start()]; keep=keep[:max(keep.rfind('。'),keep.rfind('」'))+1]
            if cut is not None: cut+=[t[len(keep):]]+[x for _,x in o[j+1:]]
            o=o[:j]+([[k,keep]] if len(keep)>20 else []); break
        c+=len(t)
    while o and o[-1][0]=='h': o=o[:-1]
    if o and o[0][0]=='p' and re.search(r'ヤS|S9|S古今|^[\s　]*\d+[A-Z]',o[0][1][:20]): o=o[1:]
    return o
def write(i,title,author,credit,path,start=None,end=None,small=.6):
    import zipfile
    b,o=body(i,title,start,end,small); cut=[]; o=trim(o,cut); print('  落とした末尾',title,sum(map(len,cut)),'字',' / '.join(x[:30] for x in cut[:7]))
    L=[title,author,'',f'　【この本について】国立国会図書館デジタルコレクションの本（{credit}）を、機械で読み取った文字から組み直したものです。人の目での校正はしていないので、読み間違いが残っています。「〓」は読み取れなかった字です。旧字は新字に直し、かなづかいは元のままです。原本の画像： https://dl.ndl.go.jp/pid/{i}','']
    for k,t in o: L+= (['',t+'［＃章見出し］',''] if k=='h' else ['　'+t.strip('　 ')])
    L+=['','底本：'+credit]
    txt='\r\n'.join(L)
    ps=[t for k,t in o if k=='p']; tot=sum(map(len,ps))
    print(title,'章',sum(k=='h' for k,_ in o),'段落',len(ps),'字',tot,'平均',tot//max(1,len(ps)),'〓/千',round(sum(t.count('〓') for t in ps)*1000/tot,2))
    with zipfile.ZipFile(path,'w',zipfile.ZIP_DEFLATED) as z: z.writestr('text.txt',txt.encode('utf8'))
    return txt
B=[('1018434','自由論','ジョン・スチュアート・ミル','近江谷晋作訳、人文会出版部、1925年'),('1018432','民約論','ジャン・ジャック・ルソー','平林初之輔訳、人文会出版部、1925年'),('1057831','ミル自伝','ジョン・スチュアート・ミル','西本正美訳、1946年'),('789028','主権論','トマス・ホッブズ','文部省編輯局訳、1883年'),('1899746','小説の作り方','徳田秋声','1918年'),('865279','普通文章論','幸田露伴','1908年'),('925243','新文章講話','五十嵐力','1916年')]
if __name__=='__main__':
    import concurrent.futures as F
    for i,t,a,c in B:
        x=write(i,t,a,c,f'{t}（{a}）.zip'); open(f'{t}.txt','w').write(x)
        n=len(x); print('   …',x[n//2:n//2+420].replace('\r\n','⏎'))
