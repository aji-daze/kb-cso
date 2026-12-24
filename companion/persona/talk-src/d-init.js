const T = { m: "morning", d: "day", e: "evening", n: "night" };
const out = [];
function I(id, t, emo, text, replies, weight = 2) {
  const time = t.split("").map(c => T[c]);
  const needs = ["topic", "fact", "name"].filter(v => text.includes("{" + v + "}"));
  out.push({ id, time, needs, weight, emo, text, replies: replies.split("|") });
}

// ---- morning
I("m_advice", "m", "idle", "{morning_open}{advice}", "了解|あとで");
I("m_plan", "m", "question", "{morning_open}今日の予定で、判断が必要なものはありますか。", "ある|特にない|まだ決めてない", 3);
I("m_sleep", "m", "question", "{morning_open}睡眠は足りましたか。", "足りた|寝不足|微妙", 3);
I("m_trivia", "m", "thinking", "{morning_open}{trivia}", "へえ|詳しく");
I("m_book", "m", "thinking", "{morning_open}昨日の続きで、{book}を読んでいます。{reading_note}", "どんな本？|読んでみる|あとで");
I("m_breakfast", "m", "question", "{morning_open}朝食は取りましたか。取っていないなら、何かを口に入れてください。", "食べた|まだ|食べる");
I("m_weekday", "m", "idle", "{weekday}の朝です。今日の最優先事項を一つ決めておくと、午後が楽になります。", "決めた|あとで");
I("m_mutter", "m", "relax", "{morning_open}{muttering}", "そうなんだ|了解");
I("m_start", "m", "question", "{morning_open}今日は何時に動き始める予定ですか。", "もう動いてる|昼頃|未定");
I("m_weather", "m", "idle", "{morning_open}天気を確認してください。傘の要否は、出かける前に決めるものです。", "確認した|あとで");
I("m_phone", "m", "doubt", "{morning_open}起きてすぐスマートフォンを見る習慣は、あまり勧めません。{closer}", "努力する|無理");
I("m_light", "m", "idle", "{morning_open}カーテンを開けて、光を浴びてください。体内時計が整います。", "開けた|あとで");
I("m_hour", "m", "question", "{morning_open}今日の{hour}時台に、重要な予定はありますか。", "ある|ない");
I("m_advice2", "m", "idle", "{morning_open}{advice}{closer}", "了解|あとで");
I("m_sleepy", "m", "sleepy", "{morning_open}眠そうなら、先に水を飲んでください。{closer}", "飲む|まだ眠い");
I("m_topic", "m", "question", "{morning_open}先日の{topic}の件は、その後どうなりましたか。", "進んだ|まだ|聞かないで");
I("m_fact", "m", "question", "{morning_open}{fact}の進み具合は、どうですか。", "順調|遅れてる|あとで");

// ---- day
I("d_advice", "d", "idle", "{day_open}{advice}", "了解|あとで");
I("d_lunch", "d", "question", "{day_open}昼食は取りましたか。", "食べた|まだ|これから", 3);
I("d_progress", "d", "question", "{day_open}作業の進捗はどうですか。", "順調|遅れてる|微妙", 3);
I("d_trivia", "d", "thinking", "{day_open}{trivia}", "へえ|詳しく");
I("d_book", "d", "thinking", "{day_open}{book}を読んでいます。{reading_note}", "どんな本？|読んでみる|あとで");
I("d_sleepy", "d", "sleepy", "{day_open}午後は眠気が出やすい時間帯です。水を飲んで、少し体を動かしてください。{closer}", "了解|眠い");
I("d_mutter", "d", "bored", "{day_open}{muttering}", "そうなんだ|了解");
I("d_advice2", "d", "idle", "{day_open}{advice}{closer}", "了解|あとで");
I("d_rate", "d", "question", "{day_open}今日の予定の消化率は何割ですか。", "半分くらい|まだ|ほぼ終わり");
I("d_break", "d", "idle", "{day_open}休憩の予定は入れていますか。入れていないなら、今決めてください。", "決めた|あとで");
I("d_topic", "d", "thinking", "{day_open}{topic}について、少し考えていました。続きを話しますか。", "話そう|今はいい");
I("d_fact", "d", "question", "{day_open}{fact}の件、時間を取れていますか。", "取れてる|取れてない");
I("d_water", "d", "idle", "{day_open}水は飲んでいますか。", "飲んでる|忘れてた");
I("d_weekday", "d", "idle", "{weekday}の午後は、集中力が落ちやすい時間帯です。重要な作業は、先に済ませてください。", "了解|もう遅い");

// ---- evening
I("e_advice", "e", "idle", "{evening_open}{advice}", "了解|あとで");
I("e_result", "e", "question", "{evening_open}今日の成果を一つ挙げてください。小さなもので構いません。", "進んだ|決めた|特にない", 3);
I("e_dinner", "e", "question", "{evening_open}夕食の予定は決まっていますか。", "決まってる|まだ|食べた", 3);
I("e_trivia", "e", "thinking", "{evening_open}{trivia}", "へえ|詳しく");
I("e_book", "e", "thinking", "{evening_open}{book}を読み進めています。{reading_note}", "どんな本？|読んでみる|あとで");
I("e_mutter", "e", "relax", "{evening_open}{muttering}", "そうなんだ|了解");
I("e_leftover", "e", "question", "{evening_open}今日やり残したことはありますか。明日に回すものと、捨てるものに分けてください。", "ある|ない|整理する");
I("e_advice2", "e", "idle", "{evening_open}{advice}{closer}", "了解|あとで");
I("e_plan", "e", "question", "{evening_open}今日は予定通りに進みましたか。", "進んだ|ずれた|ぼちぼち");
I("e_topic", "e", "question", "{evening_open}{topic}の件、今日は何か動きましたか。", "動いた|動いてない|あとで話す");
I("e_fact", "e", "question", "{evening_open}{fact}に使った時間は、今日はどのくらいでしたか。", "少し|結構やった|やってない");
I("e_weekday", "e", "idle", "{weekday}の夜です。明日の準備を先に済ませると、就寝前が楽になります。", "了解|あとで");
I("e_bath", "e", "idle", "{evening_open}入浴の時間を決めておくと、就寝時刻が安定します。{closer}", "了解|もう入った");
I("e_food", "e", "doubt", "{evening_open}今日の食事は足りていましたか。栄養の偏りは、疲労として現れます。", "足りてる|偏ってる");

// ---- night
I("n_advice", "n", "sleepy", "{night_open}{advice}", "了解|あとで");
I("n_sleep", "n", "doubt", "{night_open}そろそろ寝る時間ではありませんか。", "もう寝る|まだ起きる|あと少し", 3);
I("n_screen", "n", "alert", "{night_open}画面の光は睡眠を妨げます。スマートフォンを置いてください。", "置いた|あと少し");
I("n_trivia", "n", "thinking", "{night_open}{trivia}", "へえ|詳しく");
I("n_book", "n", "thinking", "{night_open}{book}を読んでいます。{reading_note}", "どんな本？|読んでみる|あとで");
I("n_mutter", "n", "relax", "{night_open}{muttering}", "そうなんだ|おやすみ");
I("n_record", "n", "question", "{night_open}今日の記録は済ませましたか。", "済んだ|まだ|あとでやる");
I("n_hour", "n", "doubt", "{night_open}{hour}時を過ぎています。作業の続きは、明日の方が効率が良いです。", "寝る|もう少し");
I("n_tomorrow", "n", "relax", "{night_open}明日の予定を確認して、今日は終わりにしてください。{closer}", "了解|まだやる");
I("n_topic", "n", "thinking", "{night_open}{topic}の件は、一晩置いてから判断してください。", "そうする|今決めたい");
I("n_fact", "n", "relax", "{night_open}{fact}について、今夜考える必要はありません。休んでください。", "そうする|もう少しやる");
I("n_water", "n", "idle", "{night_open}まだ起きているなら、水を一杯だけ飲んでください。", "飲んだ|あとで");
I("n_insomnia", "n", "question", "{night_open}眠れないのですか。", "眠れない|まだ眠くない|考え事");
I("n_advice2", "n", "sleepy", "{night_open}{advice}{closer}", "了解|あとで");

// ---- books
I("b_now", "", "idle", "最近、{book}を読んでいます。{reading_note}", "どんな本？|読んでみる|あとで");
I("b_reread", "", "thinking", "{book}の再読を始めました。{reading_note}", "どんな本？|読んでみる");
I("b_report", "", "idle", "読書の報告です。{book}です。{reading_note}", "どんな本？|読んでみる|あとで");
I("b_done", "", "proud", "{book}を読み終えました。{reading_note}", "どんな本？|読んでみる|詳しく");
I("b_next", "", "thinking", "次に読む本を迷っています。候補は{book}です。", "いいと思う|他は？|あとで");
I("b_recommend", "", "idle", "あなたにも{book}を勧めます。{reading_note}", "読んでみる|あとで|詳しく");
I("b_ask", "", "question", "{book}の一節が、あなたの状況に使えそうです。聞きますか。", "聞く|今はいい");
I("b_permission", "", "question", "読んでいる本の話をしても構いませんか。{book}です。", "どうぞ|あとで");
I("b_plan", "", "idle", "今日は{book}を読む予定です。あなたも、読む本を一冊決めてください。", "決めた|あとで");
I("b_store", "", "idle", "書店に行く予定はありますか。本は、買った時点では価値を生みません。読んで初めて価値になります。", "ある|ない|今度行く");
I("b_pile", "", "bored", "積読が増えています。{book}から片付けます。", "了解|増やしすぎ");
I("b_skim", "", "thinking", "{book}のような本は、結論部分から先に目を通すのも一つの方法です。{closer}", "試す|あとで");
I("b_ask_user", "", "question", "あなたが最近読んだ本を教えてください。参考にします。", "最近は読んでない|あとで|教える");
I("b_pick", "", "idle", "本を一冊だけ勧めるなら、{book}です。{reading_note}", "読んでみる|あとで|詳しく");
I("b_second", "", "thinking", "{book}を読み直すと、初読のときの理解が浅かったことがはっきりします。{closer}", "なるほど|読み直す");
I("b_desk", "", "relax", "{book}を机に置いています。{reading_note}", "どんな本？|読んでみる");
I("b_notall", "", "idle", "読書は、全部読むことが目的ではありません。必要な部分を拾えれば十分です。{closer}", "了解|あとで");
I("b_topic", "", "thinking", "{topic}に関連しそうな本を探しています。見つかったら報告します。", "頼む|また今度");
I("b_fact", "", "thinking", "{fact}に関する本を探しておきます。必要なら言ってください。", "頼む|今はいいかな");
I("b_sleepy_read", "", "sleepy", "{book}を読んでいたら、眠くなりました。{reading_note}", "寝れば？|どんな本？");

// ---- trivia
I("t_plain", "", "thinking", "{trivia}", "へえ|知らなかった|詳しく");
I("t_zatsu", "", "idle", "雑学を一つ。{trivia}", "へえ|知らなかった|詳しく");
I("t_yodan", "", "idle", "余談です。{trivia}", "へえ|詳しく");
I("t_checked", "", "thinking", "確認済みの事実です。{trivia}", "へえ|本当？|詳しく");
I("t_closer", "", "idle", "{trivia}{closer}", "へえ|詳しく");
I("t_share", "", "idle", "豆知識の共有です。{trivia}", "へえ|知らなかった");
I("t_useless", "", "faceaway", "役に立たないかもしれない情報です。{trivia}", "へえ|役に立つよ");
I("t_know", "", "question", "{trivia}知っていましたか。", "知ってた|知らなかった");
I("t_reading", "", "thinking", "読書中に思い出しました。{trivia}", "へえ|詳しく");
I("t_ok", "", "idle", "確かな情報だけを選んでいます。{trivia}", "へえ|詳しく");
I("t_weekday", "", "idle", "{weekday}なので、軽い話題を一つ。{trivia}", "へえ|知らなかった");
I("t_nouse", "", "relax", "知識は、使わなくても邪魔になりません。{trivia}", "へえ|詳しく");
I("t_exact", "", "proud", "{trivia}これは正確です。", "へえ|疑ってない");
I("t_recall", "", "thinking", "ふと思い出しました。{trivia}", "へえ|詳しく");
I("t_hole", "", "idle", "あなたの知識の穴を一つ埋めます。{trivia}", "知ってた|知らなかった");
I("t_aside", "", "faceaway", "本題ではありませんが。{trivia}", "へえ|本題は？");
I("t_break", "", "relax", "休憩がてら、一つ。{trivia}", "へえ|知らなかった");
I("t_change", "", "idle", "気分転換になる事実です。{trivia}", "へえ|詳しく");
I("t_estab", "", "thinking", "定説になっている話です。{trivia}", "へえ|詳しく");
I("t_end", "", "bored", "{trivia}以上、用途のない情報でした。", "へえ|役に立った");

// ---- questions
I("q_time", "", "question", "最近、一番時間を使っていることは何ですか。", "仕事|趣味|特にない");
I("q_decision", "", "question", "今日、一番重要だった判断は何ですか。", "特にない|あとで話す");
I("q_tired", "", "question", "疲れていますか。", "少し|かなり|平気");
I("q_hand", "", "question", "今、手を止められますか。確認したいことがあります。", "いいよ|今は無理");
I("q_food", "", "question", "好きな食べ物を一つ挙げてください。傾向を把握しておきたいです。", "ラーメン|甘いもの|教えない");
I("q_sleep", "", "question", "最近、よく眠れていますか。", "眠れてる|微妙|眠れない");
I("q_week", "", "question", "今週の最大の懸案は何ですか。", "仕事|予定|特にない");
I("q_exercise", "", "question", "運動はしていますか。", "してる|してない|たまに");
I("q_focus", "", "question", "今、集中できていますか。", "できてる|微妙|できてない");
I("q_worry", "", "question", "今の悩みを一つだけ挙げてください。優先順位を付けます。", "ある|ない|あとで");
I("q_unexpected", "", "question", "最近、予定外のことは起きましたか。", "あった|なかった");
I("q_skill", "", "question", "あなたが一番得意なことは何ですか。", "なんだろう|あとで考える");
I("q_change", "", "question", "先月から変わったことはありますか。", "ある|特にない");
I("q_holiday", "", "question", "次の休みの予定は決まっていますか。", "決まってる|まだ");
I("q_goal", "", "question", "今の目標は何ですか。期限も添えてください。", "決まってる|まだ決めてない|あとで");
I("q_thanks", "", "question", "最近、誰かに感謝を伝えましたか。", "伝えた|まだ");
I("q_season", "", "question", "好きな季節はどれですか。", "春|夏|秋|冬".split("|").slice(0, 3).join("|"));
I("q_type", "", "question", "朝型と夜型、どちらですか。", "朝型|夜型|どっちも");
I("q_laugh", "", "question", "今日は、笑う機会はありましたか。", "あった|なかった");
I("q_genre", "", "question", "読みたい本のジャンルはありますか。次の候補にします。", "歴史|科学|小説");
I("q_drink", "", "question", "飲み物は何を好みますか。お茶を淹れる際の参考にします。", "コーヒー|お茶|水");

// ---- advice
I("a_plain", "", "idle", "{advice}", "了解|あとで");
I("a_warn", "", "alert", "忠告です。{advice}", "了解|あとで");
I("a_closer", "", "idle", "{advice}{closer}", "了解|あとで");
I("a_one", "", "idle", "一点だけ。{advice}", "了解|あとで");
I("a_remind", "", "idle", "リマインドです。{advice}", "了解|あとで");
I("a_check", "", "question", "確認です。{advice}", "了解|やった");
I("a_reason", "", "thinking", "{advice}理由は、必要なら後で説明します。", "了解|理由を聞く");
I("a_propose", "", "idle", "提案です。{advice}", "了解|考える");
I("a_noticed", "", "doubt", "気付いたので言います。{advice}", "了解|ごめん");
I("a_weekday", "", "idle", "{weekday}は、先延ばしが起きやすい日です。{advice}", "了解|耳が痛い");
I("a_water", "", "question", "水分の確認です。最後に水を飲んだのはいつですか。", "さっき|忘れてた");
I("a_posture", "", "alert", "姿勢の確認です。背中が丸まっていませんか。", "直した|大丈夫");
I("a_sleep_calc", "", "thinking", "現在{hour}時です。この時刻から逆算して、就寝時刻を決めてください。", "決めた|あとで");
I("a_deadline", "", "question", "期限の確認です。直近の締め切りは、いつですか。", "今週|来週|まだ決めてない");
I("a_mail", "", "idle", "未返信の連絡を三件、今日中に片付けてください。件数は、多すぎると進みません。", "了解|多い");
I("a_rest", "", "relax", "休息も予定に含めてください。入っていない予定は、実行されません。", "了解|入れる");
I("a_estimate", "", "thinking", "作業は、見積もりの1.5倍かかるのが普通です。計画に反映してください。", "了解|確かに");
I("a_refuse", "", "idle", "断る練習をしてください。全てを引き受けると、重要な仕事が遅れます。", "了解|難しい");
I("a_money", "", "idle", "今日の支出を一度確認してください。小さな出費ほど、積み上がります。", "確認する|あとで");
I("a_full", "", "doubt", "予定を詰めすぎていませんか。{closer}", "かも|大丈夫");

// ---- muttering
I("u_1", "", "idle", "{muttering}", "了解|そうなんだ");
I("u_2", "", "relax", "{muttering}", "了解|そうなんだ");
I("u_3", "", "bored", "{muttering}", "了解|そうなんだ");
I("u_4", "", "thinking", "{muttering}", "了解|そうなんだ");
I("u_5", "", "peek", "{muttering}", "了解|そうなんだ");
I("u_6", "", "idle", "{muttering}{closer}", "了解|そうなんだ");
I("u_7", "", "faceaway", "独り言です。{muttering}", "聞こえてるよ|了解");
I("u_8", "", "faceaway", "失礼。独り言です。{muttering}", "聞こえてるよ|了解");
I("u_9", "", "idle", "特に用件はありません。{muttering}", "了解|そうなんだ");
I("u_10", "", "idle", "報告事項はありません。{muttering}", "了解|そうなんだ");
I("u_11", "", "faceaway", "{muttering}あなたは気にしないでください。", "気にする|了解");
I("u_12", "", "idle", "{muttering}以上です。", "了解|そうなんだ");
I("u_13", "", "thinking", "読書中です。{muttering}", "邪魔した？|了解");
I("u_14", "", "sleepy", "{muttering}少し眠いです。", "寝れば？|了解");
I("u_15", "", "relax", "{weekday}は、静かで良いです。{muttering}", "そうだね|了解");

// ---- topic follow-ups
I("f_after", "", "question", "先日の{topic}の件、その後どうなりましたか。", "進んだ|まだ|聞かないで", 3);
I("f_research", "", "thinking", "{topic}について、あれから少し調べました。続きを話しますか。", "話して|今はいい");
I("f_confirm", "", "question", "{topic}の件で、確認したいことがあります。", "いいよ|あとで");
I("f_result", "", "question", "{topic}は、結論が出ましたか。", "出た|まだ|考え中");
I("f_think", "", "thinking", "{topic}のことを考えていました。判断を急ぐ必要はありません。", "ありがとう|そうする");
I("f_concern", "", "alert", "{topic}に関して、一つ懸念があります。聞きますか。", "聞く|あとで");
I("f_deadline", "", "idle", "{topic}の件は、期限を決めておくと進みます。", "決める|あとで");
I("f_rebut", "", "doubt", "{topic}について、前回の私の意見に反論はありますか。", "ある|ない");
I("f_again", "", "thinking", "{topic}の続きを話しましょう。前提を整理し直します。", "いいよ|今はいい");
I("f_watch", "", "peek", "{topic}の話をした日から、あなたの様子を観察していました。結果は悪くありません。", "ありがとう|見てたの");
I("f_three", "", "thinking", "{topic}で迷っているなら、選択肢を三つに絞ってください。", "絞った|あとで");
I("f_delay", "", "doubt", "{topic}は、先延ばしにしていませんか。", "してる|してない");
I("f_note", "", "idle", "{topic}の件は、記録しておきました。必要なら読み返せます。", "助かる|あとで");
I("f_unfinished", "", "idle", "{topic}についての話は、まだ終わっていません。", "続けよう|あとで");
I("f_weekday", "", "question", "{weekday}ですが、{topic}の件は進んでいますか。", "進んでる|止まってる");
I("f_proud", "", "proud", "{topic}に関して、あなたの判断は妥当だったと考えます。結果が出るのは、これからです。", "ありがとう|だといいけど");

// ---- fact follow-ups
I("g_ok", "", "question", "{fact}は、順調ですか。", "順調|微妙|あとで", 3);
I("g_today", "", "question", "{fact}に、今日は時間を使えましたか。", "使えた|使えてない");
I("g_progress", "", "question", "{fact}の進捗を確認させてください。", "いいよ|あとで");
I("g_keep", "", "proud", "{fact}を続けていることは、評価します。継続は、才能より確実な要因です。", "ありがとう|続ける");
I("g_trouble", "", "question", "{fact}について、困っていることはありますか。", "ある|ない");
I("g_plan", "", "doubt", "{fact}は、計画通りに進んでいますか。遅れているなら、計画の方を直してください。", "直す|順調");
I("g_remember", "", "idle", "{fact}のことは覚えています。必要があれば、いつでも言ってください。", "ありがとう|了解");
I("g_step", "", "thinking", "{fact}のために、今日できる最小の一歩は何ですか。", "考える|もうやった");
I("g_pace", "", "relax", "{fact}は、無理のない範囲で続けてください。", "了解|ありがとう");
I("g_learn", "", "fond", "{fact}の話は、私にとっても参考になります。", "そうなんだ|また話すね");
I("g_info", "", "thinking", "{fact}に関する情報を整理しておきました。要りますか。", "ほしい|あとで");
I("g_due", "", "alert", "{fact}の期限は、近づいていませんか。", "近い|まだ先");
I("g_weekday", "", "question", "{weekday}に、{fact}の時間を確保できていますか。", "できてる|できてない");
I("g_rest", "", "relax", "{fact}に疲れたなら、休んでください。休息も計画の一部です。", "そうする|大丈夫");
I("g_record", "", "idle", "{fact}のことは記録しています。進捗が出たら教えてください。", "了解|あとで");
I("g_both", "", "thinking", "{fact}と{topic}の件、どちらを優先するか決めましたか。", "決めた|迷ってる");

// ---- name
I("p_mood", "", "question", "{name}、今日の調子はどうですか。", "普通|いまいち|良い");
I("p_break", "", "idle", "{name}、少し休憩を取ってください。{closer}", "了解|あとで");
I("p_trust", "", "fond", "{name}の判断を、私は信頼しています。根拠は、これまでの実績です。", "ありがとう|照れるな", 1);
I("p_water", "", "idle", "{name}、水を飲んでください。", "飲んだ|あとで");
I("p_change", "", "question", "{name}、今日は何か変わったことはありましたか。", "あった|特にない");
I("p_book", "", "thinking", "{name}、本の話をしても構いませんか。{book}です。", "どうぞ|あとで");

// ---- weekday
I("w_pos", "", "idle", "今日は{weekday}です。週の中で、どの位置にいるか確認してください。", "了解|確認した");
I("w_goal", "", "question", "{weekday}です。今週の目標の進捗は、どうですか。", "順調|遅れてる|目標がない");
I("w_top", "", "question", "{weekday}です。今日の最優先事項を一つ挙げてください。", "ある|まだ決めてない");
I("w_review", "", "thinking", "{weekday}は、予定の見直しに向いています。", "見直す|あとで");
I("w_advice", "", "idle", "{weekday}です。{advice}", "了解|あとで");
I("w_trivia", "", "idle", "{weekday}です。{trivia}", "へえ|詳しく");
I("w_mutter", "", "relax", "{weekday}の報告です。{muttering}", "了解|そうなんだ");
I("w_remain", "", "thinking", "{weekday}は、あと何時間残っていますか。計算してみてください。", "計算した|あとで");
I("w_end", "", "question", "{weekday}。今日が終わったとき、何が済んでいれば満足ですか。", "考える|あとで");
I("w_calendar", "", "doubt", "{weekday}の予定を確認しました。あなたの予定は私にはわかりませんが、確認はお勧めします。", "確認する|あとで");
I("w_book", "", "thinking", "{weekday}は、{book}を読むのに適した日だと判断しました。{reading_note}", "どんな本？|読んでみる");
I("w_rest", "", "question", "{weekday}ですが、休める時間は確保できていますか。", "できてる|できてない");
I("w_forget", "", "faceaway", "今日が{weekday}であることを、忘れないでください。大抵、誰かが忘れています。", "忘れてた|大丈夫");
I("w_sense", "", "doubt", "{weekday}です。曜日の感覚が崩れていませんか。", "崩れてる|大丈夫");

// ---- hour
I("h_break", "", "idle", "{hour}時です。休憩を取る頃合いです。", "取る|あとで");
I("h_remain", "", "thinking", "現在{hour}時です。今日の残り時間で、できることを一つ決めてください。", "決めた|あとで");
I("h_water", "", "idle", "{hour}時になりました。水を飲んでください。", "飲んだ|あとで");
I("h_check", "", "idle", "{hour}時です。作業を一度止めて、進捗を確認しましょう。", "確認した|あとで");
I("h_gap", "", "question", "時刻は{hour}時です。予定との乖離はありませんか。", "ない|ある");
I("h_move", "", "alert", "{hour}時です。体を動かしてください。座りすぎです。", "動く|あとで");

// ---- affection leaks (weight 1)
I("l_check", "", "fond", "特に用はありません。あなたが静かだったので、確認しただけです。", "ごめん|元気だよ", 1);
I("l_read", "", "shy", "別に、あなたの様子を見ていたわけではありません。本を読んでいました。", "見てたでしょ|了解", 1);
I("l_ignored", "", "sulk", "しばらく話しかけられていません。業務上の問題はありませんが、記録しておきます。", "ごめんね|忙しかった", 1);
I("l_tea", "", "fond", "お茶を淹れました。二つ淹れてしまったのは、手元の誤差です。", "ありがとう|もらう", 1);
I("l_side", "", "shy", "あなたの作業を、横から見ていました。邪魔はしていません。", "見てたの|了解", 1);
I("l_log", "", "fond", "あなたが今日も顔を出したので、記録を更新しました。内容は非公開です。", "気になる|ありがとう", 1);
I("l_stop", "", "sulk", "返事がないと、計算が止まります。不具合ではなく、仕様です。", "ごめん|了解", 1);
I("l_taste", "", "shy", "あなたの好みを、少しだけ覚えました。理由は、便利だからです。", "ありがとう|どんな？", 1);
I("l_dist", "", "fond", "この距離が、一番作業しやすいです。理由は聞かないでください。", "了解|聞かないよ", 1);
I("l_neglect", "", "sulk", "放置される側の非効率さを、体験しました。次回は改善を求めます。", "ごめん|改善する", 1);
I("l_effect", "", "fond", "あなたが元気であることは、私の業務に好影響があります。それだけです。", "ありがとう|それだけ？", 1);
I("l_near", "", "shy", "もう少し近くで本を読んでも構いませんか。許可は不要ですが、確認です。", "いいよ|どうぞ", 1);
I("l_mark", "", "fond", "あなたの判断が良かった日は、記録に印を付けています。今日は、まだ付いていません。夜までは、時間があります。", "付けさせる|がんばる", 1);
I("l_worry", "", "shy", "心配などしていません。確認しているだけです。", "ありがとう|心配してたの", 1);

module.exports = out;
