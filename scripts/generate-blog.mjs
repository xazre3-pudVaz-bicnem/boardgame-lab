/**
 * 読みもの（/blog）の記事を1本だけ書き足す。
 *
 *   node scripts/generate-blog.mjs   … content/blog に書く（GitHub Actions の方式。2026-12-07 から使っていない）
 *
 * 2026-12-07 から本番は Vercel の中で完結する（GitHub のアカウントの制限で Actions と Vercel への push の通知が
 * 止まったため。依頼者の方針）：Vercel Cron → src/app/api/cron/daily-post/route.ts → scripts/lib/blog-cron.mjs が、
 * このファイルの generateOne（お題選び・生成・品質ゲート・ファイルの形）をそのまま使い、通った記事を Vercel Blob に置く。
 *
 * 使うもの
 *   ANTHROPIC_API_KEY … Claude API のキー（Vercel の環境変数。GitHub Actions の方式では Secret）
 *   CLAUDE_MODEL      … 省略時 claude-sonnet-5-5（2026-12-07 夜から。依頼者の指示「ゲートに通るようにモデルを上げて」。
 *                       それまでの Haiku 4.5 は、本文に名前の無いゲームを games に挙げる・「おすすめです」と書く・
 *                       slug を作る、で本番の2回とも品質ゲートに落ちた）
 *   CLAUDE_EFFORT     … 省略時 high（考える深さ。effort を受け付けるモデルだけに送る）
 *   DRY_RUN_FIXTURE   … APIを呼ばずに、指定したJSONを応答として扱う（検証用）
 *
 * 設計のねらい
 *   - 量を出すための記事は書かない。ゲートを1つでも落ちた案は公開しない（下書きとして待たせもしない）。
 *     落ちた理由を添えて同じお題を最大2回まで書き直させ（MAX_FIX_ROUNDS）、それでも落ちれば別のお題へ（blog-cron.mjs）。
 *   - 店舗の営業情報（時間・料金・定休日）は src/data/shop.ts の値だけを事実として渡し、
 *     それ以外の数字を本文に書いたら落とす。在庫・イベント開催の断定も落とす。
 *   - ゲームの人数・時間は games.json の値と突き合わせ、食い違ったら落とす。
 *   - /news（店舗からの告知）と役割が重ならないよう、営業案内そのものは題材にしない。
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { inSeason, seasonOf } from './lib/season-guard.mjs';
import { SITE_SEASON } from './lib/site-season.mjs';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'content/blog');
export const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-5-5';
/** 書く・直す回の effort（依頼者：Sonnet 5.5 の high。1回およそ US$0.2 を了承済み・2026-12-07） */
export const EFFORT = process.env.CLAUDE_EFFORT || 'high';
/** 手元の試験で偽の API に向けるため（SDK と同じ環境変数）。本番では設定しない */
const API_BASE = (process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com').replace(/\/$/, '');
/** temperature を受け付けるモデルだけに送る（Opus 4.7 以降・Sonnet 5 以降などは 400 になる） */
const ACCEPTS_TEMPERATURE = /^claude-(haiku-4-5|sonnet-4-[56]|opus-4-[156])(-|$)/.test(MODEL);
/** effort を受け付けるモデルだけに送る（Haiku 4.5・Sonnet 4.5 などは 400 になる） */
export const ACCEPTS_EFFORT = /^claude-(sonnet-(4-6|5)|opus-(4-[5-8]|5)|haiku-5|fable-|mythos-)/.test(MODEL);
/**
 * 安全の判定で断られたときに、同じ呼び出しの中で別のモデルに回す（server-side fallback。Sonnet 5.5 では
 * "cyber" と "frontier_llm" の判定だけが Sonnet 5 に回る。ボードゲームの記事ではまず起きない）
 */
const USES_FALLBACK = /^claude-(sonnet-5-5|opus-5-5|opus-5|fable-5-[12])$/.test(MODEL);
/** 1回の呼び出しの上限の既定（関数から呼ぶときは、残り時間に合わせて短くする） */
export const CALL_TIMEOUT_MS = 300_000;
/** 品質ゲートに落ちた案を、理由を添えて書き直させる回数（同じお題で。0 なら書き直さない） */
export const MAX_FIX_ROUNDS = 2;
/** まだ書いていないお題がこの数以下になったら、Actions に警告を出す */
const TOPICS_WARN_AT = 5;

/** 料金（US$ / 100万トークン）：入力・出力・キャッシュの書き込み・読み出し。実行の記録に費用を残すため */
const PRICES = {
  'claude-sonnet-5-5': [2, 10, 2.5, 0.1],
  'claude-haiku-4-5': [1, 5, 1.25, 0.1],
  'claude-haiku-5-5': [0.1, 0.5, 0.125, 0.01],
  'claude-opus-5-5': [4, 20, 5, 0.2],
};
/** 使った量（Claude API の usage）から費用（US$）を出す。知らないモデルは null */
export function costOf(model, usage) {
  const p = PRICES[String(model ?? '').replace(/-\d{8}$/, '')];
  if (!p || !usage) return null;
  const n = (k) => Number(usage[k] ?? 0) || 0;
  const usd =
    (n('input_tokens') * p[0] + n('output_tokens') * p[1] + n('cache_creation_input_tokens') * p[2] + n('cache_read_input_tokens') * p[3]) / 1e6;
  return Math.round(usd * 10000) / 10000;
}

/**
 * ゲームのデータ（src/data/games.json）。使うときに読む。
 * Vercel の関数では、import した games.json を setGames で渡す（関数の中にファイルが無くても動くように）。
 */
let games = null;
let gameBySlug = null;
export function setGames(list) {
  games = list;
  gameBySlug = new Map(list.map((g) => [g.slug, g]));
}
export function loadGames() {
  if (!games) setGames(JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/games.json'), 'utf8')).games);
  return games;
}

/* ------------------------------------------------------------ 店舗の事実 */

/**
 * 本文に書いてよい店舗の数値。src/data/shop.ts と同じ値をここに写している。
 * （.ts を直接読めないので二重管理になる。値を変えたら両方直すこと。
 *   ズレたら scripts/check-shop-facts.mjs が落ちる）
 */
export const SHOP_FACTS = {
  name: 'BODOlab.（ボードゲームラボ／ボドラボ）',
  address: '大阪府大阪市北区豊崎5-7-21 おおきに豊崎西公園ビル3F',
  access: '大阪メトロ御堂筋線・中津駅1番出口から徒歩3分、阪急大阪梅田駅の茶屋町口から徒歩10分',
  hoursWeekday: '平日18:30〜23:30',
  hoursWeekend: '土日祝13:00〜23:30',
  closed: '月曜日（祝日の場合は営業）',
  earlyClose: '22:00の時点でお客様がいない場合は閉店することがある',
  priceUnit: '1時間600円（相席可でのご利用は1時間500円）',
  priceCap: '上限は平日2,500円（相席2,000円）、土日祝3,000円（相席2,500円）',
  guaranteed: '席の利用時間の保証は5時間まで',
  student: '学生証の提示で10%引きの料金で利用できる',
  food: '飲食物の販売はしていない。持ち込みは可能で、蓋付きの飲み物はプレイ中も飲める',
  reservation: '席の予約はご来店予約フォームからのみ。電話・メール・LINEでは受け付けていない',
  titles: '取り扱いタイトルは日々増えているので、タイトル数・種類数の数字は書かない',
  rotation: '取り扱いタイトルは入れ替わることがあるため、特定のタイトルが常にあるとは限らない',
};

/** 本文に出てよい数字。これ以外の「◯円」「◯時」は捏造とみなす。 */
const ALLOWED_PRICES = [500, 600, 2000, 2500, 3000];
const ALLOWED_HOURS = ['18:30', '23:30', '13:00', '22:00'];

/* ------------------------------------------------------------ お題 */

/**
 * 1記事1クエリ。すでに書いた intent は二度と出さない。
 * トップや /scene・/games のページと主題が重ならないものを選んでいる。
 */
export const TOPICS = [
  { intent: 'ボードゲーム 2人 おすすめ', title: '2人で遊ぶときのゲームの選び方', category: '選び方' },
  { intent: 'ボードゲーム 初心者 選び方', title: 'はじめての1本をどう選ぶか', category: '選び方' },
  { intent: 'ボードゲーム 4人 定番', title: '4人そろった日に遊びたいタイプ', category: '選び方' },
  { intent: 'ボードゲーム 短時間', title: '30分で終わるゲームの良さ', category: '遊び方' },
  { intent: 'ボードゲーム ルール 覚え方', title: 'ルール説明を聞くときのコツ', category: '遊び方' },
  { intent: 'ボードゲーム 協力型 とは', title: '勝ち負けが分かれない協力型という遊び方', category: 'ジャンル' },
  { intent: 'トリックテイキング とは', title: 'トリックテイキングを一度も遊んだことがない人へ', category: 'ジャンル' },
  { intent: '正体隠匿 ボードゲーム とは', title: '正体を隠すゲームが苦手な人にも向く遊び方', category: 'ジャンル' },
  { intent: 'アブストラクト ボードゲーム とは', title: '運が絡まないアブストラクトの魅力', category: 'ジャンル' },
  { intent: 'ボードゲーム 大人数 コツ', title: '人数が多い日にゲームを選ぶときの考え方', category: '遊び方' },
  { intent: 'ボードゲーム 相席 不安', title: '相席ではじめて会う人と遊ぶとき', category: '遊び方' },
  { intent: 'ボードゲーム プレゼント 選び方', title: '贈りものにボードゲームを選ぶなら', category: '選び方' },
  { intent: 'ボードゲーム 重さ 中量級 とは', title: '「重さ」という言葉が指しているもの', category: '用語' },
  { intent: 'ワーカープレイスメント とは', title: 'ワーカープレイスメントという仕組み', category: '用語' },
  { intent: 'ドラフト ボードゲーム とは', title: 'ドラフトという仕組みが面白い理由', category: '用語' },
  { intent: 'ボードゲーム デッキ構築 とは', title: 'デッキ構築という遊び方の入口', category: '用語' },
  { intent: '梅田 遊ぶところ 大人', title: '梅田周辺で大人が時間をつぶせる場所を探すなら', category: 'エリア' },
  { intent: '中津 駅前 過ごし方', title: '中津という街の、夜の過ごし方', category: 'エリア' },
  { intent: '大阪 雨 予定変更', title: '雨で予定が流れた日の切り替え方', category: 'エリア' },
  { intent: 'ボードゲーム 一人 遊べる', title: 'ひとりで遊ぶボードゲームという選択', category: '遊び方' },
];

/* ------------------------------------------------------------ 既存記事 */

/**
 * 記事ファイル1本から、お題の台帳と重複の判定に使う値を読む。
 * content/blog のファイルと、Vercel Blob の記事（同じ形のファイル）の両方に使う。
 */
export function ledgerEntry(file, raw) {
  const fm = raw.match(/^---\n([\s\S]*?)\n---/);
  const get = (k) => {
    const m = fm?.[1].match(new RegExp(`^${k}:\\s*(.*)$`, 'm'));
    return m ? m[1].trim().replace(/^['"]|['"]$/g, '') : '';
  };
  return { file, slug: file.replace(/\.md$/, ''), intent: get('intent'), title: get('title'), body: raw };
}

export function existingPosts(dir = OUT_DIR) {
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.md'))
    .map((f) => ledgerEntry(f, fs.readFileSync(path.join(dir, f), 'utf8')));
}

/* ------------------------------------------------------------ 類似度 */

const bigrams = (s) => {
  const t = s.replace(/[\s。、！？「」『』（）()・\n#*[\]-]/g, '');
  const out = new Set();
  for (let i = 0; i + 2 <= t.length; i++) out.add(t.slice(i, i + 2));
  return out;
};
const jaccard = (a, b) => {
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter || 1);
};

/* ------------------------------------------------------------ 検証 */

export const NG_PATTERNS = [
  { re: /在庫(が)?(あり|ございま|確実)/, why: '在庫があると断定している' },
  { re: /必ず(遊べ|ご用意|あり)/, why: '在庫や提供を保証している' },
  { re: /開催(します|いたします|予定です)/, why: '未確認のイベント開催を断定している' },
  { re: /カフェ(で|の)(food|フード|ドリンクを提供|食事を提供)/, why: '飲食提供があると読める' },
  { re: /ドリンク(が|も)?(飲み放題|付き|提供)/, why: '飲食提供があると読める' },
  { re: /梅田(駅)?(に|の)(ある|店舗|お店)/, why: '所在地を梅田だと書いている' },
  { re: /(検索|SEO)(で|に)(上位|強く|有利)/, why: '検索順位についての言及' },
  { re: /口コミ|レビュー評価|★|評価\d/, why: '実在しない評価に触れている' },
  { re: /(https?:\/\/)(?!www\.boardgame-lab\.com)/, why: '外部URLを本文に書いている' },
  // 特定のゲームを「おすすめ」と断定できるのはスタッフだけ（data/staff-picks.json）。記事では書かせない
  { re: /(おすすめ|オススメ)(です|します|の(一本|ゲーム|タイトル))|一押し|イチオシ/, why: 'スタッフが確認していないゲームのおすすめ' },
];

export function validate(post) {
  loadGames();
  const errs = [];
  const body = post.body ?? '';
  const all = `${post.title} ${post.description} ${body}`;

  if (!post.title || post.title.length < 10 || post.title.length > 46) errs.push('titleの長さが範囲外');
  if (!post.description || post.description.length < 60 || post.description.length > 120)
    errs.push('descriptionの長さが範囲外（60〜120字）');
  if (body.length < 900) errs.push(`本文が短い（${body.length}字）`);
  if (body.length > 3200) errs.push(`本文が長い（${body.length}字）`);

  const h2 = body.match(/^##\s+/gm)?.length ?? 0;
  if (h2 < 3) errs.push(`h2が少ない（${h2}個）`);

  for (const ng of NG_PATTERNS) if (ng.re.test(all)) errs.push(`禁止表現: ${ng.why}`);

  // 店舗の数字。許可した値以外は出させない。
  for (const m of all.matchAll(/([0-9,]+)\s*円/g)) {
    const n = Number(m[1].replace(/,/g, ''));
    if (!ALLOWED_PRICES.includes(n)) errs.push(`未確認の金額: ${m[0]}`);
  }
  for (const m of all.matchAll(/(\d{1,2}):(\d{2})/g)) {
    if (!ALLOWED_HOURS.includes(m[0])) errs.push(`未確認の時刻: ${m[0]}`);
  }
  for (const m of all.matchAll(/徒歩\s*(\d+)\s*分/g)) {
    if (!['3', '10'].includes(m[1])) errs.push(`未確認の所要時間: ${m[0]}`);
  }

  // 取り上げたゲームは実在していること、数値が一致していること
  for (const slug of post.games ?? []) {
    const g = gameBySlug.get(slug);
    if (!g) {
      errs.push(`存在しないゲーム: ${slug}`);
      continue;
    }
    if (!all.includes(g.nameJa)) errs.push(`games に挙げた ${g.nameJa} が本文に出てこない`);
  }
  // 本文中の人数・時間が、挙げたゲームのデータと矛盾していないか
  for (const m of body.matchAll(/([^\s、。]{2,20})は(\d+)〜(\d+)人/g)) {
    const g = games.find((x) => x.nameJa === m[1]);
    if (g && g.players && (g.players.min !== +m[2] || g.players.max !== +m[3]))
      errs.push(`${m[1]} の人数がデータと不一致（本文 ${m[2]}〜${m[3]}人 / データ ${g.players.min}〜${g.players.max}人）`);
  }

  // 内部リンクの行き先が存在するか
  // 2026-09 のページ整理後の構成。条件の一覧は客観データだけで作ったもの（おすすめではない）
  const COLLECTIONS = new Set(['for-two', 'for-groups', 'short-play', 'cooperative', 'list']);
  const PAGES = new Set([
    '/', '/games', '/games/list', '/system', '/access', '/faq', '/news', '/schedule', '/contact', '/blog',
    '/part-timejob', '/scene', '/area/umeda',
    '/scene/rainy-day', '/scene/indoor-date', '/scene/group', '/scene/solo', '/scene/after-work', '/scene/first-time',
  ]);
  let links = 0;
  for (const m of body.matchAll(/\[[^\]]+\]\((\/[^)]*)\)/g)) {
    links++;
    const href = m[1];
    if (PAGES.has(href)) continue;
    if (href.startsWith('/games/genre/')) continue;
    if (href.startsWith('/games/')) {
      const key = href.slice('/games/'.length);
      if (COLLECTIONS.has(key) || gameBySlug.has(key)) continue;
    }
    errs.push(`リンク切れ: ${href}`);
  }
  if (links < 2) errs.push('内部リンクが2本未満');

  return errs;
}

/* ------------------------------------------------------------ プロンプト */

/** 記事のカテゴリ（お題の category。自動で作るお題もこの中から選ぶ） */
export const CATEGORIES = [...new Set(TOPICS.map((t) => t.category))];

/** 重さ（ボドゲーマの登録）の表記 */
const WEIGHT_LABEL = { light: '軽め', middle: '中量級', heavy: '重め' };

/** 本文から張ってよいページと、その中身（リンクの文字を行き先に合わせるため。validate の PAGES と同じ範囲） */
const LINK_GUIDE = [
  ['/games', 'ボードゲーム一覧（人数・時間の条件で探せる）'],
  ['/games/<slug>', '各ゲームのページ（下のゲームの一覧の slug）'],
  ['/games/for-two', '2人専用のゲームの一覧（人数の条件で並べた一覧。おすすめではない）'],
  ['/games/for-groups', '6人以上で遊べるゲームの一覧'],
  ['/games/short-play', '30分以内で遊べるゲームの一覧'],
  ['/games/cooperative', '協力型のゲームの一覧'],
  ['/system', '料金・ご利用案内'],
  ['/access', 'アクセス（行き方）'],
  ['/faq', 'よくある質問'],
  ['/scene/rainy-day', '雨の日に室内で遊ぶ'],
  ['/scene/indoor-date', '2人・デートで来る場合'],
  ['/scene/group', '友達・グループで来る場合'],
  ['/scene/solo', '1人で来る場合（相席）'],
  ['/scene/after-work', '仕事帰りに寄る場合'],
  ['/scene/first-time', 'ボードゲームが初めての方へ'],
  ['/area/umeda', '梅田からの行き方'],
];

/**
 * 本文に名前を出してよいゲーム（プロンプトに渡す一覧）。お題の言葉に近い仕組み・ジャンルのゲームを先に、残りを人気順に。
 * 単体で遊べない拡張（店の方針で単独では紹介しない）と、名前に「/」が入るもの（複数の版をまとめた登録で、
 * 本文に一字一句書きにくい）は入れない。人数・時間が登録されていないものも入れない
 */
export function gamePool(topic, size = 120) {
  const text = `${topic.intent} ${topic.title}`;
  const tokens = (s) => String(s ?? '').split(/[\s（）()／/・、,]+/).filter((t) => t.length >= 2);
  const usable = loadGames().filter(
    (g) => g.popularity > 0 && !g.requiresBaseGame && !String(g.nameJa).includes('/') && g.playersLabel && g.timeLabel,
  );
  const related = (g) => [...(g.mechanics ?? []), g.genreLabel].some((m) => tokens(m).some((t) => text.includes(t)));
  const byPopularity = (a, b) => b.popularity - a.popularity;
  const near = usable.filter(related).sort(byPopularity).slice(0, 40);
  const nearSet = new Set(near.map((g) => g.slug));
  return [...near, ...usable.filter((g) => !nearSet.has(g.slug)).sort(byPopularity)].slice(0, size);
}

const poolLine = (g) =>
  `- ${g.nameJa}｜${g.slug}｜${g.playersLabel}｜${g.timeLabel}｜${g.genreLabel}｜${WEIGHT_LABEL[g.weight] ?? '重さ不明'}｜${(g.mechanics ?? []).slice(0, 4).join('、') || '仕組みの登録なし'}`;

/** 記事の JSON の形（Claude API の structured outputs。形が崩れた応答を受け取らない） */
export const POST_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    description: { type: 'string' },
    slug: { type: 'string' },
    category: { type: 'string' },
    tags: { type: 'array', items: { type: 'string' } },
    games: { type: 'array', items: { type: 'string' } },
    body: { type: 'string' },
  },
  required: ['title', 'description', 'slug', 'category', 'tags', 'games', 'body'],
  additionalProperties: false,
};

export function buildPrompt(topic, posted) {
  const pool = gamePool(topic).map(poolLine).join('\n');

  return `あなたは大阪・中津のボードゲームプレイスペース「${SHOP_FACTS.name}」のウェブ担当です。
読みもののコラムを1本書いてください。読み手は、ボードゲームに興味のある一般の方です。

# 今回のテーマ
検索意図: ${topic.intent}
仮タイトル: ${topic.title}
カテゴリ: ${topic.category}

# すでに公開している記事（題材も文章も重ならないようにしてください）
${posted.length ? posted.map((p) => `- ${p.title}（intent: ${p.intent}）`).join('\n') : '- （まだありません）'}

# 事実として使ってよい店舗情報（店舗について書いてよいのはこれだけ）
${Object.entries(SHOP_FACTS)
  .map(([, v]) => `- ${v}`)
  .join('\n')}

# 本文に名前を出してよいゲーム（この一覧のものだけ）
書式：名前｜slug｜人数｜時間｜ジャンル｜重さ｜仕組み（ボドゲーマの登録情報）
${pool}

# ゲームの書き方（機械で確かめます。1つでも外れた記事は公開されません）
1. ゲームの名前は、上の一覧の「名前」を一字一句そのまま書く。表記を変えない（例：「ウイングスパン」を「ウィングスパン」としない。記号・空白・「：」も一覧のとおり）。
2. 一覧にないゲームの名前は、有名なゲームでも書かない。一覧にない slug を作らない。
3. "games" には、本文に名前を書いたゲームの slug を、一覧から写して全部入れる。本文に名前を書いていないゲームの slug は入れない。
4. 取り上げるゲームは0〜5本で十分です。人数・時間・重さ・仕組みは一覧の値だけを使う。「◯◯は2〜4人」と人数を書くときは一覧と同じ数字にする。
5. ゲームのページへのリンクは [名前](/games/<slug>) の形で、一覧の slug を使う。

# 言葉の決まり（機械で確かめます）
- 「おすすめ」「オススメ」「一押し」「イチオシ」は、どんな言い回しでも使わない（「〜するのがおすすめです」「おすすめの一本」も不可）。店としてゲームや遊び方を勧めてよいのは、スタッフが選んだものだけだからです。「〜という選び方があります」「〜に向いています」のように、事実と考え方で書く。
- 「口コミ」「レビュー」「評価」「★」を書かない。
- 在庫や貸出を保証しない（「在庫があります」「必ず遊べます」「ご用意しています」「揃っています」と書かない）。取り扱いは入れ替わります。
- イベントの開催を書かない（「開催します」「開催予定です」と書かない）。
- 当店は飲食物を販売していません。カフェとして食事や飲み物を出すとは書かない。
- 店舗は大阪市北区豊崎（中津）にあります。「梅田にある」「梅田の店舗」とは書かない（「梅田から徒歩10分」は可）。
- 検索順位やSEO効果に触れない。外部サイトのURLは書かない。
- 金額は「500円」「600円」「2,000円」「2,500円」「3,000円」、時刻は「18:30」「23:30」「13:00」「22:00」、「徒歩◯分」は「徒歩3分」「徒歩10分」だけを使う。ほかの金額・時刻・所要の分数は書かない（ルール説明にかかる時間なども数字で書かない）。
- 一文は60文字以内を目安に。誇張や感嘆符の多用は避け、落ち着いた文体で。

# 内部リンク（2〜5本。下のパスだけを使い、リンクの文字は行き先の中身に合わせる）
${LINK_GUIDE.map(([p, d]) => `- ${p} … ${d}`).join('\n')}

# 書式
Markdownの見出し(## / ###)、段落、箇条書き(-)、番号つき(1.)、強調(**)、内部リンク([文字](/path))だけを使う。
画像・表・引用・コードブロックは使わない。「## 」の見出しを3つ以上。

# 出力（JSON の各項目）
- title：28〜44文字の記事タイトル
- description：70〜110文字の説明文（句読点を含めて数える。60文字未満・120文字超は公開できない）
- slug：英小文字とハイフンのURL用スラッグ
- category："${topic.category}"
- tags：3つ
- games：本文に名前を書いたゲームの slug（無ければ空の配列）
- body：Markdownの本文（1400〜2600文字。最初の行から本文。題名の # 見出しは付けない）`;
}

/** 品質ゲートの理由ごとの、直し方の一言（機械で作る） */
function fixHints(post, errs) {
  const hints = [];
  for (const e of errs) {
    let m;
    if (e.startsWith('descriptionの長さ')) hints.push(`description は今 ${(post.description ?? '').length} 文字です。70〜110文字に書き直す。`);
    else if (e.startsWith('titleの長さ')) hints.push(`title は今 ${(post.title ?? '').length} 文字です。28〜44文字に書き直す。`);
    else if ((m = e.match(/^games に挙げた (.+) が本文に出てこない$/)))
      hints.push(`「${m[1]}」を本文に一覧と一字一句同じ表記で書く。書かないなら、そのゲームの slug を games から外す。`);
    else if ((m = e.match(/^存在しないゲーム: (.+)$/))) hints.push(`slug「${m[1]}」は一覧にない。games と本文のリンクから外すか、一覧の slug に直す。`);
    else if (e.includes('おすすめ')) hints.push('「おすすめ」「オススメ」「一押し」「イチオシ」を一つ残らず消し、事実と考え方の文に書き換える。');
    else if (e.startsWith('リンク切れ')) hints.push(`${e}。内部リンクの一覧にあるパスだけを使う。`);
    else if (e.startsWith('既存記事')) hints.push(`${e}。切り口と文章を変えて書き直す。`);
  }
  return hints;
}

/** 品質ゲートに落ちた案を、理由を添えて書き直させるプロンプト（最初のプロンプト＋前回の案＋理由） */
export function buildFixPrompt(topic, posted, prev, errs) {
  const hints = fixHints(prev, errs);
  return `${buildPrompt(topic, posted)}

# 前回の案（品質ゲートを通らず、公開できませんでした）
${JSON.stringify(prev)}

# 公開できなかった理由（機械の検査の結果）
${errs.map((e) => `- ${e}`).join('\n')}
${hints.length ? `\n# 直し方\n${hints.map((h) => `- ${h}`).join('\n')}\n` : ''}
上の理由をすべて直した、完全な記事を同じ JSON の形で返してください。理由に当たらない部分は、できるだけ前回の案のまま残してください。`;
}

/* ------------------------------------------------------------ API */

/** ストリーミングの応答（server-sent events）を、ふつうの応答と同じ形（content・stop_reason・usage・model）にまとめる */
async function readStream(res) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const blocks = [];
  const msg = { content: blocks, stop_reason: null, usage: {}, model: null };
  const merge = (u) => {
    for (const [k, v] of Object.entries(u ?? {})) if (v !== null && v !== undefined) msg.usage[k] = v;
  };
  let buf = '';
  const handle = (raw) => {
    const data = raw
      .split('\n')
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).trimStart())
      .join('\n');
    if (!data) return;
    const ev = JSON.parse(data);
    if (ev.type === 'message_start') {
      msg.model = ev.message?.model ?? null;
      merge(ev.message?.usage);
    } else if (ev.type === 'content_block_start') {
      blocks[ev.index] = { ...ev.content_block, text: ev.content_block?.text ?? '' };
    } else if (ev.type === 'content_block_delta') {
      if (ev.delta?.type === 'text_delta' && blocks[ev.index]) blocks[ev.index].text += ev.delta.text;
    } else if (ev.type === 'message_delta') {
      msg.stop_reason = ev.delta?.stop_reason ?? msg.stop_reason;
      merge(ev.usage);
    } else if (ev.type === 'error') {
      throw Object.assign(new Error(`Claude API（ストリームの途中）: ${ev.error?.type ?? ''} ${ev.error?.message ?? ''}`.trim()), { usage: { ...msg.usage } });
    }
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      handle(buf.slice(0, i));
      buf = buf.slice(i + 2);
    }
  }
  if (buf.trim()) handle(buf);
  msg.content = blocks.filter(Boolean);
  return msg;
}

/**
 * Claude API を1回呼び、JSON を受け取る（ストリーミング。effort high は考える分だけ出力が長くなるため）。
 *   schema    … 応答の JSON の形（structured outputs）。既定は記事の形
 *   timeoutMs … 1回の呼び出しの上限（Vercel の関数から呼ぶときは残り時間に合わせて渡す）
 * 戻り値 { json, usage, ms, model }。失敗したときの例外にも、課金された分の usage を付ける（費用の記録のため）
 */
export async function callClaude(prompt, { timeoutMs = CALL_TIMEOUT_MS, schema = POST_SCHEMA, maxTokens } = {}) {
  if (process.env.DRY_RUN_FIXTURE) {
    console.log(`[dry-run] ${process.env.DRY_RUN_FIXTURE} を応答として使います`);
    return { json: JSON.parse(fs.readFileSync(process.env.DRY_RUN_FIXTURE, 'utf8')), usage: null, ms: 0, model: MODEL };
  }

  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error('ANTHROPIC_API_KEY が設定されていません');

  const started = Date.now();
  const res = await fetch(`${API_BASE}/v1/messages`, {
    method: 'POST',
    headers: {
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
      ...(USES_FALLBACK ? { 'anthropic-beta': 'server-side-fallback-2026-07-01' } : {}),
    },
    body: JSON.stringify({
      model: MODEL,
      // 考える分（thinking）も max_tokens に数える。本文2,600字＋JSON は 4000 前後。使った分だけの課金
      max_tokens: maxTokens ?? (ACCEPTS_EFFORT ? 32000 : 8000),
      stream: true,
      ...(ACCEPTS_TEMPERATURE ? { temperature: 0.7 } : {}),
      output_config: { ...(ACCEPTS_EFFORT ? { effort: EFFORT } : {}), format: { type: 'json_schema', schema } },
      ...(USES_FALLBACK ? { fallbacks: 'default' } : {}),
      messages: [{ role: 'user', content: prompt }],
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!res.ok) throw new Error(`Claude API ${res.status}: ${(await res.text()).slice(0, 400)}`);

  const msg = (res.headers.get('content-type') ?? '').includes('text/event-stream') ? await readStream(res) : await res.json();
  const usage = msg.usage ?? null;
  const fail = (m) => Object.assign(new Error(m), { usage, model: msg.model ?? MODEL });
  if (msg.stop_reason === 'max_tokens') throw fail('出力が max_tokens で途中で切れました');
  if (msg.stop_reason === 'refusal') throw fail('モデルが応答を断りました（refusal）');
  // 考えた跡（thinking）や切り替えの印（fallback）は読まない。文字の塊だけをつなぐ
  const text = (msg.content ?? []).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('');
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw fail('JSONが返ってきませんでした');
  let json;
  try {
    json = JSON.parse(m[0]);
  } catch {
    throw fail('返ってきたJSONを読めませんでした');
  }
  return { json, usage, ms: Date.now() - started, model: msg.model ?? MODEL };
}

/* ------------------------------------------------------------ 1本書いて検査する（CLI と Vercel Cron の共通） */

/** 日本時間の日付（定時の実行が数時間遅れて UTC の日付が前日のままになることがある） */
export const jstToday = () => new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);

/** 実行の記録の名前に使う、お題の短い id（英小文字・数字。お題の intent から作るので、並べ替えても変わらない） */
export const topicIdOf = (intent) => `t${crypto.createHash('sha1').update(intent).digest('hex').slice(0, 8)}`;

/**
 * まだ書いていないお題から1つ選ぶ。
 *   1. TOPICS（人が書いたお題）のうち未執筆のもの。日付から決めるので、同じ日に何度走らせても同じお題になる（これまでどおり）
 *   2. それを使い切ったら、自動で足したお題（autoTopics。Vercel Blob の blog/state/topics-auto.json）を古い順に
 * offset  … 1 の並びをずらす数（CLI は 0）
 * exclude … 選ばないお題の id（topicIdOf）。その日に公開できなかったお題（同じ日には同じお題を書き直さない）
 */
/** お題の題名と検索語から読んだ季節が、その日に選べる時期か（季節の言葉が無ければいつでも） */
export const topicInSeason = (t, today) => inSeason(seasonOf(`${t.title ?? ''} ${t.intent ?? ''}`, SITE_SEASON).months, today);

export function pickTopic(posted, today, offset = 0, { exclude = new Set(), autoTopics = [] } = {}) {
  const used = new Set(posted.map((p) => p.intent));
  const curated = TOPICS.filter((t) => !used.has(t.intent));
  const h = crypto.createHash('sha1').update(today).digest()[0];
  const rotated = curated.map((_, k) => curated[(h + offset + k) % curated.length]);
  const auto = autoTopics
    .filter((t) => t && t.intent && !used.has(t.intent))
    .sort((a, b) => String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')));
  const remaining = [...curated, ...auto];
  // 季節の合わないお題は今日は選ばない（使い切りにも失敗にもしない。季節が来たら、元の順のまま選ばれる）。2026-12-08 round4
  const deferred = remaining.filter((t) => !topicInSeason(t, today));
  const deferredSet = new Set(deferred);
  const selectable = remaining.filter((t) => !deferredSet.has(t));
  const pick = [...rotated, ...auto].find((t) => !deferredSet.has(t) && !exclude.has(topicIdOf(t.intent))) ?? null;
  return { remaining, selectable, seasonDeferred: deferred, curatedLeft: curated.length, autoLeft: auto.length, pick };
}

export const normalizeSlug = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);

/** 記事ファイルの中身（前付けつき Markdown）。content/blog のファイルと Vercel Blob の記事で同じ形 */
export function buildPostFile(post, today) {
  return [
    '---',
    `title: ${JSON.stringify(post.title)}`,
    `description: ${JSON.stringify(post.description)}`,
    `date: "${today}"`,
    `category: ${JSON.stringify(post.category)}`,
    `intent: ${JSON.stringify(post.intent)}`,
    `tags: [${(post.tags ?? []).map((t) => JSON.stringify(t)).join(', ')}]`,
    `games: [${(post.games ?? []).map((g) => JSON.stringify(g)).join(', ')}]`,
    'source: auto',
    '---',
    '',
    post.body.trim(),
    '',
  ].join('\n');
}

/** 品質ゲート（validate）と、既存記事との重複（2-gram の Jaccard が 45% 超）。理由の一覧を返す（空なら通過） */
export function checkPost(post, posted) {
  const errs = validate(post);

  // 既存記事との重複
  const nb = bigrams(post.body ?? '');
  for (const p of posted) {
    const sim = jaccard(nb, bigrams(p.body));
    if (sim > 0.45) errs.push(`既存記事「${p.title}」と内容が近すぎる（${(sim * 100) | 0}%）`);
  }
  return errs;
}

/**
 * お題を選んで1本書かせ、品質ゲートにかける（ファイルにも Blob にも書かない）。落ちたら理由を添えて最大 fixRounds 回まで書き直させる。
 * CLI（下の main → content/blog）と Vercel Cron（scripts/lib/blog-cron.mjs → Vercel Blob）が同じものを使う。
 *   posted     … 既存の記事（ledgerEntry の形。お題の台帳と重複の判定）
 *   exclude    … 選ばないお題の id（その日に公開できなかったお題）
 *   autoTopics … 自動で足したお題（TOPICS を使い切ったあとに古い順に使う）
 *   deadline   … この時刻（ms）を越えそうなら書き直しを始めない・呼び出しを打ち切る（Vercel の関数の時間の予算）
 * 戻り値の status
 *   ok        … ゲートを全部通った。name（ファイル名から .md を除いたもの＝URL の slug）と text（ファイルの中身）
 *   rejected  … 書き直しても品質ゲートに落ちた（errs に最後の理由、post に最後の案、rounds に経過）
 *   error     … API の失敗・JSON が読めない・slug が作れない・時間切れ（errs に理由）
 *   exhausted … 選べるお題が無い
 * calls … Claude API の呼び出しごとの { kind, ms, usage, model, costUsd, error? }（費用の記録）
 */
export async function generateOne({
  posted,
  today,
  offset = 0,
  timeoutMs = CALL_TIMEOUT_MS,
  log = console.log,
  exclude,
  autoTopics,
  fixRounds = MAX_FIX_ROUNDS,
  deadline,
}) {
  const { remaining, selectable, seasonDeferred, pick } = pickTopic(posted, today, offset, { exclude, autoTopics });
  if (!pick) {
    // 何もせずに緑で終わると、お題が尽きたことに誰も気づかない。失敗にして知らせる
    return { status: 'exhausted', remaining: remaining.length, calls: [], errs: ['未執筆のお題がありません（自動で足すお題も尽きています）。'] };
  }
  if (remaining.length <= TOPICS_WARN_AT) {
    log(`::warning::未執筆のお題が残り${remaining.length}本です（今日の分を含む）。`);
  }
  log(`お題: ${pick.intent}`);

  const calls = [];
  const rounds = [];
  const base = { topic: pick, remaining: remaining.length, selectable: selectable.length, seasonDeferred: seasonDeferred.map((t) => t.title), calls, rounds };
  const call = async (kind, prompt) => {
    const left = deadline ? deadline - Date.now() : Infinity;
    if (left < 30_000) throw new Error('時間の予算が残っていないため呼び出しませんでした');
    const t0 = Date.now();
    try {
      const r = await callClaude(prompt, { timeoutMs: Math.min(timeoutMs, left) });
      calls.push({ kind, ms: r.ms, model: r.model, usage: r.usage, costUsd: costOf(r.model, r.usage) });
      return r.json;
    } catch (e) {
      calls.push({ kind, ms: Date.now() - t0, model: e.model ?? MODEL, usage: e.usage ?? null, costUsd: costOf(e.model ?? MODEL, e.usage), error: String(e?.message ?? e).slice(0, 300) });
      throw e;
    }
  };

  let post = null;
  let errs = [];
  for (let round = 0; ; round++) {
    try {
      post = await call(round === 0 ? 'write' : 'fix', round === 0 ? buildPrompt(pick, posted) : buildFixPrompt(pick, posted, post, errs));
    } catch (e) {
      return { ...base, status: 'error', ...(post ? { post } : {}), errs: [`生成に失敗しました: ${e.message}`] };
    }
    post.intent = pick.intent;
    post.category = post.category || pick.category;
    errs = checkPost(post, posted);
    if (!errs.length) break;
    rounds.push({ round, title: post.title, errors: errs });
    if (round >= fixRounds) return { ...base, status: 'rejected', post, errs };
    const longest = Math.max(...calls.map((c) => c.ms));
    if (deadline && Date.now() + 1.3 * longest + 30_000 >= deadline) {
      return { ...base, status: 'rejected', post, errs: [...errs, '（時間の予算が足りないため、書き直しを打ち切りました）'] };
    }
    log(`品質ゲートに落ちたため書き直します（${round + 1}回目）: ${errs.join('／')}`);
  }

  const slug = normalizeSlug(post.slug);
  if (!slug) return { ...base, status: 'error', post, errs: ['slugが作れませんでした。'] };
  return { ...base, status: 'ok', post, name: `${today}-${slug}`, text: buildPostFile(post, today) };
}

/* ------------------------------------------------------------ 実行（CLI：content/blog に書く） */

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const posted = existingPosts();
  const today = jstToday();
  const r = await generateOne({ posted, today });

  if (r.status === 'exhausted' || r.status === 'error') {
    console.error(r.errs[0]);
    process.exit(1);
  }
  if (r.status === 'rejected') {
    console.error('品質ゲートを通らなかったため、記事を書き出しません。');
    for (const e of r.errs) console.error(`  x ${e}`);
    process.exit(1);
  }

  const file = path.join(OUT_DIR, `${r.name}.md`);
  if (fs.existsSync(file)) {
    console.log('同じファイルが既にあります。何もしません。');
    process.exit(0);
  }
  fs.writeFileSync(file, r.text);
  console.log(`書き出しました: ${path.relative(ROOT, file)}（${r.post.body.length}字）`);
}

// `node scripts/generate-blog.mjs` で動かしたときだけ実行する（Vercel の関数や試験から import したときは動かさない）
if (/generate-blog\.mjs$/.test(process.argv[1] ?? '')) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
