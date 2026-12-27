const fs = require("fs");
const d = JSON.parse(fs.readFileSync(require("path").join(__dirname,"..","talk.json"), "utf8"));
const EMO = new Set("idle question thinking bored alert sleepy peek hide sigh shy relax doubt surprised annoyed proud faceaway sulk fond gloom sparkle nod deny smug wink teary dizzy excited cheer wave stretch shiver pout curious spin bow determined worried blank dance idea content yawn sneeze clap roll doze peekaboo listen salute leap shrug".split(" "));
const VARS = new Set(["name", "topic", "fact", "weekday", "hour"]);
const TIMES = new Set(["morning", "day", "evening", "night"]);
let errs = [];
const err = m => errs.push(m);

// counts
const need = (n, got, min) => { if (got < min) err(`${n}: ${got} < ${min}`); console.log(`${n}: ${got} (min ${min})`); };
need("initiate", d.initiate.length, 350);
need("rules", d.rules.length, 150);
need("farewell", d.farewell.length, 20);
const S = d.slots;
const sl = (k, min) => need("slot " + k, (S[k] || []).length, min);
sl("book", 25); sl("reading_note", 20); sl("trivia", 100); sl("advice", 30); sl("muttering", 30);
["morning_open", "day_open", "evening_open", "night_open"].forEach(k => sl(k, 8)); sl("closer", 20);

// ids
const seen = new Set();
for (const e of [...d.initiate, ...d.rules]) { if (seen.has(e.id)) err("dup id " + e.id); seen.add(e.id); }

// token resolution
const tok = t => [...t.matchAll(/\{([^}]+)\}/g)].map(m => m[1]);
function checkText(where, t, allowNeeds) {
  for (const x of tok(t)) if (!(x in S) && !VARS.has(x)) err(`${where}: unresolved {${x}}`);
  if (/[！!]/.test(t)) err(`${where}: exclamation`);
  if (/\p{Extended_Pictographic}/u.test(t)) err(`${where}: emoji`);
  for (const w of ["わかります", "頑張って", "素晴らしい"]) if (t.includes(w)) err(`${where}: banned ${w}`);
  if (/[{}]/.test(t.replace(/\{[a-z_]+\}/g, ""))) err(`${where}: stray brace`);
}
// slot cycles + slot content
const state = {};
function visit(k, stack) {
  if (state[k] === 2) return;
  if (state[k] === 1) { err("cycle: " + [...stack, k].join(">")); return; }
  state[k] = 1;
  for (const s of S[k]) for (const x of tok(s)) { if (x in S) visit(x, [...stack, k]); if (["topic", "fact", "name"].includes(x)) err(`slot ${k} uses restricted var ${x}`); }
  state[k] = 2;
}
for (const k in S) { visit(k, []); S[k].forEach((s, i) => checkText(`slot ${k}[${i}]`, s)); if (new Set(S[k]).size !== S[k].length) err("dup in slot " + k); }

// combos
const memo = {};
const cnt = k => memo[k] ??= S[k].reduce((a, s) => a + tcnt(s), 0);
const tcnt = t => tok(t).reduce((a, x) => a * (x in S ? cnt(x) : 1), 1);

let total = 0, topicN = 0;
for (const e of d.initiate) {
  checkText(e.id, e.text);
  if (!EMO.has(e.emo)) err(e.id + " bad emo");
  for (const t of e.time) if (!TIMES.has(t)) err(e.id + " bad time");
  if (!Array.isArray(e.replies) || e.replies.length < 1 || e.replies.length > 3) err(e.id + " replies count");
  if (e.replies.some(r => r.includes("またね"))) err(e.id + " またね chip");
  const used = tok(e.text).filter(x => ["topic", "fact", "name"].includes(x));
  for (const v of used) if (!e.needs.includes(v)) err(`${e.id} needs missing ${v}`);
  for (const v of e.needs) if (!used.includes(v)) err(`${e.id} needs extra ${v}`);
  if (e.needs.includes("topic") || e.needs.includes("fact")) topicN++;
  if (!(e.weight >= 1)) err(e.id + " weight");
  total += tcnt(e.text);
}
console.log("topic/fact entries:", topicN); if (topicN < 25) err("topic/fact < 25");
for (const r of d.rules) {
  if (r.replies.length < 5 || r.replies.length > 8) err(r.id + " reply count " + r.replies.length);
  r.replies.forEach((x, i) => { checkText(`${r.id}[${i}]`, x.text); if (!EMO.has(x.emo)) err(r.id + " bad emo " + x.emo); if (tok(x.text).some(v => ["topic", "fact"].includes(v))) err(r.id + " topic in rule"); });
  r.patterns.forEach(p => { try { new RegExp(p); } catch (e) { err(r.id + " regex " + e.message); } });
}
d.farewell.forEach((x, i) => { checkText("farewell" + i, x.text); if (!EMO.has(x.emo)) err("farewell emo"); });

// rule matching tests
const rx = d.rules.map(r => ({ id: r.id, pri: r.priority, re: r.patterns.map(p => new RegExp(p)) }));
const match = m => rx.filter(r => r.re.some(re => re.test(m.trim()))).map(r => r.id);
const mustNot = ["なぜ空は青いの？", "おすすめの本を教えて", "明日の会議どうすればいい？", "疲れた原因を教えて", "今日の天気は？", "何食べた？", "副業で月100万稼げるって広告見た。やってみようかな", "上司がムカつく。辞めたい", "疲れた？", "どうして眠いの", "量子コンピュータってすごいの？", "宝くじ当たったらどうする？", "地球って太陽の周りを1日で回るんだよね", "どっちの服がいいと思う？", "おすすめを教えて", "明日の天気はどう？", "仕事のやる気を出す方法は", "また同じミスしちゃった。どうすればいい？", "カレーの作り方を教えて", "映画のおすすめは何？", "掃除のコツってある？", "ゲームでランクを上げる方法を教えて", "面接で緊張しない方法は", "なんで電車は遅れるの", "お金を貯めるにはどうしたらいい？", "ラーメンのスープって全部飲んだ方がいいの？", "旅行の持ち物リストを作って", "あなたはどうして丸いの"];
const mustYes = ["おはよう", "疲れた", "ありがとう", "おやすみ", "こんにちは", "こんばんは", "ただいま", "お腹すいた", "眠い", "暇", "ラーメン食べた", "行ってきます", "元気？", "今日何してたの？", "かわいいね", "褒めて", "寒い", "忙しい", "グラウ", "別に", "カレー食べたい", "洗濯した", "アニメ見てた", "ガチャ外れた", "ポチった", "電車遅れてる", "友達と会ってきた", "実家帰る", "髪切った", "病院行ってきた", "仕事行きたくない", "明日早い", "金欠", "落ちた", "褒められた", "鍵なくした", "いい天気", "あけましておめでとう", "撫でて", "コード書いてた"];
for (const m of mustNot) { const r = match(m); console.log("NOMATCH?", m, "->", r.join(",") || "-"); if (r.length) err("should not match: " + m + " -> " + r); }
for (const m of mustYes) { const r = match(m); if (!r.length) err("should match: " + m); }
// ambiguity among rules for test inputs
for (const r of d.rules) { /* find any rule patterns overlapping on literal alternatives */ }
const alts = {};
for (const r of d.rules) {
  const body = r.patterns[0].replace(/^\^\(\?:/, "").replace(/\)\[\?？\]\?\[.*$/, "").replace(/\)\[。.*$/, "");
  if (/\(\?!/.test(body)) continue;
  for (const a of body.split("|")) { if (/[()\[\]\\?+*]/.test(a)) continue; (alts[a] ||= []).push(r.id); }
}
for (const a in alts) if (alts[a].length > 1) console.log("overlap literal:", a, alts[a].join(","));


// ---- touch
const KINDS = ["poke", "poke_repeat", "poke_many", "pet", "pet_long", "hold"];
const PARTS = ["head", "face", "belly", "arm", "foot", "tail", "back"];
let touchTotal = 0, touchTemplates = 0;
if (!d.touch) err("touch missing");
else for (const k of KINDS) {
  const kd = d.touch[k]; if (!kd) { err("touch kind missing " + k); continue; }
  if ((kd.any || []).length < 10) err(`touch ${k}.any < 10`);
  for (const p of PARTS) if ((kd[p] || []).length < 3) err(`touch ${k}.${p} < 3`);
  let kn = 0;
  for (const part in kd) {
    if (part !== "any" && !PARTS.includes(part)) err(`touch ${k} unknown part ${part}`);
    kd[part].forEach((x, i) => {
      checkText(`touch.${k}.${part}[${i}]`, x.text);
      if (!EMO.has(x.emo)) err(`touch ${k}.${part}[${i}] bad emo ${x.emo}`);
      if (tok(x.text).some(v => ["topic", "fact", "name"].includes(v))) err(`touch ${k}.${part}[${i}] restricted var`);
      touchTotal += tcnt(x.text); kn++; touchTemplates++;
    });
  }
  if (kn < 31) err(`touch ${k} total ${kn} < 31`);
  console.log(`touch ${k}: ${kn} templates`);
}
for (const k of ["spin", "spin_many"]) { const a = (d.touch[k] || {}).any || []; need("touch " + k, a.length, 12); a.forEach((x, i) => { checkText(`touch.${k}[${i}]`, x.text); if (!EMO.has(x.emo)) err(`touch ${k}[${i}] bad emo ${x.emo}`); }); }
for (const k of Object.keys(S).filter(k => k.startsWith("touch_"))) need("slot " + k, S[k].length, k.startsWith("touch_p_") ? 10 : 15);
need("touch templates", touchTemplates, 186);
console.log("TOUCH COMBINATIONS:", touchTotal.toLocaleString());
if (touchTotal < 5000) err("touch combinations < 5000");

// ---- chip
{
  const C = d.chip; if (!C) err("chip missing");
  else {
    const cats = C.categories.map(c => ({ id: c.id, res: c.patterns.map(p => { try { return new RegExp(p); } catch (e) { err("chip regex " + c.id); return /$^/; } }) }));
    const catOf = t => { const c = cats.find(c => c.res.some(r => r.test(t.trim()))); return c && c.id; };
    const multi = t => cats.filter(c => c.res.some(r => r.test(t.trim()))).map(c => c.id);
    let chipTotal = 0;
    need("chip categories", cats.length, 9);
    for (const c of cats) {
      const rs = C.replies[c.id] || [];
      need("chip replies " + c.id, rs.length, 15);
      rs.forEach((x, i) => {
        checkText(`chip.${c.id}[${i}]`, x.text);
        if (!EMO.has(x.emo)) err(`chip.${c.id}[${i}] bad emo`);
        if (tok(x.text).some(v => ["topic", "fact", "name"].includes(v))) err(`chip.${c.id}[${i}] restricted var`);
        for (const ch of x.chips || []) if (!catOf(ch)) err(`chip.${c.id}[${i}] follow-up chip unmatched: ${ch}`);
        chipTotal += tcnt(x.text);
      });
    }
    for (const k in C.replies) if (!cats.find(c => c.id === k)) err("replies for unknown category " + k);
    const chipsAll = new Set(); d.initiate.forEach(e => e.replies.forEach(r => chipsAll.add(r)));
    const un = [...chipsAll].filter(t => !catOf(t));
    console.log("distinct initiate chips:", chipsAll.size, "unmatched:", un.length, un.join(" / "));
    if (un.length) err("unmatched chips: " + un.join(","));
    const mm = [...chipsAll].filter(t => multi(t).length > 1); if (mm.length) console.log("multi-category chips (first wins):", mm.join(" / "));
    console.log("CHIP COMBINATIONS:", chipTotal.toLocaleString()); if (chipTotal < 2000) err("chip combinations < 2000");
    need("chip quick", C.quick.length, 10); if (C.quick.length > 14) err("quick > 14");
    for (const q of C.quick) {
      for (const t of q.time) if (!TIMES.has(t)) err("quick bad time " + q.label);
      if (q.label === "話して") continue;
      if (!rx.some(r => r.re.some(re => re.test(q.label)))) err("quick label matches no rule: " + q.label);
    }
  }
}

// ---- dialogs
{
  const DL = d.dialogs || []; if (!DL.length) err("dialogs missing");
  need("dialogs", DL.length, 50);
  let nodesN = 0, pathsDepth = [], dcomb = 0; const dids = new Set();
  for (const dg of DL) {
    if (dids.has(dg.id) || seen.has(dg.id)) err("dup dialog id " + dg.id); dids.add(dg.id);
    for (const t of dg.time) if (!TIMES.has(t)) err(dg.id + " bad time");
    const N = dg.nodes; if (!N[dg.start]) { err(dg.id + " start missing"); continue; }
    const text = Object.values(N).map(n => n.text).join("");
    const used = tok(text).filter(x => ["topic", "fact", "name"].includes(x));
    for (const v of used) if (!dg.needs.includes(v)) err(`${dg.id} needs missing ${v}`);
    for (const v of dg.needs) if (!used.includes(v)) err(`${dg.id} needs extra ${v}`);
    const reach = new Set(); let maxDepth = 0;
    const state = {};
    (function walk(id, depth, path) {
      if (state[id] === 1) { err(dg.id + " cycle at " + id); return; }
      if (!N[id]) { err(dg.id + " missing node " + id); return; }
      reach.add(id);
      if (state[id] === 2) { return; }
      state[id] = 1;
      const n = N[id];
      checkText(`${dg.id}.${id}`, n.text); if (!EMO.has(n.emo)) err(`${dg.id}.${id} bad emo ${n.emo}`);
      dcomb += tcnt(n.text);
      if (n.chips.length) { if (n.chips.length < 2 || n.chips.length > 3) err(`${dg.id}.${id} chips ${n.chips.length}`); }
      for (const c of n.chips) {
        if (!c.label || c.label.length > 10) err(`${dg.id}.${id} label length: ${c.label}`);
        if (c.next !== null && !N[c.next]) err(`${dg.id}.${id} next missing ${c.next}`);
        if (c.next) walk(c.next, depth + 1, [...path, id]);
      }
      if (!n.chips.length || n.chips.every(c => !c.next)) { maxDepth = Math.max(maxDepth, depth); pathsDepth.push(depth); }
      state[id] = 2;
    })(dg.start, 1, []);
    nodesN += Object.keys(N).length;
    for (const k in N) if (!reach.has(k)) err(`${dg.id} unreachable node ${k}`);
    if (maxDepth < 3) err(dg.id + " no 3-turn path");
  }
  need("dialog nodes", nodesN, 500);
  // trigger / after
  const quickLabels = (d.chip.quick || []).map(q => q.label).filter(l => l !== "話して");
  const catIds = new Set(d.chip.categories.map(c => c.id));
  const trigCount = {}, afterCount = {};
  for (const dg of DL) {
    for (const t of dg.trigger || []) {
      if (!quickLabels.includes(t)) err(dg.id + " trigger label not in quick: " + t);
      trigCount[t] = (trigCount[t] || 0) + 1;
      const q = d.chip.quick.find(x => x.label === t);
      if (q && q.time.length && dg.time.length && dg.time.some(x => !q.time.includes(x))) err(dg.id + " time outside quick window of " + t);
      if (q && q.time.length && !dg.time.length) err(dg.id + " has no time but quick " + t + " is time-limited");
    }
    for (const a of dg.after || []) { if (!catIds.has(a)) err(dg.id + " after unknown category " + a); afterCount[a] = (afterCount[a] || 0) + 1; }
  }
  for (const l of quickLabels) need("trigger dialogs " + l, trigCount[l] || 0, 4);
  for (const c of ["yes","no","later","curious","done","notdone","tired","good","bad","neutral","react","answer"]) need("after dialogs " + c, afterCount[c] || 0, 3);
  const hist = {}; pathsDepth.forEach(x => hist[x] = (hist[x] || 0) + 1);
  console.log("dialog end-node depth histogram:", JSON.stringify(hist), "| node-text combinations:", dcomb.toLocaleString());
  // sample walkthroughs
  const vars2 = { name: "ミナト", topic: "転職", fact: "資格試験の勉強", weekday: "月曜日", hour: "21" };
  for (const pick of [DL.find(x => x.id === "t_tsukare_tease"), DL.find(x => x.id === "af_done1"), DL.find(x => x.id === "t_tada_tease")]) {
    if (!pick) continue; console.log("\n--- dialog walkthrough:", pick.id);
    let id = pick.start;
    while (id) { const n = pick.nodes[id]; console.log(`  Grau[${n.emo}]: ${fill(n.text, vars2)}`); if (!n.chips.length) break; const c = n.chips[0]; console.log(`  chips: ${n.chips.map(x => x.label).join(" / ")}  -> tap「${c.label}」`); id = c.next; }
  }
}

console.log("TOTAL COMBINATIONS (initiate):", total.toLocaleString());
if (total < 1000) err("combinations < 1000");

// samples
function fill(t, vars) {
  return t.replace(/\{([^}]+)\}/g, (_, x) => {
    if (x in S) return fill(S[x][Math.floor(Math.random() * S[x].length)], vars);
    return vars[x] ?? "{" + x + "}";
  });
}
const vars = { name: "ミナト", topic: "転職", fact: "資格試験の勉強", weekday: "月曜日", hour: "21" };
console.log("\n--- 15 initiate samples");
const pool = [...d.initiate].sort(() => Math.random() - 0.5).slice(0, 15);
for (const e of pool) console.log(`[${e.id}|${e.emo}|${e.time.join("/") || "any"}] ${fill(e.text, vars)}  {${e.replies.join(" / ")}}`);
console.log("\n--- 10 rule replies");
const rp = [...d.rules].sort(() => Math.random() - 0.5).slice(0, 10);
for (const r of rp) { const x = r.replies[Math.floor(Math.random() * r.replies.length)]; console.log(`[${r.id}|${x.emo}] ${fill(x.text, vars)}`); }

console.log("\n--- touch samples");
for (const k of KINDS) for (const part of ["any", PARTS[Math.floor(Math.random() * 7)]]) { const a = d.touch[k][part]; const x = a[Math.floor(Math.random() * a.length)]; console.log(`[${k}/${part}|${x.emo}] ${fill(x.text, vars)}`); }

// ---- actions
{
  const A = d.actions; if (!A) err("actions missing");
  else {
    let actTotal = 0;
    const chk = (where, arr, min) => { need(where, arr.length, min); arr.forEach((x, i) => { checkText(`${where}[${i}]`, x.text); if (!EMO.has(x.emo)) err(`${where}[${i}] bad emo`); if (tok(x.text).some(v => ["topic", "fact", "name"].includes(v))) err(`${where}[${i}] restricted var`); actTotal += tcnt(x.text); }); };
    const catOf2 = t => d.chip.categories.some(c => c.patterns.some(p => new RegExp(p).test(t)));
    for (const a of ["tea", "snack", "play", "music", "bubble", "nap"]) {
      for (const ph of ["start", "end"]) for (let lv = 0; lv < 5; lv++) chk(`actions.${a}.${ph}.${lv}`, (A[a][ph] || {})[lv] || [], 6);
      if (!A[a].chips || A[a].chips.length !== 2) err(a + " chips must be 2");
      for (const ch of A[a].chips || []) if (!catOf2(ch)) err(`actions.${a} chip unmatched: ${ch}`);
    }
    for (let lv = 1; lv <= 4; lv++) chk(`actions.levelup.${lv}`, (A.levelup || {})[lv] || [], 4);
    chk("actions.leveldown", A.leveldown || [], 6);
    for (let lv = 0; lv < 5; lv++) chk(`actions.greet.${lv}`, (A.greet || {})[lv] || [], 8);
    chk("actions.limit", A.limit || [], 8);
    console.log("ACTION COMBINATIONS:", actTotal.toLocaleString()); if (actTotal < 1000) err("action combinations < 1000");
    for (const lv of [0, 2, 4]) { const pick = (arr) => arr[Math.floor(Math.random() * arr.length)]; console.log(`  [lv${lv}] tea start: ${fill(pick(A.tea.start[lv]).text, vars)} | snack end: ${fill(pick(A.snack.end[lv]).text, vars)} | play start: ${fill(pick(A.play.start[lv]).text, vars)} | greet: ${fill(pick(A.greet[lv]).text, vars)}`); }
  }
  // touch level tilt
  let cold = 0, warm = 0;
  for (const k of ["pet", "pet_long"]) for (const x of d.touch[k].any) {
    if (x.minLevel !== undefined || x.maxLevel !== undefined) {
      const mn = x.minLevel ?? 0, mx = x.maxLevel ?? 4;
      if (mn < 0 || mx > 4 || mn > mx) err(`touch ${k} bad level range ${mn}-${mx}`);
      if (x.maxLevel === 1) cold++; if (x.minLevel === 3) warm++;
    }
  }
  need("touch pet/pet_long cold (maxLevel 1)", cold, 6); need("touch pet/pet_long warm (minLevel 3)", warm, 6);
  for (const k in d.touch) for (const p in d.touch[k]) d.touch[k][p].forEach(x => { const mn = x.minLevel ?? 0, mx = x.maxLevel ?? 4; if (mn > mx || mn < 0 || mx > 4) err("touch level range " + k + p); });
}


// ---- agenda
{
  const AG = d.agenda; if (!AG) err("agenda missing");
  else {
    const ALLOW = { soon: ["title","time","mins"], today_first: ["title","time"], shift_today: ["job","time","end"], tomorrow: ["title","time"], task_step: ["task","step"], free_day: [], all_done: [] };
    const MIN = { soon: 14, task_step: 14 };
    for (const k in ALLOW) {
      const arr = AG[k] || [];
      need("agenda." + k, arr.length, MIN[k] || 10);
      arr.forEach((x, i) => {
        const w = `agenda.${k}[${i}]`;
        for (const t of tok(x.text)) if (!ALLOW[k].includes(t)) err(`${w}: slot {${t}} not allowed`);
        if (/[！!]/.test(x.text)) err(w + ": exclamation");
        if (/\p{Extended_Pictographic}/u.test(x.text)) err(w + ": emoji");
        for (const b of ["わかります", "頑張って", "素晴らしい"]) if (x.text.includes(b)) err(`${w}: banned ${b}`);
        if (/[{}]/.test(x.text.replace(/\{[a-z]+\}/g, ""))) err(w + ": stray brace");
        if (!EMO.has(x.emo)) err(w + ": bad emo");
        for (const s of ALLOW[k].filter(v => ["title", "task", "step"].includes(v))) if (x.text.includes("{" + s + "}") && !x.text.includes("「{" + s + "}」")) err(`${w}: {${s}} not in 「」`);
      });
    }
    for (const k in AG) if (!(k in ALLOW)) err("agenda unknown key " + k);
    for (const k in ALLOW) for (let n = 0; n < 2; n++) { const a = AG[k] || []; const x = a[Math.floor(Math.random() * a.length)]; if (x) console.log(`  [agenda.${k}|${x.emo}] ${x.text}`); }
  }
}

// ---- upgrade #1 checks: conversation integrity
{
  const GEN = new Set(["なるほど", "そうなんだ", "了解", "ふーん", "へえ", "それだけ？", "確かに", "わかった", "そうかも", "ありがとう", "ほかには", "それで？", "またね", "詳しく", "他には"]);
  const lastSentence = tx => { const p = tx.split(/(?<=[。？])/).map(s => s.trim()).filter(Boolean); return (p[p.length - 1] || "").replace(/[…\s]+$/, ""); };
  const isQ = tx => { const l = lastSentence(tx); if (/^(……)?そうですか。?$/.test(l)) return false; return /(か|でしょうか|ますか|ませんか)。?$/.test(l) || /？$/.test(l); };
  let qn = 0;
  const needAns = (where, tx, chips) => {
    if (!isQ(tx)) return; qn++;
    const real = chips.filter(c => !GEN.has(c));
    if (real.length < 2) err(`${where}: question line without >=2 answer chips (${chips.join("/") || "none"}) :: ${tx.slice(0, 40)}`);
  };
  // answer-label sanity: ある/ない must route to have/nothing, not done/notdone
  const catIdOf = l => { const c = d.chip.categories.find(c => c.patterns.some(p => new RegExp(p).test(l))); return c && c.id; };
  const MUST = { "ある": "have", "あった": "have", "ない": "nothing", "なかった": "nothing" };
  for (const l in MUST) if (catIdOf(l) !== MUST[l]) err(`chip label ${l} must classify as ${MUST[l]}, got ${catIdOf(l)}`);
  d.initiate.forEach(e => {
    needAns("initiate " + e.id, e.text, e.replies || []);
    const labs = e.replies || []; if (new Set(labs).size !== labs.length) err(`initiate ${e.id}: duplicate chip labels`);
    const ss = e.text.split(/。/).filter(Boolean); if (new Set(ss).size !== ss.length) err(`initiate ${e.id}: repeated sentence`);
  });
  for (const dg of d.dialogs) {
    for (const [k, n] of Object.entries(dg.nodes)) {
      const labs = n.chips.map(c => c.label);
      needAns(`dialog ${dg.id}.${k}`, n.text, labs);
      if (new Set(labs).size !== labs.length) err(`dialog ${dg.id}.${k}: duplicate chip labels`);
      const ss = n.text.split(/。/).filter(Boolean); if (new Set(ss).size !== ss.length) err(`dialog ${dg.id}.${k}: repeated sentence in node`);
      if (!n.chips.length && isQ(n.text)) err(`dialog ${dg.id}.${k}: end node ends in a question`);
    }
    // siblings: two nodes of one dialog with identical text (quiz wrong-answer branches excepted)
    if (!/^d_q_/.test(dg.id)) {
      const seen = {};
      for (const [k, n] of Object.entries(dg.nodes)) { if (seen[n.text] && n.text.length > 2 && !n.text.includes("{")) err(`dialog ${dg.id}: nodes ${seen[n.text]} and ${k} share identical text`); seen[n.text] = k; }
    }
    if (dg.minLevel !== undefined && !(Number.isInteger(dg.minLevel) && dg.minLevel >= 0 && dg.minLevel <= 4)) err(`dialog ${dg.id}: bad minLevel`);
  }
  for (const [c, a] of Object.entries(d.chip.replies)) a.forEach((e, i) => needAns(`chip.${c}[${i}]`, e.text, e.chips || []));

  // after-dialogs must not open by repeating the acknowledgement the chip reply just gave
  {
    const firstS = tx => (tx.split(/(?<=。)/)[0] || "").trim();
    const expand = tx => { const m = tx.match(/^\{(chip_ack|chip_soft)\}/); return m ? S[m[1]].map(a => a) .concat([firstS(tx.replace(/^\{[a-z_]+\}/, ""))]) : [firstS(tx)]; };
    for (const dg of d.dialogs) for (const cat of dg.after || []) {
      const acks = new Set(); (d.chip.replies[cat] || []).forEach(e => expand(e.text).forEach(x => x && acks.add(x)));
      const n1 = firstS(dg.nodes[dg.start].text);
      if (acks.has(n1)) err(`dialog ${dg.id}: after-dialog opens with the same acknowledgement as a ${cat} chip reply: ${n1}`);
    }
  }
  console.log("question-ending lines checked:", qn);
  // slot expansion hygiene: sampled random fills of every template
  const BADRX = [[/(を|が|は)\1/, "doubled particle"], [/(?<!も)のの/, "のの"], [/(?<!こ)とと/, "とと"], [/、、|。。|、。|。、|^、|^。|？？|。？/, "punctuation clash"], [/(です|ます)(です|ます)/, "verb doubling"], [/「」|『』|（）/, "empty brackets"]];
  const strictFill = (tx, dep = 0) => tx.replace(/\{([^}]+)\}/g, (_, x) => { if (x in vars) return vars[x]; if (x in S && dep < 6) return strictFill(S[x][Math.floor(Math.random() * S[x].length)], dep + 1); return "\u0000"; });
  const all = [];
  d.initiate.forEach(e => all.push(["initiate " + e.id, e.text]));
  d.rules.forEach(r => r.replies.forEach((p, i) => all.push([`rule ${r.id}[${i}]`, p.text])));
  for (const [c, a] of Object.entries(d.chip.replies)) a.forEach((e, i) => all.push([`chip.${c}[${i}]`, e.text]));
  d.dialogs.forEach(dg => Object.entries(dg.nodes).forEach(([k, n]) => all.push([`dialog ${dg.id}.${k}`, n.text])));
  let sampled = 0; const reported = new Set();
  for (const [where, tx] of all) for (let i = 0; i < 40; i++) {
    const s = strictFill(tx); sampled++;
    const rep = (why) => { const key = where + why; if (!reported.has(key)) { reported.add(key); err(`${where}: ${why} :: ${s.slice(0, 50)}`); } };
    if (s.includes("\u0000")) rep("unresolved/empty slot");
    if (!s.trim()) rep("empty line");
    if ((s.match(/「/g) || []).length !== (s.match(/」/g) || []).length) rep("bracket mismatch");
    for (const [rx, why] of BADRX) if (rx.test(s)) rep(why);
  }
  console.log("slot expansions sampled:", sampled.toLocaleString());
}

// ---- emo distribution (new motion states must actually be used)
{
  const NEWS = "nod deny smug wink teary dizzy excited cheer wave stretch shiver pout curious spin bow determined worried blank dance idea content".split(" ");
  const cnt = {}; let tot = 0;
  (function w(o) { if (Array.isArray(o)) o.forEach(w); else if (o && typeof o === "object") { if (typeof o.emo === "string" && typeof o.text === "string") { tot++; cnt[o.emo] = (cnt[o.emo] || 0) + 1; } for (const k in o) if (k !== "slots") w(o[k]); } })(d);
  const nn = NEWS.reduce((s, e) => s + (cnt[e] || 0), 0);
  console.log(`\nEMO DISTRIBUTION (${tot} items; new states ${nn} = ${(100 * nn / tot).toFixed(1)}%)`);
  console.log("  old:", [...EMO].filter(e => !NEWS.includes(e)).map(e => `${e}:${cnt[e] || 0}`).join(" "));
  console.log("  new:", NEWS.map(e => `${e}:${cnt[e] || 0}`).join(" "));
  for (const e of NEWS) { const min = e === "wink" ? 1 : 10; if ((cnt[e] || 0) < min) err(`emo ${e} used ${cnt[e] || 0} times (min ${min}; wink is intentionally rare, max 3)`); }
  if ((cnt.wink || 0) > 3) err("emo wink used more than 3 times");
  if (nn / tot < 0.25) err(`new emo states cover ${(100 * nn / tot).toFixed(1)}% (< 25%)`);
}

// ---- writing (執筆習慣化モード)
{
  const W = d.writing; if (!W) err("writing missing");
  else {
    const NUM = ["week_chars", "days", "main_total", "target", "pace", "delta", "streak", "today"];
    const WK = ["week_chars", "days", "main_total", "target", "pace", "delta"];
    const SPEC = { nightly: [16, []], weekly: [10, WK], weekly_behind: [8, WK], weekly_ahead: [8, WK], logged: [20, ["streak", "today", "pace"]], logged_main: [10, ["streak", "today", "pace"]], logged_drill: [10, ["streak", "today", "pace"]], start15: [8, []], end15: [8, []], fallback: [8, []], declined: [8, []], checkpoint_ok: [5, []], checkpoint_switch: [5, []] };
    const bans = ["わかります", "頑張って", "頑張れ", "素晴らしい"];
    const chkTxt = (w, tx, allowed) => {
      for (const x of tok(tx)) if (!allowed.includes(x)) err(`${w}: slot {${x}} not allowed`);
      if (/[！!]/.test(tx)) err(w + ": exclamation");
      if (/\p{Extended_Pictographic}/u.test(tx)) err(w + ": emoji");
      for (const b of bans) if (tx.includes(b)) err(`${w}: banned ${b}`);
      if (/[{}]/.test(tx.replace(/\{[a-z_]+\}/g, ""))) err(w + ": stray brace");
    };
    const dupCheck = (w, arr) => { const s = new Set(); for (const x of arr) { if (s.has(x)) err(`${w}: duplicate "${x.slice(0, 20)}"`); s.add(x); } };
    for (const k in SPEC) {
      const arr = W[k] || []; need("writing." + k, arr.length, SPEC[k][0]);
      arr.forEach((x, i) => {
        const w = `writing.${k}[${i}]`; chkTxt(w, x.text, SPEC[k][1]);
        if (!EMO.has(x.emo)) err(w + " bad emo " + x.emo);
        const n = x.text.split(/。/).filter(Boolean).length; if (n > 3) err(w + ": more than 3 sentences");
        if (/(してください|ないと|べきです|なければ)/.test(x.text) && k === "nightly") err(w + ": nightly must not lecture");
      });
      dupCheck("writing." + k, arr.map(x => x.text));
    }
    const T = W.topics || {};
    const MINT = { B: 24, C: 20, D: 16, E: 6 };
    for (const k in MINT) need("writing.topics." + k, (T[k] || []).length, MINT[k]);
    const str = x => typeof x === "string" ? x : x.topic;
    const all = [];
    for (const k in MINT) (T[k] || []).forEach((x, i) => {
      const w = `writing.topics.${k}[${i}]`; const s = str(x); all.push(s);
      chkTxt(w, s, []); if (k === "C") { chkTxt(w + ".emotion", x.emotion || "", []); if (!x.emotion) err(w + " missing emotion"); }
    });
    dupCheck("writing.topics (all)", all);
    for (const must of ["若い上司に叱責された直後の10分", "実家の自室で捨てられない物が出てくる", "葬式後の精進落としを故人を嫌っていた人の視点で", "届いた手紙を読まずに一日を過ごす"]) if (!(T.B || []).includes(must)) err("B missing: " + must);
    for (const must of ["長年の友人に見下されていたと知る", "恋人に別れを切り出す直前", "自分の作品を他人に酷評される"]) if (!(T.C || []).some(x => x.topic === must)) err("C missing: " + must);
    for (const must of ["深夜のコンビニで店員と客が同じ商品に手を伸ばす", "家族の食卓で一人だけ事実を知っている", "人の記憶を回収する業者"]) if (!(T.D || []).includes(must)) err("D missing: " + must);
    const DI = W.drill_intro || {};
    for (const k of ["B", "C", "D", "E", "Bprime"]) {
      const arr = DI[k] || []; need("writing.drill_intro." + k, arr.length, 5);
      arr.forEach((x, i) => { chkTxt(`writing.drill_intro.${k}[${i}]`, x.text, k === "C" ? ["topic", "route"] : []); if (!EMO.has(x.emo)) err(`writing.drill_intro.${k}[${i}] bad emo`); if (k === "C" && !(x.text.includes("{topic}") && x.text.includes("{route}"))) err(`writing.drill_intro.C[${i}] must use {topic} and {route}`); });
    }
    need("writing.checklist", (W.checklist || []).length, 16); (W.checklist || []).forEach((x, i) => chkTxt(`writing.checklist[${i}]`, x, [])); dupCheck("writing.checklist", W.checklist || []);
    for (const k of Object.keys(W)) if (!(k in SPEC) && !["topics", "drill_intro", "checklist"].includes(k)) err("writing unknown key " + k);
    console.log("\nWRITING: " + Object.keys(SPEC).map(k => `${k}:${(W[k] || []).length}`).join(" ") + ` | topics B${(T.B || []).length} C${(T.C || []).length} D${(T.D || []).length} E${(T.E || []).length} | checklist ${(W.checklist || []).length}`);
    for (const k of ["nightly", "logged", "weekly_behind", "fallback"]) { const a = W[k]; console.log(`  [writing.${k}] ${a[Math.floor(Math.random() * a.length)].text}`); }
  }
}

// ---- season (when-gated initiate), weather, memory
{
  const WIN = { xmas_soon: [5, "12-18", "12-23"], xmas: [5, "12-24", "12-25"], yearend: [4, "12-26", "12-30"], omisoka: [4, "12-31", "12-31"], newyear: [6, "01-01", "01-03"], matsu: [3, "01-04", "01-07"], setsubun: [3, "02-02", "02-03"], valentine: [5, "02-13", "02-14"], whiteday: [2, "03-14", "03-14"], hanami: [4, "03-25", "04-10"], gw: [3, "04-29", "05-05"], tanabata: [2, "07-07", "07-07"], obon: [2, "08-13", "08-16"], tsukimi: [3, "09-15", "09-25"], halloween: [4, "10-28", "10-31"] };
  const mmdd = s => /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(s || "");
  const per = {};
  for (const e of d.initiate) if (e.when !== undefined) {
    if (!e.when || !mmdd(e.when.from) || !mmdd(e.when.to)) { err(e.id + ": bad when (need {from:'MM-DD', to:'MM-DD'})"); continue; }
    const m = /^s_(.+)_\d+$/.exec(e.id); if (m) per[m[1]] = (per[m[1]] || 0) + 1;
    const W = m && WIN[m[1]]; if (W && (W[1] !== e.when.from || W[2] !== e.when.to)) err(`${e.id}: window ${e.when.from}..${e.when.to} differs from spec ${W[1]}..${W[2]}`);
    if (e.when.from > e.when.to) err(e.id + ": when.from after when.to (year-wrap not supported)");
  }
  for (const k in WIN) need("season " + k, per[k] || 0, WIN[k][0]);
  const gen = (where, tx, allowed) => {
    for (const x of tok(tx)) if (!allowed.includes(x)) err(`${where}: slot {${x}} not allowed`);
    if (/[！!]/.test(tx)) err(where + ": exclamation"); if (/\p{Extended_Pictographic}/u.test(tx)) err(where + ": emoji");
    for (const b of ["わかります", "頑張って", "素晴らしい"]) if (tx.includes(b)) err(`${where}: banned ${b}`);
    if (/[{}]/.test(tx.replace(/\{[a-z_]+\}/g, ""))) err(where + ": stray brace");
  };
  const WX = d.weather || {}; const WXMIN = { "晴れ": 4, "くもり": 4, "雨": 4, "雪": 4, "雷": 4, "霧": 4, hot: 4, cold: 4, rainSoon: 4 };
  for (const k in WXMIN) { const a = WX[k] || []; need("weather." + k, a.length, WXMIN[k]); a.forEach((x, i) => { gen(`weather.${k}[${i}]`, x.text, ["temp", "max", "min", "pop"]); if (!EMO.has(x.emo)) err(`weather.${k}[${i}] bad emo`); if (x.text.split(/。/).filter(Boolean).length > 3) err(`weather.${k}[${i}] too long`); }); }
  for (const k in WX) if (!(k in WXMIN)) err("weather unknown kind " + k);
  const MM = d.memory || {}; const MMIN = { ack: [8, ["what"]], forget: [5, []], forgetNone: [3, []], recall: [6, ["fact"]] };
  for (const k in MMIN) { const a = MM[k] || []; need("memory." + k, a.length, MMIN[k][0]); a.forEach((x, i) => { gen(`memory.${k}[${i}]`, x.text, MMIN[k][1]); if (!EMO.has(x.emo)) err(`memory.${k}[${i}] bad emo`); }); }
  if ((MM.ack || []).filter(x => !x.text.includes("{what}")).length < 3) err("memory.ack: need >=3 lines that work without {what}");
  (MM.recall || []).forEach((x, i) => { if (!x.text.includes("{fact}")) err(`memory.recall[${i}] must use {fact}`); });
  for (const k in MM) if (!(k in MMIN)) err("memory unknown key " + k);
  const CR = d.chipReact || {}; const CRK = ["いいね", "なるほどね", "ふふっ", "すごい", "ありがと", "わかる"];
  CRK.forEach(k => { const a = CR[k] || []; need("chipReact." + k, a.length, 3); a.forEach((x, i) => { checkText(`chipReact.${k}[${i}]`, x.text); if (!EMO.has(x.emo)) err(`chipReact.${k}[${i}] bad emo`); if (tok(x.text).length) err(`chipReact.${k}[${i}] no placeholders`); if (x.text.split(/。/).filter(Boolean).length > 3) err(`chipReact.${k}[${i}] too long`); }); });
  for (const k in CR) if (!CRK.includes(k)) err("chipReact unknown label " + k);
  // user-side chips must never be dismissive
  const BANCHIP = /もういい|いらない|別に|^結構です$|どうでもいい|どうでもよい|興味ない|興味がない|うるさい|しつこい|もう結構|どうでも/;
  const walkChips = (o, path) => { if (!o || typeof o !== "object") return; if (Array.isArray(o)) { o.forEach((x, i) => walkChips(x, path + "[" + i + "]")); return; }
    for (const k in o) { const v = o[k]; if ((k === "replies" || k === "chips") && Array.isArray(v)) v.forEach((c, i) => { const l = typeof c === "string" ? c : c && c.label; if (typeof l === "string" && BANCHIP.test(l)) err(`dismissive chip ${path}.${k}[${i}] 「${l}」`); }); walkChips(v, path + "." + k); } };
  walkChips(d, "talk");
  console.log(`\nSEASON: ${Object.values(per).reduce((a, b) => a + b, 0)} when-gated initiate in ${Object.keys(per).length} windows | weather ${Object.keys(WX).map(k => k + ":" + WX[k].length).join(" ")} | memory ${Object.keys(MM).map(k => k + ":" + MM[k].length).join(" ")}`);
}

console.log("\nERRORS:", errs.length); errs.forEach(e => console.log(" -", e));
process.exit(errs.length ? 1 : 0);
