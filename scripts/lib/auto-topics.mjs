/**
 * 読みもの（/blog）のお題を、人が足さなくても尽きないようにする（2026-12-07 夜から。依頼者の指示
 * 「補充しなくても全てのページ完全自動で投稿されるようにして」）。
 *
 *   毎日 9:20（日本時間）GET /api/cron/daily-post?slot=topics … 未使用のお題が30本未満なら、Claude にお題の候補を出させて足す
 *                                                              （1回の実行で最大2回呼ぶ）。30本以上なら API を呼ばずに skipped
 *   投稿の回（10:40・15:40）で選べるお題が1つも無いとき … その場で1回だけ足してから書く
 *
 * お題の選び方（scripts/generate-blog.mjs の pickTopic）：人が書いた TOPICS を先に（これまでどおり日付で決まる順）、
 * 使い切ったら、ここで足したお題を古い順に。書く・ゲート・公開は、人が書いたお題とまったく同じ。
 *
 * 候補は機械で確かめ、通らないものは捨てる（理由は実行の記録に残す）：
 *   形（項目・長さ・カテゴリ）／id（intent から作る。前に使ったものと同じなら不可）／禁止の言葉（記事の品質ゲートの
 *   禁止表現と、勧める・順位をつける言葉・イベントや時期・料金や営業案内・評価）／数字（「◯人」以外）／ゲームの名前
 *   （ゲームのページが受け持つ。仕組みの言葉の一部〔セットコレクションの「セット」〕は数えない）／factsUsed（下の factSheet の id だけ）／ほかのお題・記事・ページとの重なり
 *   （題名は 2-gram の Dice 係数。しきい値は人が書いたお題の題名どうしの最大値＋0.05（0.5 を超えない）。
 *    intent は語の集まりが同じか、片方がもう片方に含まれるもの）
 *
 * 置き場所（Vercel Blob・非公開）
 *   blog/state/topics-auto.json … { "version": 1, "topics": [...] }。足すだけで消さない（読めないときは書き換えない）
 *   blog/locks/topics.json      … 足している間の鍵（無いときだけ作る。15分より古い鍵は ETag で引き継ぐ。どの結果でも消す）
 *   blog/runs/<日付>/<時刻>-topics-<added|skipped|failed>.json … 実行の記録（件数・採った題名・捨てた理由・使った量・費用・秒）
 */
import { CATEGORIES, EFFORT, MODEL, NG_PATTERNS, SHOP_FACTS, TOPICS, callClaude, costOf, loadGames, pickTopic, topicIdOf } from '../generate-blog.mjs';
import { fitsUseWindow, seasonOf, seasonPromptLine, windowMonths } from './season-guard.mjs';
import { SITE_SEASON } from './site-season.mjs';
import { LOCKS_PREFIX, RUNS_PREFIX, jstDate, jstTime, parseRunPath, runPath } from './blog-blob.mjs';

export const TOPICS_AUTO_PATH = 'blog/state/topics-auto.json';
export const TOPICS_LOCK_PATH = `${LOCKS_PREFIX}topics.json`;
/** 未使用のお題（人が書いたもの＋自動で足したもの）がこれ未満なら足す */
export const TOPICS_TARGET = 30;
/** 1回の実行で Claude を呼ぶ上限 */
export const TOPICS_MAX_CALLS = 2;
export const TOPICS_LOCK_STALE_MS = 15 * 60 * 1000;
/** 1回の呼び出しの上限（お題の JSON は短いが、effort high で考える分を見込む） */
const TOPICS_CALL_TIMEOUT_MS = 240_000;

/** お題の候補の JSON の形（structured outputs） */
export const TOPICS_SCHEMA = {
  type: 'object',
  properties: {
    topics: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          intent: { type: 'string' },
          title: { type: 'string' },
          category: { type: 'string', enum: CATEGORIES },
          searchIntent: { type: 'string' },
          factsUsed: { type: 'array', items: { type: 'string' } },
        },
        required: ['intent', 'title', 'category', 'searchIntent', 'factsUsed'],
        additionalProperties: false,
      },
    },
  },
  required: ['topics'],
  additionalProperties: false,
};

/* ------------------------------------------------------------ 似かた */

const normText = (s) =>
  String(s ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s。、．，！？!?「」『』（）()［］[\]・:：;；,.\-‐－〜~／/｜|"'“”‘’]/g, '');
const bigramSet = (s) => {
  const t = normText(s);
  const out = new Set();
  for (let i = 0; i + 2 <= t.length; i++) out.add(t.slice(i, i + 2));
  return out;
};
/** 2-gram の Dice 係数（短い文の似かた。0〜1） */
export function dice(a, b) {
  const A = bigramSet(a);
  const B = bigramSet(b);
  if (!A.size || !B.size) return 0;
  let n = 0;
  for (const x of A) if (B.has(x)) n++;
  return (2 * n) / (A.size + B.size);
}

/** 人が書いたお題の題名どうしの最大の似かたと、そこから決めるしきい値（最大＋0.05。0.5 を超えない） */
export function titleThreshold() {
  const titles = TOPICS.map((t) => t.title);
  let max = 0;
  for (let i = 0; i < titles.length; i++) for (let j = i + 1; j < titles.length; j++) max = Math.max(max, dice(titles[i], titles[j]));
  return { measuredMax: Math.round(max * 1000) / 1000, threshold: Math.round(Math.min(max + 0.05, 0.5) * 1000) / 1000 };
}

/** intent を語の集まりにする（「ボードゲーム」「ボドゲ」「とは」は意図の区別に効かないので外す） */
export const intentWords = (s) =>
  new Set(
    String(s ?? '')
      .normalize('NFKC')
      .toLowerCase()
      .replace(/ボードゲーム|ボドゲ|とは/g, ' ')
      .split(/[\s・、,/／]+/)
      .filter(Boolean),
  );
const subsetOf = (a, b) => a.size > 0 && [...a].every((x) => b.has(x));
/** intent の語をつなげた文字列（「協力 ゲーム」と「協力ゲーム」を同じに扱うため） */
export const intentCore = (s) => [...intentWords(s)].join('');
/**
 * 同じ検索意図とみなす：語の集まりが同じ・片方がもう片方に含まれる、または語をつなげた文字列が片方に含まれる
 * （「短時間」のお題があれば「短時間 2人」も同じ意図として落とす。重なりを避ける側に倒す）
 */
export const sameIntent = (a, b) => {
  const A = intentWords(a);
  const B = intentWords(b);
  if (subsetOf(A, B) || subsetOf(B, A)) return true;
  const ca = intentCore(a);
  const cb = intentCore(b);
  return ca.length >= 2 && cb.length >= 2 && (ca.includes(cb) || cb.includes(ca));
};
/** ほかのページの検索語が、候補の intent を受け持つか（候補がその検索語より細かくない＝同じか、検索語に含まれる） */
export const ownedBy = (intent, keyword) => {
  const A = intentWords(intent);
  const ca = intentCore(intent);
  return subsetOf(A, intentWords(keyword)) || (ca.length >= 2 && intentCore(keyword).includes(ca));
};

/* ------------------------------------------------------------ 使ってよい事実 */

/**
 * お題の根拠に使ってよい事実（id → 内容）。記事を書くときに渡しているもの（店舗の事実 SHOP_FACTS と、
 * ゲームの一覧＝ボドゲーマの登録情報）だけから作る。新しい事実は足さない
 */
export function factSheet() {
  const facts = new Map();
  for (const [k, v] of Object.entries(SHOP_FACTS)) facts.set(`shop:${k}`, v);
  const games = loadGames().filter((g) => !g.requiresBaseGame);
  const count = (keyOf) => {
    const m = new Map();
    for (const g of games) for (const k of keyOf(g)) if (k) m.set(k, (m.get(k) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]);
  };
  for (const [m, n] of count((g) => g.mechanics ?? [])) if (n >= 3) facts.set(`mechanic:${m}`, `ゲームの一覧に「${m}」の仕組みのゲームがある`);
  for (const [l] of count((g) => [g.genreLabel])) facts.set(`genre:${l}`, `ゲームの一覧にジャンル「${l}」のゲームがある`);
  const WEIGHT = { light: '軽め', middle: '中量級', heavy: '重め' };
  for (const [w] of count((g) => [WEIGHT[g.weight]])) facts.set(`weight:${w}`, `ゲームの一覧に、重さが「${w}」のゲームがある`);
  for (let n = 1; n <= 10; n++) {
    if (games.some((g) => g.players && g.players.min <= n && n <= g.players.max)) facts.set(`players:${n}`, `${n}人で遊べるゲームがある（対応人数の登録）`);
  }
  return facts;
}

/* ------------------------------------------------------------ 禁止 */

/** お題に使わない言葉（記事の品質ゲートの禁止表現に加えて）。お題は「いつ読んでも古くならない・勧めない・営業案内ではない」 */
export const TOPIC_BANNED = [
  {
    re: /おすすめ|オススメ|お勧め|一押し|イチオシ|ランキング|人気|定番|名作|傑作|最強|神ゲー|鉄板|必携|買うべき|遊ぶべき|ベスト|[0-9０-９]+選|選$/,
    why: 'ゲームを勧める・順位をつける言葉（店としての「おすすめ」はスタッフが選んだものだけ）',
  },
  {
    re: /イベント|大会|開催|キャンペーン|セール|限定|福袋|クリスマス|ハロウィン|バレンタイン|正月|年末|年始|新作|最新|今年|来年|今月|今週/,
    why: 'イベント・季節行事・時期の話題（いつ読んでも古くならないお題にする）',
  },
  { re: /料金|値段|価格|円|割引|学割|営業時間|定休日|予約|貸切|求人|アルバイト|バイト/, why: '料金・営業案内・予約・求人の話題（ほかのページが受け持つ）' },
  { re: /口コミ|レビュー|評判|評価/, why: '評価・口コミの話題' },
];

/** 仕組み・ジャンルの言葉（「場札の獲得（ドラフト / リミテッド）」は「ドラフト」「リミテッド」なども） */
function vocabulary() {
  const vocab = new Set();
  const add = (w) => {
    const t = String(w ?? '').normalize('NFKC').toLowerCase().trim();
    if ([...t].length >= 2) vocab.add(t);
  };
  for (const g of loadGames()) {
    for (const w of [...(g.mechanics ?? []), g.genreLabel]) {
      add(w);
      for (const part of String(w ?? '').split(/[()（）/／・\s]+/)) add(part);
    }
  }
  return [...vocab];
}

/** ゲームの名前（お題にしない。各ゲームのページが受け持つ。3文字以上の日本語名と、4文字以上の英語名） */
function gameNames(vocab) {
  const names = new Set();
  for (const g of loadGames()) {
    if (g.nameJa && [...g.nameJa].length >= 3) names.add(String(g.nameJa).normalize('NFKC').toLowerCase());
    if (g.nameEn && g.nameEn.length >= 4) names.add(String(g.nameEn).normalize('NFKC').toLowerCase());
  }
  // 仕組み・ジャンルの言葉と同じ名前のゲームは、名前として数えない（「ブラフ」の話題を落とさないため）
  for (const v of vocab) names.delete(v);
  return [...names];
}

/**
 * 文の中のゲームの名前。仕組みの言葉の一部として出てくるものは数えない
 * （ゲーム「セット」と仕組み「セットコレクション」。2026-12-07 の本番の補充で、セットコレクションのお題が落ちていた）
 */
export function namedGame(text, names, vocab) {
  for (const n of names) {
    for (let i = text.indexOf(n); i >= 0; i = text.indexOf(n, i + 1)) {
      const inside = vocab.some((v) => {
        if (v.length <= n.length) return false;
        for (let j = text.indexOf(v, Math.max(0, i + n.length - v.length)); j >= 0 && j <= i; j = text.indexOf(v, j + 1)) {
          if (j + v.length >= i + n.length) return true;
        }
        return false;
      });
      if (!inside) return n;
    }
  }
  return null;
}

/** ほかのページの題名との近さは「ボードゲーム」を除いて測る（短い題名だと、この語だけで近く見える） */
const withoutBoardgame = (s) => String(s ?? '').replace(/ボードゲーム|ボドゲ/g, '');

/* ------------------------------------------------------------ 確かめる */

/**
 * 候補を機械で確かめる。accepted（足すお題の形）と rejected（候補と理由）を返す。
 * ctx: { existing: [{intent,title}]（人が書いたお題・自動のお題・記事）, usedIds: Set（前に使った id）,
 *        owned: [{ path, keywords: string[], title?: string }]（ほかのページが受け持つ検索意図）, now: Date }
 */
export function validateCandidates(candidates, { existing, usedIds, owned = [], now = new Date(), today, win }) {
  const facts = factSheet();
  const vocab = vocabulary();
  const names = gameNames(vocab);
  const { threshold } = titleThreshold();
  const accepted = [];
  const rejected = [];
  const taken = [...existing];
  for (const c of Array.isArray(candidates) ? candidates : []) {
    const reasons = [];
    const s = (v) => (typeof v === 'string' ? v.trim() : '');
    const intent = s(c?.intent);
    const title = s(c?.title);
    const searchIntent = s(c?.searchIntent);
    const category = s(c?.category);
    const factsUsed = Array.isArray(c?.factsUsed) ? c.factsUsed.filter((x) => typeof x === 'string').map((x) => x.trim()) : [];

    // 形
    if (intent.length < 4 || intent.length > 40) reasons.push(`intent の長さ（${intent.length}字。4〜40字）`);
    if ([...title].length < 10 || [...title].length > 46) reasons.push(`title の長さ（${[...title].length}字。10〜46字）`);
    if (searchIntent.length < 5 || searchIntent.length > 160) reasons.push('searchIntent の長さ（5〜160字）');
    if (!CATEGORIES.includes(category)) reasons.push(`カテゴリ「${category}」はサイトのカテゴリにない`);
    if (!factsUsed.length) reasons.push('factsUsed が空');
    if (!intentCore(intent)) reasons.push('intent に「ボードゲーム」「とは」以外の語がない');

    // id（intent から作る。URL に使える英小文字と数字）
    const id = topicIdOf(intent);
    if (usedIds.has(id)) reasons.push(`id ${id} は前に使った`);

    // 禁止の言葉・数字・ゲームの名前
    const text = `${intent} ${title} ${searchIntent}`;
    for (const ng of NG_PATTERNS) if (ng.re.test(text)) reasons.push(`禁止表現: ${ng.why}`);
    for (const ng of TOPIC_BANNED) if (ng.re.test(`${intent} ${title}`) || ng.re.test(searchIntent.replace(/選$/, ''))) reasons.push(`お題に使わない言葉: ${ng.why}`);
    if (/[0-9０-９]/.test(`${intent} ${title}`.replace(/[0-9０-９]+人/g, ''))) reasons.push('数字（「◯人」以外）');
    const lower = `${intent} ${title}`.normalize('NFKC').toLowerCase();
    const named = namedGame(lower, names, vocab);
    if (named) reasons.push(`ゲームの名前「${named}」（ゲームのページが受け持つ）`);

    // 季節（記事になりそうな月に合わないお題は捨てる。季節の言葉が無ければ通る）
    if (today) {
      const sea = seasonOf(`${title} ${intent}`, SITE_SEASON);
      if (!fitsUseWindow(sea.months, today, win)) {
        const ms = windowMonths(today, win);
        reasons.push(`季節が合わない（${sea.words.join('・')}：${sea.months.join('・')}月。この題材は${ms[0]}月〜${ms[ms.length - 1]}月ごろに記事になる）`);
      }
    }

    // 根拠
    const unknown = factsUsed.filter((f) => !facts.has(f));
    if (unknown.length) reasons.push(`使ってよい事実にない factsUsed: ${unknown.slice(0, 3).join('、')}`);

    // 重なり（既存のお題・記事・ここまでに採った候補）
    for (const t of taken) {
      if (t.intent && sameIntent(intent, t.intent)) {
        reasons.push(`intent が「${t.intent}」と同じ検索意図`);
        break;
      }
    }
    for (const t of taken) {
      const d = t.title ? dice(title, t.title) : 0;
      if (d >= threshold) {
        reasons.push(`題名が「${t.title}」に近い（Dice ${d.toFixed(2)} ≥ ${threshold}）`);
        break;
      }
    }
    // ほかのページが受け持つ検索意図
    for (const o of owned) {
      const hit = (o.keywords ?? []).find((k) => ownedBy(intent, k));
      const near = o.title && dice(withoutBoardgame(title), withoutBoardgame(o.title)) >= threshold;
      if (hit || near) {
        reasons.push(`${o.path} が受け持つ検索意図（${hit ?? o.title}）`);
        break;
      }
    }

    if (reasons.length) {
      rejected.push({ intent, title, category, reasons });
      continue;
    }
    const topic = { id, intent, title, category, searchIntent, factsUsed, source: 'auto', createdAt: now.toISOString(), model: MODEL };
    accepted.push(topic);
    taken.push(topic);
    usedIds.add(id);
  }
  return { accepted, rejected };
}

/* ------------------------------------------------------------ プロンプト */

export function buildTopicsPrompt({ today, existingTopics, posted, failed, owned, count = 16, win }) {
  const facts = factSheet();
  return `あなたは大阪・中津のボードゲームプレイスペース「${SHOP_FACTS.name}」の読みもの（/blog）の編集者です。
これから書くコラムのお題を${count}本考えてください。1本のお題は、1つの検索意図（検索する人が知りたいこと）に答える記事1本になります。
今日は ${today}（日本時間）です。${seasonPromptLine(today, win)}

# お題の決まり（機械で確かめます。外れた候補は捨てます）
- いつ読んでも古くならないお題にする。料金・日付・キャンペーン・イベント・季節行事・新作の話題にしない。
- 数字を入れない（「3人」のような人数だけは可）。
- 特定のゲームの名前をお題にしない（各ゲームのページが受け持ちます）。実在しない仕組み・ジャンル・ゲームを作らない。
- 「おすすめ」「人気」「ランキング」「◯選」「定番」「名作」「最強」など、ゲームを勧めたり順位をつけたりする言葉を使わない。店として勧めてよいのはスタッフが選んだものだけです。
- 「口コミ」「評価」「レビュー」、料金・営業時間・予約・求人の話題にしない（ほかのページが受け持ちます）。
- 根拠は下の「使ってよい事実」だけ。factsUsed に、そのお題を支える事実の id を1つ以上、一覧のとおりに書く。店舗の事実（shop:…）は、お題に店舗の話が入るときだけ使う。
- すでにあるお題・公開済みの記事・ほかのページと検索意図が重ならないこと（言い換えも不可）。お題どうしも重ねない。
- カテゴリは ${CATEGORIES.join('・')} のどれか。偏らないように散らす（エリアは多くても2本）。
- intent は検索語の形（例：「ドラフト ボードゲーム とは」「ボードゲーム 3人 選び方」）。title は記事の仮タイトル（20〜40字。落ち着いた言葉で、煽らない）。searchIntent は、検索する人が知りたいことを1文で。
- 読み手は、ボードゲームに興味のある一般の方です。仕組みの説明・遊び方のコツ・選び方の考え方・用語の解説のように、店の事実とゲームの一覧から誠実に書けるお題にする。

# 使ってよい事実（id: 内容）
${[...facts].map(([id, v]) => `- ${id}: ${v}`).join('\n')}

# すでにあるお題（intent ｜ 仮タイトル）
${existingTopics.map((t) => `- ${t.intent} ｜ ${t.title}`).join('\n') || '- （なし）'}

# 公開済みの記事（題名 ｜ intent）
${posted.map((p) => `- ${p.title} ｜ ${p.intent}`).join('\n') || '- （なし）'}

# 最近うまく書けなかったお題（同じ検索意図を出さない）
${failed.map((t) => `- ${t}`).join('\n') || '- （なし）'}

# ほかのページが受け持つ検索意図（同じ意図のお題は作らない）
${owned.map((o) => `- ${o.path}：${[o.title, ...(o.keywords ?? [])].filter(Boolean).join('／')}`).join('\n') || '- （なし）'}

# 出力
{"topics": [{"intent": "...", "title": "...", "category": "...", "searchIntent": "...", "factsUsed": ["mechanic:..."]}]} の JSON。候補は${count}本。`;
}

/* ------------------------------------------------------------ Blob の読み書き */

/** blog/state/topics-auto.json を読む（無ければ空）。形が崩れていれば例外（書き換えない＝消さない） */
export async function readTopicsFile(ops) {
  const raw = await ops.read(TOPICS_AUTO_PATH, { fresh: true });
  if (raw === null) return { data: { version: 1, topics: [] }, exists: false };
  const data = JSON.parse(raw);
  if (!data || data.version !== 1 || !Array.isArray(data.topics)) throw new Error(`${TOPICS_AUTO_PATH} の形が想定と違います（書き換えません）`);
  return { data, exists: true };
}

async function takeTopicsLock(ops, runId) {
  const body = JSON.stringify({ runId, startedAt: new Date().toISOString() });
  if ((await ops.create(TOPICS_LOCK_PATH, body, 'application/json')) === 'created') return { ok: true };
  const held = await ops.head(TOPICS_LOCK_PATH);
  if (!held) {
    if ((await ops.create(TOPICS_LOCK_PATH, body, 'application/json')) === 'created') return { ok: true };
    return { ok: false, reason: 'お題を足す処理が同時に始まったため、こちらは止めました' };
  }
  if (Date.now() - Date.parse(held.uploadedAt) < TOPICS_LOCK_STALE_MS) return { ok: false, reason: 'お題を足す処理が実行中です' };
  if ((await ops.replace(TOPICS_LOCK_PATH, body, 'application/json', held.etag)) === 'replaced') return { ok: true, reused: true };
  return { ok: false, reason: 'お題を足す処理が同時に始まったため、こちらは止めました' };
}

/** 最近（days 日）うまく書けなかったお題の id（実行の記録の名前と、記録の中の attempts から） */
export async function recentFailedTopicIds(ops, today, days = 14) {
  const since = new Date(Date.parse(`${today}T00:00:00Z`) - days * 86400_000).toISOString().slice(0, 10);
  const ids = new Set();
  for (const e of await ops.list(RUNS_PREFIX)) {
    const r = parseRunPath(e.pathname);
    if (!r || r.slot === 'topics' || r.date < since || !/^(draft|failed)$/.test(r.status)) continue;
    if (r.topicId) ids.add(r.topicId);
    const raw = await ops.read(e.pathname).catch(() => null);
    try {
      for (const a of JSON.parse(raw ?? '{}').attempts ?? []) if (a?.topicId) ids.add(a.topicId);
    } catch {}
  }
  return ids;
}

/** 未使用のお題の数（人が書いたもの＋自動で足したもの。記事の intent になっていないもの） */
export const unusedTopicCount = (posted, autoTopics, today) => pickTopic(posted, today, 0, { autoTopics }).selectable.length;

/**
 * お題を足す（鍵を持っている間だけ書く）。未使用が target 以上になるまで、最大 maxCalls 回 Claude を呼ぶ。
 *   status: added（1本以上足した）| skipped（鍵が使われている）| failed（API の失敗・1本も通らない・書けない）
 * 戻り値は実行の記録の中身（件数・採った題名・捨てた理由・使った量・費用・秒）
 * @param {{ ops: any; posted: any[]; today?: string; owned?: { path: string; title?: string; keywords: string[] }[];
 *           call?: any; maxCalls?: number; target?: number; log?: (m: string) => void; now?: () => Date }} opts
 * @returns {Promise<any>}
 */
export async function replenishTopics({
  ops,
  posted,
  today = jstDate(),
  owned = [],
  call = callClaude,
  maxCalls = TOPICS_MAX_CALLS,
  target = TOPICS_TARGET,
  log = () => {},
  now = () => new Date(),
}) {
  const started = Date.now();
  const runId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const calls = [];
  const accepted = [];
  const rejected = [];
  const base = () => ({
    model: MODEL,
    effort: EFFORT,
    target,
    threshold: titleThreshold(),
    calls: calls.length,
    usage: calls.map((c) => c.usage),
    costUsd: Math.round(calls.reduce((s, c) => s + (c.costUsd ?? 0), 0) * 10000) / 10000,
    added: accepted.length,
    accepted: accepted.map((t) => `${t.title}（${t.intent}・${t.category}）`),
    rejected,
    seconds: Math.round((Date.now() - started) / 100) / 10,
  });

  const lock = await takeTopicsLock(ops, runId).catch((e) => ({ ok: false, error: e }));
  if (!lock.ok) {
    if (lock.error) return { status: 'failed', reason: `鍵を確かめられませんでした：${String(lock.error?.message ?? lock.error).slice(0, 200)}`, ...base() };
    return { status: 'skipped', reason: lock.reason, ...base() };
  }
  try {
    const file = await readTopicsFile(ops);
    const unusedBefore = unusedTopicCount(posted, file.data.topics, today);
    const failedIds = await recentFailedTopicIds(ops, today).catch(() => new Set());
    const allTopics = [...TOPICS, ...file.data.topics];
    const failed = allTopics.filter((t) => failedIds.has(topicIdOf(t.intent))).map((t) => `${t.intent} ｜ ${t.title}`);
    const usedIds = new Set([...allTopics.map((t) => topicIdOf(t.intent)), ...posted.map((p) => topicIdOf(p.intent)), ...failedIds]);
    let unused = unusedBefore;
    let lastError = null;
    for (let i = 0; i < maxCalls && unused < target; i++) {
      const existing = [...allTopics, ...accepted, ...posted.map((p) => ({ intent: p.intent, title: p.title }))];
      const prompt = buildTopicsPrompt({ today, existingTopics: [...allTopics, ...accepted], posted, failed, owned, count: Math.min(20, Math.max(12, target - unused + 4)), win: { from: unused, to: unused + 45 } });
      let json;
      const t0 = Date.now();
      try {
        const r = await call(prompt, { schema: TOPICS_SCHEMA, timeoutMs: TOPICS_CALL_TIMEOUT_MS });
        calls.push({ ms: r.ms, usage: r.usage, costUsd: costOf(r.model, r.usage) });
        json = r.json;
      } catch (e) {
        calls.push({ ms: Date.now() - t0, usage: e.usage ?? null, costUsd: costOf(e.model ?? MODEL, e.usage), error: String(e?.message ?? e).slice(0, 300) });
        lastError = `お題の候補を作れませんでした: ${String(e?.message ?? e).slice(0, 300)}`;
        log(lastError);
        break;
      }
      const v = validateCandidates(json?.topics, { existing, usedIds, owned, now: now(), today, win: { from: unused, to: unused + 45 } });
      accepted.push(...v.accepted);
      rejected.push(...v.rejected);
      unused += v.accepted.length;
      log(`お題の候補 ${Array.isArray(json?.topics) ? json.topics.length : 0} 本 → 採用 ${v.accepted.length} 本・不採用 ${v.rejected.length} 本`);
    }

    if (accepted.length) {
      // 足すだけ（消さない）。読んだ時点から誰も書いていないことを、鍵と「無いときだけ作る／ETag が同じときだけ書き換える」で守る
      const merged = JSON.stringify({ version: 1, topics: [...file.data.topics, ...accepted] }, null, 2);
      let ok;
      if (!file.exists) ok = (await ops.create(TOPICS_AUTO_PATH, merged, 'application/json')) === 'created';
      else {
        const head = await ops.head(TOPICS_AUTO_PATH);
        ok = Boolean(head) && (await ops.replace(TOPICS_AUTO_PATH, merged, 'application/json', head.etag)) === 'replaced';
      }
      if (!ok) return { status: 'failed', reason: `${TOPICS_AUTO_PATH} を書けませんでした（ほかの処理が先に書き換えた）`, unusedBefore, ...base(), added: 0 };
      return { status: 'added', unusedBefore, unusedAfter: unused, total: file.data.topics.length + accepted.length, ...base() };
    }
    return { status: 'failed', reason: lastError ?? '通った候補が1本もありませんでした', unusedBefore, unusedAfter: unused, ...base() };
  } catch (e) {
    return { status: 'failed', reason: String(e?.message ?? e).slice(0, 300), ...base() };
  } finally {
    await ops.remove(TOPICS_LOCK_PATH).catch((e) => console.warn('[blog] お題の鍵を消せませんでした（15分たつと次の実行が引き継ぎます）', e));
  }
}

/**
 * 毎日の「お題の補充」の回（Vercel Cron の ?slot=topics）。未使用が target 以上なら API を呼ばずに skipped。
 * @param {{ store: { ops: any; listExisting(): Promise<any[]> }; today?: string; owned?: any[]; call?: any; log?: (m: string) => void; target?: number }} opts
 * @returns {Promise<any>}
 */
export async function runTopicsSlot({ store, today = jstDate(), owned = [], call, log = () => {}, target = TOPICS_TARGET }) {
  const started = Date.now();
  try {
    const posted = await store.listExisting();
    const file = await readTopicsFile(store.ops);
    const unused = unusedTopicCount(posted, file.data.topics, today);
    if (unused >= target) {
      return { status: 'skipped', reason: `未使用のお題が${unused}本あります（${target}本以上なので足しません）`, unusedBefore: unused, target, added: 0, calls: 0, seconds: Math.round((Date.now() - started) / 100) / 10 };
    }
    return await replenishTopics({ ops: store.ops, posted, today, owned, log, target, ...(call ? { call } : {}) });
  } catch (e) {
    return { status: 'failed', reason: String(e?.message ?? e).slice(0, 300), added: 0, calls: 0, seconds: Math.round((Date.now() - started) / 100) / 10 };
  }
}

/** お題の補充の実行の記録（blog/runs/<日付>/<時刻>-topics-<added|skipped|failed>.json）。失敗しても本体は止めない */
export async function recordTopicsRun(ops, result, via = 'cron') {
  const now = new Date();
  const p = runPath(jstDate(now), jstTime(now), 'topics', result.status);
  await ops.create(p, JSON.stringify({ at: now.toISOString(), slot: 'topics', via, ...result }, null, 2), 'application/json').catch((e) => console.warn('[blog] お題の実行の記録を残せませんでした', e));
  return p;
}
