// 感情タグの再割当て（本文は変更しない）。build.js の最後に data へ適用する。
// rule: [newEmo, pathRegex, textRegex|null, [mod, rem]|null, fromSet|null]
//   path は "initiate.<id>" "rules.<id>" "farewell" "chip.<cat>" "dialogs.<id>.<node>" "touch.<kind>.<part>" "actions.<a>.<phase>.<lv>" "agenda.<key>"
const hash = s => { let h = 7; for (const c of s) h = (h * 31 + c.codePointAt(0)) >>> 0; return h; };
const NEW = "nod deny smug wink teary dizzy excited cheer wave stretch shiver pout curious spin bow determined worried blank dance idea content yawn sneeze clap roll doze peekaboo listen salute leap shrug".split(" ");
const KEEP = new Set(["sleepy", "hide", "peek"]);
const R = (e, p, t, m, f) => [e, new RegExp(p), t ? new RegExp(t) : null, m || null, f ? new Set(f.split(" ")) : null];
const RULES = [
  // ---- newer motions (sparse, only where the text calls for them)
  R("yawn", ".", "眠(い|気|く)|あくび", [3, 0], "idle thinking sigh relax question alert"),
  R("clap", ".", "おめでとう|よくでき|見事", [2, 0], "relax idle proud sparkle fond"),
  R("listen", ".", "音楽|曲を|歌", [2, 0], "idle relax thinking"),
  R("shrug", ".", "仕方が|仕方あ|わかりません", [3, 0], "idle doubt question thinking"),
  R("salute", ".", "^承知しました", [6, 0], "idle relax"),
  // ---- touch
  R("dizzy", "^touch\\.poke_many\\.", null, [2, 0]),
  R("pout", "^touch\\.poke_many\\.", null, [2, 1]),
  R("pout", "^touch\\.poke_repeat\\.", null, [3, 0], "annoyed doubt alert"),
  R("blank", "^touch\\.poke\\.", null, [3, 0], "question surprised doubt"),
  R("curious", "^touch\\.poke\\.", null, [3, 1], "question doubt"),
  R("wink", "^touch\\.pet(_long)?\\.", "^(?=.*)(?!.*)", null), // placeholder (no match); wink chosen below
  // ---- actions
  R("cheer", "^actions\\.levelup\\.", null, [3, 0]),
  R("spin", "^actions\\.levelup\\.", null, [3, 1]),
  R("cheer", "^actions\\.levelup\\.", null, [3, 2]),
  R("spin", "^actions\\.(play\\.start|greet\\.[34])", null, [3, 1]),
  R("excited", "^actions\\.play\\.start\\.", null, [2, 0]),
  R("dance", "^actions\\.play\\.end\\.", null, [3, 0]),
  R("content", "^actions\\.play\\.end\\.", null, [3, 1]),
  R("content", "^actions\\.(tea|snack)\\.end\\.", null, [2, 0]),
  R("curious", "^actions\\.(tea|snack)\\.start\\.", null, [3, 0]),
  R("wave", "^actions\\.greet\\.", null, [2, 0]),
  R("worried", "^actions\\.leveldown", null, [2, 0]),
  R("teary", "^actions\\.leveldown", null, [4, 1]),
  R("bow", "^actions\\.limit", null, [3, 0]),
  // ---- agenda
  R("determined", "^agenda\\.(task_step|today_first)", null, [2, 0]),
  R("determined", "^agenda\\.soon", null, [3, 0]),
  R("worried", "^agenda\\.soon", null, [3, 1]),
  R("cheer", "^agenda\\.all_done", null, [2, 0]),
  R("content", "^agenda\\.(all_done|free_day)", null, [1, 0]),
  R("idea", "^agenda\\.(tomorrow|shift_today)", null, [3, 0]),
  R("stretch", "^agenda\\.tomorrow", null, [3, 1]),
  // ---- rules by id
  R("wave", "^rules\\.(greet_morning|greet_day|greet_evening|greet_casual|okaeri|back_home|hisashiburi|bye_ish|going_out|tadaima_tired)\\.", null, [2, 0]),
  R("stretch", "^rules\\.(greet_morning|early_up|morning_it_is|yawn)\\.", null, [2, 1]),
  R("bow", "^rules\\.(thanks|sorry|sorry_late|please|good_job|otsukare)\\.", null, [2, 0]),
  R("nod", "^rules\\.(ok|tomorrow|good_job|otsukare|done_self)\\.", null, [2, 1]),
  R("smug", "^rules\\.(praise_grau|praise_me|praised|good_job|done_self|cute|round_soft)\\.", null, [2, 0]),
  R("cheer", "^rules\\.(passed|payday|birthday|birthday_wish|happy|game_win|recovered|cheers|new_year|event_day|work_done|school_done)\\.", null, [2, 0]),
  R("excited", "^rules\\.(passed|payday|birthday|birthday_wish|happy|game_win|cheers|new_year|event_day|travel|friends)\\.", null, [2, 1]),
  R("shiver", "^rules\\.(cold|snow)\\.", null),
  R("shiver", "^rules\\.rain\\.", null, [2, 0]),
  R("shiver", "^(chip|touch|actions|rules)\\.", "寒|冷た|凍え", null),
  R("worried", "^rules\\.(sick|anxious|deadline|hospital|trouble|failure|rejected|lost_item|device_trouble|typhoon|cold_symptoms|insomnia|stayup|allergy|no_money|overtime)\\.", null, [2, 0]),
  R("teary", "^rules\\.(sad|cried|failure|lonely|rejected|scolded|game_lose|no_money)\\.", null, [2, 1]),
  R("pout", "^rules\\.(angry|bad_mood|scold|work_hate|whatever)\\.", null, [2, 0]),
  R("blank", "^rules\\.(nothing|whatever|insect|cant_decide|intro)\\.", null, [2, 1]),
  R("idea", "^rules\\.(procrastinate|no_motivation|diet|workout|insomnia|cooking|cleaning|laundry|dishes_trash|shopping|sale|stiff|nap|hungry|how_are_you|what_doing|trouble)\\.", null, [2, 0]),
  R("content", "^rules\\.(tea|bath|weekend|holiday|fine|snack|full|lunch|breakfast_skip|coffee_many|scenery|weather_good|haircut|walk|reading|recovered|ramen_want|curry|sushi|noodles|rice_bowl|sweets_want|water_drank|afternoon_sleepy|pet_care|pet)\\.", null, [2, 0]),
  R("dance", "^rules\\.(music|good_mood|game_win)\\.", null, [2, 1]),
  R("determined", "^rules\\.(study|exam|presentation|meeting|coding|creative|workout|work_done|procrastinate|school_done|deadline|commute)\\.", null, [2, 1]),
  R("curious", "^rules\\.(anime_drama|movie|manga_novel|arrived|bought|travel|new_year|scenery|what_doing|clothes|sns|friends|family|game)\\.", null, [2, 0]),
  R("deny", "^rules\\.(work_hate|alcohol|fastfood|diet|procrastinate)\\.", null, [3, 2]),
  R("nod", "^rules\\.(monday|morning_it_is|night_it_is)\\.", null, [3, 2]),
    // ---- farewell
  R("wave", "^farewell", null, [2, 0]),
  R("nod", "^farewell", null, [4, 1]),
  // ---- chip replies by category
  R("bow", "^chip\\.(thanks|sorry)", null, [2, 0]),
  R("nod", "^chip\\.yes", null, [3, 0]),
  R("determined", "^chip\\.yes", null, [3, 1]),
  R("deny", "^chip\\.no$", null, [2, 0]),
  R("deny", "^chip\\.secret$", null, [3, 0]),
  R("nod", "^chip\\.later", null, [2, 0]),
  R("cheer", "^chip\\.done", null, [4, 0]),
  R("smug", "^chip\\.done", null, [4, 1]),
  R("nod", "^chip\\.done", null, [4, 2]),
  R("worried", "^chip\\.(notdone|bad)", null, [3, 0]),
  R("idea", "^chip\\.(notdone|bad)", null, [3, 1]),
  R("content", "^chip\\.good$", null, [2, 0]),
  R("nod", "^chip\\.(have|nothing|little)$", null, [2, 0]),
  R("idea", "^chip\\.(curious|answer)", null, [2, 0]),
  R("curious", "^chip\\.(curious|answer)", null, [4, 2]),
  R("nod", "^chip\\.(answer|react)", null, [4, 1]),
  R("smug", "^chip\\.(react|tease)", null, [3, 0]),
  R("pout", "^chip\\.tease", null, [3, 1]),
  R("worried", "^chip\\.tired", null, [3, 0]),
    R("content", "^chip\\.goodnight", null, [3, 0]),
  R("nod", "^chip\\.neutral", null, [3, 0]),
  // ---- text-driven (initiate / dialogs / leftovers)
  R("shiver", "^(initiate|dialogs)\\.", "寒い|冷え込|体が冷"),
  R("worried", "^(initiate|dialogs)\\.", "体調|不安|心配|体を壊|倒れ|病院", [2, 0]),
  R("worried", "^(initiate|dialogs)\\.", "締め切り|期限が近|間に合"),
  R("cheer", "^(initiate|dialogs)\\.", "おめでとう|達成しました|合格|完了を確認|よくできました|正解です", [2, 0]),
  R("idea", "^(initiate|dialogs|chip)\\.", "正解です|不正解です|おすすめ|提案があ|案を一つ|方法を一つ|手順を一つ|試してください|試す価値|コツ", [2, 0]),
  R("idea", "^(initiate|dialogs)\\.", "ひらめ|思いつ|考えました", [2, 1]),
  R("determined", "^(initiate|dialogs)\\.", "勉強|学習|試験|着手|取り掛か|最初の一歩|始めてください|始めましょう|執筆|原稿", [2, 0]),
  R("stretch", "^(initiate|dialogs)\\.", "伸び|背筋|ストレッチ|立ち上が|体を動か"),
  R("content", "^(initiate|dialogs)\\.", "お茶|入浴|休日|休息|週末|ゆっくり|のんびり|静かな時間", [2, 0], "relax idle fond"),
  R("dance", "^(initiate|dialogs)\\.", "音楽を|曲を|歌", [3, 0]),
  R("curious", "^(initiate|dialogs)\\.", "気になります|興味があります|知りたい|どんな本|聞かせてください", [2, 0]),
  R("wave", "^(initiate|dialogs)\\.", "^(?:{[a-z_]+})?(?:おはようございます|こんにちは|こんばんは|行ってらっしゃい|おかえりなさい|いってらっしゃい)", [2, 0]),
  R("bow", "^(initiate|dialogs)\\.", "ありがとうございます|感謝します|失礼しました|申し訳", [1, 0]),
  R("nod", "^(initiate|dialogs)\\.", "^(?:承知しました|了解です|その通り|結構です|その方針で|それで構いません|良い判断|適切です|妥当です)", [2, 0]),
  R("deny", "^(initiate|dialogs)\\.", "^(?:いいえ|違います|それは違|断る|強制はしません|受理しません|却下)", [1, 0]),
  R("smug", "^(initiate|dialogs)\\.", "私の見立て|予想通り|想定通り|想定内|当然です|言った通り|得意です", [1, 0]),
  R("blank", "^(initiate|dialogs)\\.", "理解できません|意味が不明|質問の意味|定義されていません|……何ですか|……何を、ですか"),
  R("pout", "^(initiate|dialogs)\\.", "不満|むくれ|受理しません|聞こえていました|不服", [2, 0]),
  R("teary", "^(initiate|dialogs|chip)\\.", "つらい|泣|涙|落ち込|悲し", [2, 0]),
  R("dizzy", "^(initiate|dialogs)\\.", "目が回|くらくら|回って", null),
];
function retag(data) {
  // walk
  const items = [];
  const walk = (o, path) => {
    if (Array.isArray(o)) { o.forEach((x, i) => walk(x, path)); return; }
    if (!o || typeof o !== "object") return;
    if (typeof o.emo === "string" && typeof o.text === "string") items.push([path, o]);
    for (const k of Object.keys(o)) {
      if (["slots", "chip.categories", "quick", "chips"].includes(k)) continue;
      if (k === "emo" || k === "text") continue;
      const nxt = path ? path + "." + k : k;
      walk(o[k], nxt);
    }
  };
  const named = (arr, base) => arr.forEach(x => walk(x, base + "." + (x.id || "")));
  named(data.initiate, "initiate");
  data.rules.forEach(r => r.replies.forEach(x => items.push(["rules." + r.id + ".", x])));
  data.farewell.forEach(x => items.push(["farewell", x]));
  Object.entries(data.chip.replies).forEach(([c, a]) => a.forEach(x => items.push(["chip." + c, x])));
  data.dialogs.forEach(dg => Object.entries(dg.nodes).forEach(([k, n]) => items.push(["dialogs." + dg.id + "." + k, n])));
  for (const k in data.touch) for (const p in data.touch[k]) data.touch[k][p].forEach(x => items.push([`touch.${k}.${p}`, x]));
  for (const a of ["tea", "snack", "play", "music", "bubble", "nap"]) for (const ph of ["start", "end"]) for (const lv in data.actions[a][ph]) data.actions[a][ph][lv].forEach(x => items.push([`actions.${a}.${ph}.${lv}`, x]));
  for (const lv in data.actions.levelup) data.actions.levelup[lv].forEach(x => items.push(["actions.levelup." + lv, x]));
  data.actions.leveldown.forEach(x => items.push(["actions.leveldown", x]));
  for (const lv in data.actions.greet) data.actions.greet[lv].forEach(x => items.push(["actions.greet." + lv, x]));
  data.actions.limit.forEach(x => items.push(["actions.limit", x]));
  for (const k in data.agenda) data.agenda[k].forEach(x => items.push(["agenda." + k, x]));
  for (const [path, o] of items) {
    if (KEEP.has(o.emo) || NEW.includes(o.emo)) continue;
    const h = hash(o.text);
    for (const [e, pr, tr, mod, from] of RULES) {
      if (!pr.test(path)) continue;
      if (tr && !tr.test(o.text)) continue;
      if (mod && h % mod[0] !== mod[1]) continue;
      if (from && !from.has(o.emo)) continue;
      o.emo = e; break;
    }
  }
  // level-4 deflection lines: wink (at most 3)
  const w = items.filter(([p, o]) => /^actions\.(greet|levelup)\.4|^touch\.pet(_long)?\./.test(p) && !NEW.includes(o.emo) && !KEEP.has(o.emo) && (o.minLevel >= 3 || /^actions\.greet\.4/.test(p)))
    .sort((a, b) => hash(a[1].text) - hash(b[1].text)).slice(0, 3);
  w.forEach(([, o]) => { o.emo = "wink"; });
  return items.length;
}
module.exports = { retag, NEW };
