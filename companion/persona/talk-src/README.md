# talk.json の元データ

編集するのは `d-slots.js` `d-slots2.js`（部品）、`d-init.js` `d-init2.js`（話しかけ）、`d-rules.js` `d-rules2.js`（定型応答。返信が5件未満のものは build.js が {rule_tail} 付きで補う）、`d-touch.js`（タッチ反応と touch_* 部品）。

```
node build.js && node validate-talk.js
```

`talk.json` を直接編集しない（次の生成で上書きされる）。
