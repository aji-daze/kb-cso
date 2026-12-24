// シャッフルの並びを決める。
// ただの乱数だと、同じアーティストが続いたり、さっき聴いた曲がすぐ来たりして「偏っている」と感じる。
// そこで (1) 最近聴いた曲ほど後ろに回りやすい順番をくじで決め、
//        (2) 前から詰めるときに、同じアーティスト・アルバムが近くに並ばない曲を選ぶ。
// 毎回ちがう並びになるくじの部分は残してある。

const key = (s) => String(s || '').trim().normalize('NFKC').toLowerCase();
const UNKNOWN = new Set(['', '不明', 'unknown', 'unknown artist', '<unknown>']);

const RECENT_WEIGHT = 0.8; // 聴いた直後の曲をどれだけ後ろへ押すか（くじの幅が 1）
const RECENT_HOURS = 48; // この時間でおよそ 1/3 まで薄れる
const ARTIST_GAP = 3; // できれば直近この曲数に同じアーティストを入れない
const LOOKAHEAD = 40; // 間隔のために先の曲を探す範囲。広げすぎると「最近の曲は後ろ」が崩れる

// tracks: { id, artist, album, lastPlayed } の配列。before: 直前に鳴る（鳴った）曲。無ければ null。
// 返り値は id の配列。
export function smartOrder(tracks, before = null, now = Date.now(), rand = Math.random) {
  // アーティスト不明の曲どうしは「同じ人」とみなさない
  const info = (t) => {
    const artist = key(t.artist);
    return { id: t.id, artist: UNKNOWN.has(artist) ? '' : artist, album: key(t.album) };
  };
  const rest = tracks
    .map((t) => {
      const hours = t.lastPlayed ? Math.max(0, now - t.lastPlayed) / 3600000 : Infinity;
      return { ...info(t), score: rand() + RECENT_WEIGHT * Math.exp(-hours / RECENT_HOURS) };
    })
    .sort((a, b) => a.score - b.score);

  const left = new Map(); // アーティストごとの残り曲数
  for (const t of rest) if (t.artist) left.set(t.artist, (left.get(t.artist) || 0) + 1);

  const placed = before ? [info(before)] : [];
  const out = [];
  while (rest.length) {
    const last = placed[placed.length - 1];
    const recent = placed.slice(-ARTIST_GAP);
    const nextTo = (t) => !!last && !!t.artist && t.artist === last.artist;
    const near = (t) => !!t.artist && recent.some((p) => p.artist === t.artist);
    const sameAlbum = (t) => !!last && !!t.album && t.album === last.album;

    let i = -1;
    // 残りの半分を超えるアーティストは、いま置かないと最後に固まってしまう
    for (const [a, n] of left) {
      if (n * 2 > rest.length && !(last && last.artist === a)) {
        i = rest.findIndex((t) => t.artist === a);
        break;
      }
    }
    if (i < 0) {
      const win = rest.slice(0, LOOKAHEAD);
      i = win.findIndex((t) => !near(t) && !sameAlbum(t));
      if (i < 0) i = win.findIndex((t) => !near(t));
      if (i < 0) i = rest.findIndex((t) => !nextTo(t));
      if (i < 0) i = 0;
    }
    const [t] = rest.splice(i, 1);
    if (t.artist) left.set(t.artist, left.get(t.artist) - 1);
    placed.push(t);
    out.push(t.id);
  }
  return out;
}
