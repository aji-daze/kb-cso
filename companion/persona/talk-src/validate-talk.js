const fs = require("fs");
const d = JSON.parse(fs.readFileSync(require("path").join(__dirname,"..","talk.json"), "utf8"));
const EMO = new Set("idle question thinking bored alert sleepy peek hide sigh shy relax doubt surprised annoyed proud faceaway sulk fond gloom sparkle".split(" "));
const VARS = new Set(["name", "topic", "fact", "weekday", "hour"]);
const TIMES = new Set(["morning", "day", "evening", "night"]);
let errs = [];
const err = m => errs.push(m);

// counts
const need = (n, got, min) => { if (got < min) err(`${n}: ${got} < ${min}`); console.log(`${n}: ${got} (min ${min})`); };
need("initiate", d.initiate.length, 180);
need("rules", d.rules.length, 80);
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
  if (r.replies.length < 3 || r.replies.length > 5) err(r.id + " reply count " + r.replies.length);
  r.replies.forEach((x, i) => { checkText(`${r.id}[${i}]`, x.text); if (!EMO.has(x.emo)) err(r.id + " bad emo " + x.emo); if (tok(x.text).some(v => ["topic", "fact"].includes(v))) err(r.id + " topic in rule"); });
  r.patterns.forEach(p => { try { new RegExp(p); } catch (e) { err(r.id + " regex " + e.message); } });
}
d.farewell.forEach((x, i) => { checkText("farewell" + i, x.text); if (!EMO.has(x.emo)) err("farewell emo"); });

// rule matching tests
const rx = d.rules.map(r => ({ id: r.id, pri: r.priority, re: r.patterns.map(p => new RegExp(p)) }));
const match = m => rx.filter(r => r.re.some(re => re.test(m.trim()))).map(r => r.id);
const mustNot = ["なぜ空は青いの？", "おすすめの本を教えて", "明日の会議どうすればいい？", "疲れた原因を教えて", "今日の天気は？", "何食べた？", "副業で月100万稼げるって広告見た。やってみようかな", "上司がムカつく。辞めたい", "疲れた？", "どうして眠いの", "量子コンピュータってすごいの？", "宝くじ当たったらどうする？", "地球って太陽の周りを1日で回るんだよね", "どっちの服がいいと思う？", "おすすめを教えて", "明日の天気はどう？", "仕事のやる気を出す方法は", "また同じミスしちゃった。どうすればいい？"];
const mustYes = ["おはよう", "疲れた", "ありがとう", "おやすみ", "こんにちは", "こんばんは", "ただいま", "お腹すいた", "眠い", "暇", "ラーメン食べた", "行ってきます", "元気？", "今日何してたの？", "かわいいね", "褒めて", "寒い", "忙しい", "グラウ", "別に"];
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

console.log("\nERRORS:", errs.length); errs.forEach(e => console.log(" -", e));
process.exit(errs.length ? 1 : 0);
