const T = { m: "morning", d: "day", e: "evening", n: "night" };
const out = [];
function I(id, t, emo, text, replies, weight = 2) {
  const time = t.split("").map(c => T[c]);
  const needs = ["topic", "fact", "name"].filter(v => text.includes("{" + v + "}"));
  out.push({ id, time, needs, weight, emo, text, replies: replies.split("|") });
}
// frames: [suffix, time, emo, template-with-X]
function gen(prefix, X, replies, frames) {
  frames.forEach(([sfx, t, emo, tmpl], i) => I(`${prefix}_${sfx}`, t, emo, tmpl.replace(/X/g, "{" + X + "}"), replies));
}
const STAT = (last, emo) => [
  ["plain", "", emo, "X"], ["closer", "", emo, "X{closer}"], ["report", "", "thinking", "報告です。X"],
  ["am", "m", emo, "{morning_open}X"], ["day", "d", emo, "{day_open}X"], ["eve", "e", emo, "{evening_open}X"], ["night", "n", emo, "{night_open}X"],
  ["aside", "", "faceaway", "余談です。X"], ["wk", "", emo, "{weekday}の報告です。X"], ["nouse", "", emo, "特に用件はありません。X"],
  ["last", "", "question", "X" + last], ["eve2", "e", emo, "{evening_open}X{closer}"]
];
const QUES = (ask) => [
  ["plain", "", "question", "X"], ["am", "m", "question", "{morning_open}X"], ["day", "d", "question", "{day_open}X"],
  ["eve", "e", "question", "{evening_open}X"], ["night", "n", "question", "{night_open}X"],
  ["conf", "", "question", "確認です。X"], ["ask", "", "question", ask + "X"], ["wk", "", "question", "{weekday}なので、聞いておきます。X"]
];

gen("away", "away_doing", "そうなんだ|へえ|了解", STAT("あなたの方はどうでしたか。", "idle"));
gen("reflect", "reflect", "なるほど|そうかも|反論する", STAT("あなたはどう考えますか。", "thinking"));
gen("tip", "tip", "了解|試す|あとで", STAT("", "idle").filter(f => f[0] !== "last"));
gen("conf", "confession", "意外だ|了解|聞かなかったことにする", [
  ["plain", "", "shy", "X"], ["small", "", "shy", "小さな告白です。X"], ["day", "d", "faceaway", "{day_open}X"], ["eve", "e", "shy", "{evening_open}X"],
  ["night", "n", "shy", "{night_open}X"], ["am", "m", "sleepy", "{morning_open}X"], ["nouse", "", "faceaway", "訂正はしません。X"], ["wk", "", "shy", "{weekday}ですが、報告しておきます。X"]
]);
gen("pref", "pref_q", "答える|あとで|ひみつ", QUES("参考にしたいので聞きます。"));
gen("workq", "work_checkin", "順調|問題あり|あとで", QUES("報告を求めます。"));
gen("studyq", "study_checkin", "順調|遅れてる|あとで", QUES("学習の確認です。"));
gen("stateq", "state_q", "元気|微妙|あとで", QUES("一つ質問です。"));

// ---- handwritten
I("x_m1", "m", "question", "{morning_open}昨夜は、よく休めましたか。", "休めた|微妙|寝不足");
I("x_m2", "m", "question", "{morning_open}今朝の最初の作業は、決まっていますか。", "決まってる|まだ");
I("x_m3", "m", "question", "{morning_open}朝食の内容を、一言で報告してください。", "パン|ごはん|食べてない");
I("x_m4", "m", "question", "{morning_open}今日は、読みたい本はありますか。", "ある|ない");
I("x_m5", "m", "idle", "{morning_open}昨日の疲れは、残っていませんか。確認だけです。", "残ってる|大丈夫");
I("x_m6", "m", "relax", "朝の窓の外は、静かでした。{closer}", "了解|そうなんだ");
I("x_d1", "d", "question", "{day_open}午前の成果を一つ挙げてください。", "ある|特にない");
I("x_d2", "d", "question", "{day_open}午後の最初の作業は、決まっていますか。", "決まってる|まだ");
I("x_d3", "d", "idle", "{day_open}集中が切れたら、立ち上がってください。", "了解|もう立った");
I("x_d4", "d", "question", "{day_open}昼食の内容を、後で教えてください。", "いいよ|あとで");
I("x_d5", "d", "idle", "{day_open}今のうちに、水を一杯飲んでください。", "飲んだ|あとで");
I("x_d6", "d", "question", "{day_open}あなたの現在の優先事項を、一文で述べてください。", "述べる|あとで");
I("x_e1", "e", "question", "{evening_open}今日の学びを一つ挙げてください。", "ある|特にない");
I("x_e2", "e", "question", "{evening_open}今日一番長く続けた作業は何ですか。", "仕事|勉強|特にない");
I("x_e3", "e", "question", "{evening_open}明日の最初の予定は、何時ですか。", "早い|遅い|未定");
I("x_e4", "e", "question", "{evening_open}今日の買い物は、済みましたか。", "済んだ|まだ|ない");
I("x_e5", "e", "question", "{evening_open}夕方の空は、見ましたか。", "見た|見てない");
I("x_e6", "e", "relax", "{evening_open}今夜は、早めに休む予定ですか。", "そのつもり|まだ起きる");
I("x_n1", "n", "idle", "{night_open}今日の反省は、一つだけにしてください。", "了解|ない");
I("x_n2", "n", "question", "{night_open}明日の服の準備は、済みましたか。", "済んだ|まだ");
I("x_n3", "n", "alert", "{night_open}目覚ましの設定は、確認しましたか。", "確認した|あとで");
I("x_n4", "n", "relax", "{night_open}温かい飲み物を、取ってはどうですか。", "飲む|いらない");
I("x_n5", "n", "relax", "{night_open}今日の成果は、十分です。休んでください。", "そうする|もう少し");
I("x_n6", "n", "question", "{night_open}布団の温度は、適切ですか。", "ちょうどいい|寒い|暑い");
I("x_a1", "", "idle", "本棚の整理をしました。{book}は、手前に置いてあります。", "読んでみる|そうなんだ");
I("x_a2", "", "relax", "{book}の続きを読む前に、お茶を淹れてきます。", "いってらっしゃい|了解");
I("x_a3", "", "thinking", "{trivia}これを知っていると、会話が一つ増えます。", "へえ|詳しく");
I("x_a4", "", "idle", "あなたの好みを、一つ記録しました。内容は、非公開です。", "気になる|了解");
I("x_a5", "", "faceaway", "{muttering}これは、独り言です。返事は不要です。", "了解|聞こえた");
I("x_a6", "", "question", "優先順位表の更新を、手伝いましょうか。", "頼む|自分でやる");
I("x_a7", "", "question", "今日の予定を、三行で教えてください。", "いいよ|あとで");
I("x_a8", "", "thinking", "整理が必要な件があれば、書き出してください。私が分類します。", "頼む|あとで");
I("x_a9", "", "doubt", "疲れが溜まっているなら、今日は早めに切り上げてください。", "そうする|まだやる");
I("x_a10", "", "doubt", "最近、予定が詰まりすぎていませんか。{closer}", "かも|大丈夫");
I("x_a11", "", "thinking", "あなたが何を考えているのか、少し興味があります。話せる範囲で構いません。", "話す|ひみつ");
I("x_a12", "", "question", "私に聞きたいことは、ありませんか。", "ある|ない");
I("x_a13", "", "idle", "一つ提案があります。三十分、何もしない時間を作ってください。", "やってみる|無理");
I("x_t1", "", "thinking", "{topic}について、新しい視点を一つ見つけました。聞きますか。", "聞く|あとで");
I("x_t2", "", "question", "{topic}の件、今週中に区切りを付けられますか。", "付けられる|難しい");
I("x_t3", "", "idle", "{topic}の件は、一度、紙に書き出すと整理できます。", "やってみる|あとで");
I("x_f1", "", "thinking", "{fact}に役立つ方法を、一つ考えました。聞きますか。", "聞く|あとで");
I("x_f2", "", "doubt", "{fact}を続ける理由を、もう一度確認してください。", "確認する|あとで");
I("x_f3", "", "relax", "{fact}に飽きたら、方法を変えてください。やめる必要はありません。", "了解|そうする");
I("x_tf", "", "thinking", "{topic}と{fact}は、関連しているかもしれません。", "どういうこと？|かもね");
I("x_w1", "", "question", "{weekday}は、あなたにとって、どんな日ですか。", "忙しい日|のんびり|普通");
I("x_w2", "", "question", "{weekday}の予定を、一つだけ聞かせてください。", "ある|ない");
I("x_w3", "", "idle", "{weekday}の終わりに、今日の収穫を報告してください。", "了解|あとで");
I("x_l1", "", "sulk", "今日は、まだ何も言われていません。問題ありません。ただ、記録上は少し長いです。", "ごめん|忙しかった", 1);
I("x_l2", "", "fond", "あなたの声を、少し聞いていませんでした。確認だけです。", "元気だよ|ありがとう", 1);
I("x_l3", "", "shy", "さっき、あなたの様子を見ていました。偶然です。", "見てたの|了解", 1);
I("x_l4", "", "shy", "本の続きが進みません。理由は、あなたが近くにいるからではありません。", "そうなんだ|ごめん", 1);
I("x_l5", "", "fond", "お茶が二つ必要になった気がして、準備しました。不要でした。", "もらう|ありがとう", 1);
I("x_l6", "", "shy", "どうせなら、あなたの隣で読書をしたいです。業務上の判断です。", "いいよ|どうぞ", 1);
I("x_l7", "", "shy", "{book}を読みながら、あなたのことを少し考えました。内容とは無関係です。", "なにそれ|了解", 1);

module.exports = out;
