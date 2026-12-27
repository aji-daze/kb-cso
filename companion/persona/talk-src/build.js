const fs=require("fs");
const slots=Object.assign({},require("./d-slots.js"),require("./d-slots2.js"),require("./d-touch.js").slots,require("./d-chip.js").slots,require("./d-actions.js").slots,require("./d-actions2.js").slots);
const touch=Object.assign({},require("./d-touch.js").touch,require("./d-actions2.js").touch);
const initiate=[...require("./d-init.js"),...require("./d-init2.js"),...require("./d-init3.js"),...require("./d-season.js").initiate];
const rules2=require("./d-rules2.js");
const EXTRA=rules2.EXTRA||{};
const parse=s=>{const i=s.lastIndexOf("@");return {text:s.slice(0,i),emo:s.slice(i+1)};};
const rules=[...require("./d-rules.js"),...rules2].map(r=>{
  const reps=r.replies.slice();
  (EXTRA[r.id]||[]).forEach(s=>reps.push(parse(s)));
  const cands=r.replies.filter(x=>!/か。$/.test(x.text)&&!/(どうぞ|でしょう)。$/.test(x.text)&&!x.text.includes("？")&&!x.text.includes("{"));
  let i=0;
  while(reps.length<6&&cands.length&&i<cands.length*1){const c=cands[i++];reps.push({text:c.text+"{rule_tail}",emo:c.emo});}
  return Object.assign({},r,{replies:reps});
});
const f=(t,e)=>({text:t,emo:e});
const farewell=[
f("はい。また、必要なときに呼んでください。","idle"),
f("承知しました。私は読書に戻ります。","idle"),
f("お疲れさまでした。水分を取ってください。","relax"),
f("では、また。","idle"),
f("了解です。無理をしないでください。","relax"),
f("気を付けて。","idle"),
f("承知しました。次の報告を待ちます。","idle"),
f("はい。今日の作業の続きは、あなたの判断に任せます。","idle"),
f("では、お茶を淹れ直して待ちます。","relax"),
f("承知しました。また話しましょう。","idle"),
f("はい。睡眠と食事は、確保してください。","idle"),
f("承知しました。私は待機しています。","idle"),
f("了解です。本の続きを読みます。","relax"),
f("はい。戻る時刻は、決めなくて構いません。","idle"),
f("承知しました。静かに待ちます。","relax"),
f("また後で。水を飲むのを忘れないでください。","idle"),
f("はい。気が向いたら、また来てください。","shy"),
f("承知しました。次回は、結論から聞きます。","idle"),
f("それでは。体調だけは、管理してください。","idle"),
f("はい。また。","idle"),
f("では、また。先に離れるのは、あなたの方ですが。","faceaway"),
f("了解です。留守の間、本を一冊進めておきます。","relax"),
f("承知しました。戻ったら、成果を一つ報告してください。","idle"),
f("また会いましょう。記録は、残しておきます。","fond")
];
const chip=require("./d-chip.js").chip;
const dialogs=[...require("./d-dialogs.js"),...require("./d-dialogs2.js"),...require("./d-dialogs3.js")];
const actions=Object.assign({},require("./d-actions.js").actions,require("./d-actions2.js").actions);
const agenda=require("./d-agenda.js");
const writing=require("./d-writing.js");
const season=require("./d-season.js");
const data={version:1,slots,initiate,rules,farewell,touch,chip,dialogs,actions,agenda,writing,weather:season.weather,memory:season.memory,chipReact:require("./d-chipreact.js")};
require("./d-retag.js").retag(data);
fs.writeFileSync(require("path").join(__dirname,"..","talk.json"),JSON.stringify(data,null,1));
console.log("written");
