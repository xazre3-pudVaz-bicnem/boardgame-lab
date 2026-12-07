/**
 * 読みものの自動投稿（Vercel Cron ＋ Vercel Blob。2026-12-07 から本番）の端から端までの試験。外部には何も送らない。
 *
 *   npm run blog:test
 *
 * 偽の Claude API（この中の http サーバー。ANTHROPIC_BASE_URL で向ける。本物と同じストリーミングの形で返す）と、
 * メモリーの中の Blob（memoryBlobOps）と、一時フォルダの content/blog（手書きの記事）で、本物の流れ
 * （scripts/lib/blog-cron.mjs の runDailyPost → scripts/generate-blog.mjs の generateOne → BlobStore、
 *   scripts/lib/auto-topics.mjs のお題の補充）を動かす。日付は決まった値（今日の日付にも公開済みの記事にもよらない）。
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const ROOT = process.cwd();
const DAY = '2026-10-08';
const NEXT_DAY = '2026-10-09';

/* ------------------------------------------------------------ 記事の見本（品質ゲートを通る形） */

const GOOD = {
  title: '雨で予定が流れた日に、ボードゲームで過ごす時間の選び方',
  description:
    '雨で外の予定が流れた日に、屋内でボードゲームを楽しむための考え方をまとめました。人数と時間から候補を絞る方法や、はじめての人がいるときの進め方、出かける前に確かめたいことを紹介します。',
  slug: 'Rainy Day Switch',
  category: 'エリア',
  tags: ['雨の日', '過ごし方', '選び方'],
  games: [],
  body: [
    '## 雨の日は「予定を組み直す日」と考える',
    '',
    '雨で外の予定が流れると、気持ちまで沈みがちです。けれど、屋内で過ごす時間を最初から楽しみ方として選び直すと、一日の印象はかなり変わります。ボードゲームは、天気に左右されずに会話と手ざわりのある時間を作れる遊びのひとつです。',
    '',
    '予定が急に空いたときは、長く考え込むよりも、まず集まれる人数と使える時間をはっきりさせると決めやすくなります。そのうえで、遊ぶゲームの種類を絞り込んでいきます。',
    '',
    '## 人数と時間から候補を絞る',
    '',
    '最初に決めたいのは、何人で遊ぶかです。二人なのか、四人以上なのかで、向いている遊び方が大きく変わります。人数が決まったら、どれくらいの時間を使えるかを考えます。短い時間で何回か遊ぶのか、ひとつのゲームにじっくり取り組むのかで、選ぶものが違ってきます。',
    '',
    '当店のサイトでは、[ボードゲームの一覧](/games)から人数や時間の条件で探せます。条件は登録されている人数や時間の情報だけで並べたものなので、まずは候補を広く眺める使い方が向いています。',
    '',
    '## はじめての人がいるときの考え方',
    '',
    '集まった中にボードゲームに慣れていない人がいるときは、ルールの説明が短く済むものから始めると場が温まりやすくなります。一回目は勝ち負けよりも、仕組みに慣れることを目的にすると気楽です。',
    '',
    '慣れてきたら、少し考えどころの多いものに進むのもよいでしょう。同じ日のうちに段階を踏むと、最後まで全員が楽しみやすくなります。',
    '',
    '## 雨の日に出かける前に確かめたいこと',
    '',
    '出かける前には、営業日や料金の考え方を確かめておくと安心です。詳しくは[料金・ご利用案内](/system)にまとめています。お店までの道順は[アクセス](/access)のページで確認できます。',
    '',
    '雨の日の過ごし方を探しているなら、[雨の日の過ごし方](/scene/rainy-day)のページもあわせて読んでみてください。天気をきっかけに、いつもと違う遊び方に出会えるかもしれません。',
    '',
    '## まとめ',
    '',
    '雨で予定が流れた日は、人数と時間を先に決めると、遊ぶものを選びやすくなります。はじめての人がいれば説明の短いものから始め、慣れてきたら少しずつ広げていきましょう。',
  ].join('\n'),
};
/** 次の日の見本（GOOD と内容が違う。同じ本文だと「既存記事と内容が近すぎる」で落ちる） */
const GOOD2 = {
  title: '短い時間で遊べるボードゲームを選ぶときの考え方',
  description:
    '仕事帰りや待ち合わせの前など、使える時間が限られている日にボードゲームを遊ぶための考え方です。説明の長さ、終わりの見えやすさ、続けて遊べるかどうかという観点で整理しました。',
  slug: 'short-play-ideas',
  category: '遊び方',
  tags: ['短時間', '遊び方'],
  games: [],
  body: [
    '## 限られた時間でも満足できる理由',
    '',
    '仕事帰りに少しだけ寄りたい日や、待ち合わせまでのすきま時間には、長いゲームを広げる余裕がありません。そんな日でも、短く終わるゲームを選べば、遊んだという満足感はしっかり残ります。',
    '',
    '短いゲームは一回の勝負がすぐに決まるので、負けてもすぐに次の勝負へ移れます。何度も遊ぶうちに、ルールの理解も自然と深まっていきます。',
    '',
    '## 説明の長さを最初に見る',
    '',
    '時間が限られているときに意外と見落としやすいのが、ルール説明にかかる時間です。遊ぶ時間が短くても、説明が長ければ全体の時間は延びてしまいます。カードを数枚引いて出すだけ、のように手順が少ないものほど、すぐに始められます。',
    '',
    '[短い時間で遊べるゲームの一覧](/games/short-play)では、登録されている所要時間をもとに候補を並べています。所要時間の数字はあくまで目安なので、慣れるまでは少し長めに見積もると安心です。',
    '',
    '## 終わりが見えやすいかどうか',
    '',
    'もうひとつの目安は、ゲームの終わりがはっきりしているかどうかです。山札がなくなったら終わる、決まった回数だけ手番を回したら終わる、という仕組みなら、残り時間を気にしながらでも落ち着いて遊べます。',
    '',
    '反対に、誰かが条件を満たすまで続くタイプは、盛り上がるぶん終わりが読みにくくなります。帰る時間が決まっている日は、終わり方の仕組みにも目を向けてみてください。',
    '',
    '## 続けて何回も遊べるか',
    '',
    '短いゲームの楽しさは、同じ顔ぶれで何回も続けて遊べるところにもあります。一回目で仕組みをつかみ、二回目からは作戦を変えてみる、という遊び方ができると、短い時間でも密度の高いひとときになります。',
    '',
    '席を立つ時刻が人によって違う日は、途中で抜ける人がいても区切りよく終われるかどうかも気にしておきたいところです。一勝負ごとに結果がまとまるゲームなら、抜ける人を見送ってから、残った顔ぶれで新しく始め直せます。',
    '',
    '遊び終えたあとに、どこで迷ったか、どの手が効いたかを短く話してみるのもよい時間です。次に集まったときの話題にもなり、同じゲームでも前とは違う選び方を試したくなります。',
    '',
    '料金の考え方は[料金・ご利用案内](/system)に、よくある質問は[よくある質問](/faq)にまとめています。寄り道の予定に合わせて確かめてみてください。',
  ].join('\n'),
};
/** 品質ゲートに落ちる案（スタッフが確認していない「おすすめ」・未確認の金額） */
const BAD = { ...GOOD, body: `${GOOD.body}\n\nこのゲームはおすすめです。1回1,200円で遊べます。` };

/* ------------------------------------------------------------ 偽の Claude API（ストリーミング） */

/**
 * mode：good | good2 | bad | error（queue に積むと、その順に1回ずつ使う）。
 * お題の候補の呼び出し（応答の形に topics がある）には mock.topics を返す。
 * 応答は本物と同じ server-sent events（考えた跡の塊のあとに、文字の塊を2つに分けて送る）
 */
const mock = { mode: 'good', calls: 0, queue: [], requests: [], topics: [], usage: { input_tokens: 1000, output_tokens: 2000 } };
const sse = (res, obj) => {
  res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8' });
  const ev = (o) => res.write(`event: ${o.type}\ndata: ${JSON.stringify(o)}\n\n`);
  const text = JSON.stringify(obj);
  const half = Math.floor(text.length / 2);
  ev({ type: 'message_start', message: { id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content: [], stop_reason: null, usage: { input_tokens: mock.usage.input_tokens, output_tokens: 1 } } });
  ev({ type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } });
  ev({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: '{"考えた跡": true}' } });
  ev({ type: 'content_block_stop', index: 0 });
  ev({ type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } });
  ev({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: text.slice(0, half) } });
  ev({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: text.slice(half) } });
  ev({ type: 'content_block_stop', index: 1 });
  ev({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: mock.usage.output_tokens } });
  ev({ type: 'message_stop' });
  res.end();
};
const server = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    mock.calls++;
    let body = {};
    try {
      body = JSON.parse(raw);
    } catch {}
    mock.requests.push({ body, headers: req.headers });
    const mode = mock.queue.length ? mock.queue.shift() : mock.mode;
    if (mode === 'error') {
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'boom' } }));
      return;
    }
    if (body.output_config?.format?.schema?.properties?.topics) return sse(res, { topics: mock.topics });
    sse(res, mode === 'bad' ? BAD : mode === 'good2' ? GOOD2 : GOOD);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${server.address().port}`;
process.env.ANTHROPIC_API_KEY = 'test-key';
delete process.env.DRY_RUN_FIXTURE;
delete process.env.BLOB_READ_WRITE_TOKEN;
delete process.env.BLOB_STORE_ID;
delete process.env.CLAUDE_MODEL;
delete process.env.CLAUDE_EFFORT;
/** 1回の呼び出しの費用（Sonnet 5.5：入力 1000 × $2/100万 ＋ 出力 2000 × $10/100万） */
const CALL_COST = 0.022;
const near = (a, b) => Math.abs(a - b) < 1e-9;

/* ------------------------------------------------------------ 一時フォルダの content/blog（手書きの記事2本） */

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bodolab-blog-'));
const gitDir = path.join(tmp, 'content', 'blog');
fs.mkdirSync(gitDir, { recursive: true });
const manual = (date, intent, title, text) =>
  [
    '---',
    `title: ${JSON.stringify(title)}`,
    `description: ${JSON.stringify('試験用の手書きの記事です。')}`,
    `date: "${date}"`,
    'category: "選び方"',
    `intent: ${JSON.stringify(intent)}`,
    'tags: ["試験"]',
    'games: []',
    'source: manual',
    '---',
    '',
    `## ${title}`,
    '',
    text,
    '',
  ].join('\n');

// 手書きの記事の intent は、generate-blog.mjs の TOPICS にある2つ（そのお題は選ばれなくなる）
fs.writeFileSync(path.join(gitDir, '2026-01-10-manual-one.md'), manual('2026-01-10', 'ボードゲーム 2人 おすすめ', '試験の記事その一', '二人で遊ぶときの考え方を短くまとめた、試験用の本文です。'));
fs.writeFileSync(path.join(gitDir, '2026-01-11-manual-two.md'), manual('2026-01-11', 'ボードゲーム 初心者 選び方', '試験の記事その二', 'はじめての一本を選ぶときの考え方を短くまとめた、試験用の本文です。'));

const gen = await import('./generate-blog.mjs');
const { BlobStore, LOCK_STALE_MS, MAX_ATTEMPTS, assertReadable, recordRun, runDailyPost, summarizeRun, todaysGitAutoPost } = await import('./lib/blog-cron.mjs');
const { DRAFTS_PREFIX, POSTS_PREFIX, LOCKS_PREFIX, lockPath, memoryBlobOps, parseRunPath, runPath } = await import('./lib/blog-blob.mjs');
const auto = await import('./lib/auto-topics.mjs');
const { checkShopFacts } = await import('./check-shop-facts.mjs');

const ops = memoryBlobOps();
const store = (dir = gitDir, o = ops) => new BlobStore(o, dir);
const posts = (day = DAY, o = ops) => [...o.files.keys()].filter((p) => p.startsWith(`${POSTS_PREFIX}${day}/`));
const locks = (o = ops) => [...o.files.keys()].filter((p) => p.startsWith(LOCKS_PREFIX));
const clearDay = (day = DAY) => posts(day).forEach((p) => ops.files.delete(p));
const results = [];
const ok = (name) => results.push(`✓ ${name}`);

try {
  // 0. 店舗情報の整合（リポジトリの値）は通る。ずれた shop.ts では書かない
  assert.deepEqual(checkShopFacts(), [], 'リポジトリの shop.ts と generate-blog.mjs は一致している');
  const shopTs = fs.readFileSync(path.join(ROOT, 'src/data/shop.ts'), 'utf8');
  const brokenShop = (rel) =>
    rel === 'src/data/shop.ts'
      ? shopTs.replace(/weekday: v\(\{ open: '([\d:]+)'/, "weekday: v({ open: '19:00'")
      : fs.readFileSync(path.join(ROOT, rel), 'utf8');
  assert.notEqual(brokenShop('src/data/shop.ts'), shopTs, '試験用に shop.ts を書き換えられた');
  const c0 = mock.calls;
  const r0 = await runDailyPost({ store: store(), today: DAY, readSource: brokenShop });
  assert.equal(r0.status, 'failed');
  assert.match(r0.reason, /店舗情報の二重管理/);
  assert.ok(r0.errors.some((e) => e.includes('平日')), JSON.stringify(r0.errors));
  assert.equal(mock.calls, c0, 'Claude を呼んでいない');
  assert.deepEqual(locks(), [], '鍵は消えている');
  ok(`店舗情報がずれていれば書かない（${r0.errors[0]}）`);

  // 1. 公開：Blob の blog/posts/<日付>/<日付>-<slug>.md に、content/blog と同じ形で置く
  mock.mode = 'good';
  const r1 = await runDailyPost({ store: store(), today: DAY });
  assert.equal(r1.status, 'published', JSON.stringify(summarizeRun(r1)));
  assert.equal(r1.slug, `${DAY}-rainy-day-switch`);
  assert.deepEqual(posts(), [`${POSTS_PREFIX}${DAY}/${DAY}-rainy-day-switch.md`]);
  assert.deepEqual(locks(), [], '鍵は消えている');
  const md = ops.files.get(posts()[0]).body;
  assert.equal(md, gen.buildPostFile({ ...GOOD, intent: r1.intent, category: GOOD.category }, DAY), 'GitHub の方式と同じファイルの中身');
  assert.match(md, /^source: auto$/m);
  assert.match(md, new RegExp(`^date: "${DAY}"$`, 'm'));
  assert.ok(!['ボードゲーム 2人 おすすめ', 'ボードゲーム 初心者 選び方'].includes(r1.intent), '手書きの記事のお題は選ばない');
  assert.equal(r1.existingPosts, 2);
  assert.match(r1.topicId, /^t[0-9a-f]{8}$/);
  assert.equal(r1.topicSource, 'curated');
  ok(`品質ゲートを通る記事は Blob の記事になる（${posts()[0]}・お題「${r1.intent}」）`);

  // 1a. 書き手のモデル：Sonnet 5.5・effort high・ストリーミング・JSON の形（structured outputs）・temperature なし。費用を usage から出す
  const req1 = mock.requests.at(-1);
  assert.equal(r1.model, 'claude-sonnet-5-5');
  assert.equal(r1.effort, 'high');
  assert.equal(req1.body.model, 'claude-sonnet-5-5');
  assert.equal(req1.body.output_config.effort, 'high');
  assert.equal(req1.body.output_config.format.type, 'json_schema');
  assert.deepEqual(req1.body.output_config.format.schema.required, ['title', 'description', 'slug', 'category', 'tags', 'games', 'body']);
  assert.equal(req1.body.stream, true);
  assert.ok(!('temperature' in req1.body), 'Sonnet 5.5 には temperature を送らない（400 になる）');
  assert.equal(req1.body.max_tokens, 32000);
  assert.equal(req1.body.fallbacks, 'default');
  assert.equal(req1.headers['anthropic-beta'], 'server-side-fallback-2026-07-01');
  assert.equal(r1.calls, 1);
  assert.ok(near(r1.costUsd, CALL_COST), `費用 ${r1.costUsd}`);
  assert.deepEqual(r1.attempts[0].calls[0].usage, mock.usage, 'ストリームの usage（入力は message_start・出力は message_delta）');
  ok(`書き手は claude-sonnet-5-5（effort high・ストリーミング）。1回 US$${r1.costUsd}（usage から）`);

  // 1b. プロンプト：本文に名前を出してよいゲームの一覧（名前｜slug）・言葉の決まり・リンクの意味を渡す
  const prompt1 = req1.body.messages[0].content;
  assert.match(prompt1, /# 本文に名前を出してよいゲーム（この一覧のものだけ）/);
  const g0 = gen.gamePool(gen.TOPICS.find((t) => t.intent === r1.intent))[0];
  assert.ok(prompt1.includes(`- ${g0.nameJa}｜${g0.slug}｜`), '一覧の行は「名前｜slug｜…」');
  assert.match(prompt1, /"games" には、本文に名前を書いたゲームの slug を、一覧から写して全部入れる/);
  assert.match(prompt1, /おすすめ/);
  assert.ok(gen.gamePool(gen.TOPICS[0]).every((g) => !g.requiresBaseGame && !/[\/／]/.test(g.nameJa)), '単体で遊べない拡張・名前が2つある登録は渡さない');
  ok(`プロンプトにゲームの一覧（名前｜slug）と言葉の決まりを渡す（${prompt1.length}字）`);

  // 1c. お題の選び方は GitHub の方式と同じ（日付のハッシュ）。その日に試したお題は除ける
  const ledger = gen.existingPosts(gitDir);
  const { remaining, pick } = gen.pickTopic(ledger, DAY, 0);
  assert.equal(pick.intent, remaining[crypto.createHash('sha1').update(DAY).digest()[0] % remaining.length].intent);
  assert.equal(pick.intent, r1.intent);
  const skipped1 = gen.pickTopic(ledger, DAY, 0, { exclude: new Set([gen.topicIdOf(pick.intent)]) }).pick;
  assert.notEqual(skipped1.intent, pick.intent, 'その日に試したお題は選ばない');
  ok('お題の選び方は GitHub の方式と同じ（日付で決まる）・その日に試したお題は除ける');

  // 2. 同じ日の2回目は何もしない（Claude を呼ばない）。その日の記事を見つけられる
  const c2 = mock.calls;
  const r2 = await runDailyPost({ store: store(), today: DAY });
  assert.equal(r2.status, 'skipped');
  assert.match(r2.reason, /公開済み/);
  assert.equal(mock.calls, c2);
  const found = await store().todaysPost(DAY);
  assert.equal(found.slug, r1.slug);
  assert.equal(found.title, GOOD.title, '題名も読める（予備の回が本番の h1 と比べる）');
  ok(`同じ日の2回目は何もしない（${r2.reason}）`);

  // 3. 次の日：Blob の記事のお題は使用済みとして数える（お題の台帳は content/blog ＋ Blob）
  mock.mode = 'good2';
  const r3 = await runDailyPost({ store: store(), today: NEXT_DAY });
  mock.mode = 'good';
  assert.equal(r3.status, 'published', JSON.stringify(summarizeRun(r3)));
  assert.notEqual(r3.intent, r1.intent, '前の日に Blob に置いたお題は選ばない');
  assert.equal(r3.existingPosts, 3);
  ok(`次の日は別のお題（「${r3.intent}」）。既存の記事は content/blog 2本＋Blob 1本`);
  clearDay(NEXT_DAY);

  // 4. 同時に2つ動いても、公開は1本
  clearDay();
  const [a, b] = await Promise.all([runDailyPost({ store: store(), today: DAY }), runDailyPost({ store: store(), today: DAY })]);
  assert.deepEqual([a.status, b.status].sort(), ['published', 'skipped'], `${a.status}/${b.status}（${a.reason ?? ''}${b.reason ?? ''}）`);
  assert.equal(posts().length, 1);
  assert.deepEqual(locks(), []);
  ok(`同じ時刻に2つ動いても公開は1本（もう1つは「${(a.status === 'skipped' ? a : b).reason}」）`);

  // 5. 実行中の鍵があれば何もしない／15分より古い鍵は引き継ぐ
  clearDay();
  await ops.create(lockPath(DAY), JSON.stringify({ runId: 'other', startedAt: new Date().toISOString() }), 'application/json');
  const c5 = mock.calls;
  const r5a = await runDailyPost({ store: store(), today: DAY });
  assert.equal(r5a.status, 'skipped');
  assert.match(r5a.reason, /実行中/);
  assert.equal(mock.calls, c5);
  ops.age(lockPath(DAY), LOCK_STALE_MS + 60_000);
  const r5b = await runDailyPost({ store: store(), today: DAY });
  assert.equal(r5b.status, 'published', JSON.stringify(summarizeRun(r5b)));
  assert.deepEqual(locks(), [], '引き継いだ鍵も消える');
  ok('実行中の鍵があれば何もしない／15分より古い鍵は引き継いで公開する');

  // 6. 品質ゲートに落ちる案 → 理由を添えて2回書き直させ、それでも落ちたら別のお題（最大3本）。どれも落ちれば何も置かない（下書きにもしない）
  clearDay();
  mock.mode = 'bad';
  const c6 = mock.calls;
  const r6 = await runDailyPost({ store: store(), today: DAY });
  mock.mode = 'good';
  assert.equal(r6.status, 'failed', JSON.stringify(summarizeRun(r6)));
  assert.match(r6.reason, /3本のお題を試しましたが/);
  assert.equal(posts().length, 0, '記事を置いていない');
  assert.deepEqual([...ops.files.keys()].filter((p) => p.startsWith(DRAFTS_PREFIX)), [], '下書きも置かない');
  assert.deepEqual(locks(), []);
  assert.equal(r6.attempts.length, MAX_ATTEMPTS);
  assert.equal(new Set(r6.attempts.map((x) => x.topicId)).size, MAX_ATTEMPTS, '3本とも別のお題');
  assert.equal(mock.calls - c6, MAX_ATTEMPTS * (1 + gen.MAX_FIX_ROUNDS), '1本ごとに 書く＋書き直し2回');
  assert.ok(r6.attempts.every((x) => x.status === 'rejected' && x.rounds.length === 1 + gen.MAX_FIX_ROUNDS && x.article.title === BAD.title));
  assert.ok(r6.errors.some((e) => e.includes('おすすめ')), JSON.stringify(r6.errors));
  assert.ok(r6.errors.some((e) => e.includes('未確認の金額')), JSON.stringify(r6.errors));
  assert.ok(near(r6.costUsd, 9 * CALL_COST), `費用 ${r6.costUsd}`);
  const fixPrompt = mock.requests.at(-1).body.messages[0].content;
  assert.match(fixPrompt, /# 公開できなかった理由（機械の検査の結果）/);
  assert.match(fixPrompt, /「おすすめ」「オススメ」「一押し」「イチオシ」を一つ残らず消し/);
  assert.ok(fixPrompt.includes(JSON.stringify(BAD.title)), '前回の案を渡す');
  ok(`品質ゲートに落ちた案は書き直し2回＋別のお題2本でも落ちれば何も置かない（${r6.errors.slice(0, 2).join('／')}）`);

  // 6b. 書き直しで通れば、その案を公開する
  clearDay();
  mock.queue = ['bad', 'good'];
  const r6b = await runDailyPost({ store: store(), today: DAY });
  assert.equal(r6b.status, 'published', JSON.stringify(summarizeRun(r6b)));
  assert.equal(r6b.attempts.length, 1);
  assert.equal(r6b.attempts[0].status, 'passed');
  assert.equal(r6b.attempts[0].rounds.length, 1, '1回落ちて、書き直しで通った');
  assert.deepEqual(r6b.attempts[0].calls.map((x) => x.kind), ['write', 'fix']);
  ok('品質ゲートに落ちた案は、理由を添えた書き直しで通れば公開する');

  // 6c. 1本目のお題が書き直しても落ちたら、同じ回の中で2本目のお題を書いて公開する。落ちた案は実行の記録にだけ残る
  clearDay();
  mock.queue = ['bad', 'bad', 'bad', 'good'];
  const r6c = await runDailyPost({ store: store(), today: DAY });
  assert.equal(r6c.status, 'published', JSON.stringify(summarizeRun(r6c)));
  assert.deepEqual(r6c.attempts.map((x) => x.status), ['rejected', 'passed']);
  assert.notEqual(r6c.attempts[0].topicId, r6c.attempts[1].topicId);
  assert.equal(r6c.topicId, r6c.attempts[1].topicId);
  const sum6c = summarizeRun(r6c);
  assert.ok(!JSON.stringify(sum6c).includes(BAD.body.slice(-20)), 'ログと応答には落ちた案の本文を出さない');
  const rec6c = await recordRun(ops, 'main', r6c);
  assert.equal(parseRunPath(rec6c).status, 'published');
  const body6c = JSON.parse(ops.files.get(rec6c).body);
  assert.equal(body6c.attempts[0].article.title, BAD.title, '落ちた案と理由は実行の記録に残す');
  assert.ok(body6c.attempts[0].errors.length > 0);
  ops.files.delete(rec6c);
  ok('1本目のお題が落ちても、同じ回の中で別のお題を書いて公開する（落ちた案は実行の記録にだけ）');

  // 6d. 時間の予算：経過 + 1.3 × 一番長かった1本 + 60 秒 が予算を越えるなら、次のお題を始めない
  clearDay();
  mock.mode = 'bad';
  const r6d = await runDailyPost({ store: store(), today: DAY, budgetMs: 60_000 });
  mock.mode = 'good';
  assert.equal(r6d.status, 'failed');
  assert.equal(r6d.attempts.length, 1);
  assert.match(r6d.reason, /時間の予算が足りないため/);
  ok(`時間の予算が足りなければ次のお題を始めない（${r6d.reason.slice(0, 50)}…）`);

  // 6e. 予備の回：その日に落ちたお題（実行の記録の attempts）は選ばない
  clearDay();
  // 本物の記録は実行した日の日付の下に置かれる。試験の日付（DAY）の下に、朝の回の記録として置く
  const rec6 = runPath(DAY, '104000', 'main', 'failed', r6.topicId);
  await ops.create(rec6, JSON.stringify({ status: 'failed', attempts: r6.attempts }), 'application/json');
  const tried = await store().triedTopicsToday(DAY);
  for (const x of r6.attempts) assert.ok(tried.has(x.topicId), `${x.intent} は今日試したお題`);
  const r6e = await runDailyPost({ store: store(), today: DAY });
  assert.equal(r6e.status, 'published', JSON.stringify(summarizeRun(r6e)));
  assert.ok(!r6.attempts.some((x) => x.intent === r6e.intent), `朝に落ちたお題は選ばない（${r6e.intent}）`);
  assert.ok(r6e.triedEarlierToday >= MAX_ATTEMPTS);
  ops.files.delete(rec6);
  ok(`予備の回は、その日に落ちたお題を選ばない（「${r6e.intent}」で公開）`);

  // 7. API の失敗 → 何も置かない（failed）。鍵も消す
  clearDay();
  mock.mode = 'error';
  const r7 = await runDailyPost({ store: store(), today: DAY });
  mock.mode = 'good';
  assert.equal(r7.status, 'failed');
  assert.ok(r7.attempts.every((x) => x.status === 'error'));
  assert.match(r7.attempts[0].errors[0], /生成に失敗しました: Claude API 500/);
  assert.equal(posts().length, 0);
  assert.deepEqual(locks(), []);
  ok(`API の失敗は何も置かない（${r7.attempts[0].errors[0].slice(0, 40)}…）`);

  // 8. 書いて検査するだけ（dry）→ 置かない
  const r8 = await runDailyPost({ store: store(), today: DAY, dryRun: true });
  assert.equal(r8.status, 'dry-run');
  assert.equal(posts().length, 0);
  assert.deepEqual(locks(), []);
  ok('書いて検査するだけの回は何も置かない');

  // 9. content/blog にその日の自動投稿（GitHub の方式で書いたもの）があれば、何もしない
  const gitAuto = path.join(gitDir, `${DAY}-git-auto.md`);
  fs.writeFileSync(gitAuto, gen.buildPostFile({ ...GOOD, intent: 'ボードゲーム 短時間', category: '遊び方' }, DAY));
  assert.equal(todaysGitAutoPost(gitDir, DAY)?.slug, `${DAY}-git-auto`);
  const c9 = mock.calls;
  const r9 = await runDailyPost({ store: store(), today: DAY });
  assert.equal(r9.status, 'skipped');
  assert.equal(mock.calls, c9);
  fs.rmSync(gitAuto);
  ok('content/blog にその日の自動投稿があれば何もしない（GitHub の方式と二重にしない）');

  // 10. content/blog が読めない（関数にファイルが入っていない）→ 書かない
  const emptyDir = path.join(tmp, 'empty');
  fs.mkdirSync(emptyDir);
  const c10 = mock.calls;
  const r10 = await runDailyPost({ store: store(emptyDir), today: DAY });
  assert.equal(r10.status, 'failed');
  assert.match(r10.reason, /content\/blog の記事を読めません/);
  assert.equal(mock.calls, c10);
  assert.deepEqual(locks(), []);
  ok('content/blog が読めなければ書かない（手書きの記事のお題を書き直さない）');

  // 11. 実行の記録：名前（結果・お題）と中身（落ちたお題ごとの案と理由・使った量・費用）
  for (const p of [...ops.files.keys()].filter((x) => x.startsWith('blog/runs/'))) ops.files.delete(p);
  const recorded = await recordRun(ops, 'main', r6);
  const parsed = parseRunPath(recorded);
  assert.equal(parsed.status, 'failed');
  assert.equal(parsed.slot, 'main');
  assert.equal(parsed.topicId, r6.topicId);
  const rec = JSON.parse(ops.files.get(recorded).body);
  assert.equal(rec.attempts.length, MAX_ATTEMPTS);
  assert.equal(rec.attempts[0].article.title, BAD.title);
  assert.ok(rec.attempts[0].calls[0].usage.output_tokens > 0);
  assert.ok(rec.errors.length > 0);
  // 2026-12-07 朝の記録（draft）と、お題の補充の記録（added）も読める
  assert.equal(parseRunPath(runPath(DAY, '104000', 'main', 'draft', 'tabc12345')).status, 'draft');
  assert.equal(parseRunPath(runPath(DAY, '092000', 'topics', 'added')).status, 'added');
  await ops.create(runPath(DAY, '104000', 'main', 'draft', 'tabc12345'), '{}', 'application/json');
  assert.ok((await store().triedTopicsToday(DAY)).has('tabc12345'));
  assert.equal(parseRunPath(`${POSTS_PREFIX}${DAY}/x.md`), null);
  ok(`実行の記録（${recorded}）・その日に試したお題を記録から読める`);

  // 12. サイトと同じ読み方で読み戻せないものは置かない
  assert.throws(() => assertReadable('---\ntitle: ""\ndate: "2026-10-08"\nsource: auto\n---\n\n本文\n', DAY), /読み戻せません/);
  assert.throws(() => assertReadable(md, NEXT_DAY), /日付/);
  assertReadable(md, DAY);
  ok('サイトの読み方で読み戻せない記事・日付の違う記事は置かない');

  /* ---------------------------------------------------------- お題が尽きない（scripts/lib/auto-topics.mjs） */

  const facts = auto.factSheet();
  const factIds = [...facts.keys()];
  const fid = (prefix) => factIds.find((f) => f.startsWith(prefix));
  assert.ok(fid('shop:') && fid('mechanic:') && fid('genre:') && fid('players:'), '使ってよい事実は、店舗の事実とゲームの一覧から');
  const T = (intent, title, category, extra = {}) => ({ intent, title, category, searchIntent: `${title}について知りたい`, factsUsed: [fid('players:')], ...extra });
  const GOOD_CANDIDATES = [
    T('ボードゲーム 手番 待ち時間', '手番が回ってくるまでの時間を楽しむ考え方', '遊び方'),
    T('ボードゲーム 負けず嫌い 付き合い方', '負けが続いた日に気持ちを切り替えるヒント', '遊び方'),
    T('ボードゲーム 得点計算 苦手', '最後の得点計算が苦手な人のための見方', '用語', { factsUsed: [fid('mechanic:')] }),
  ];
  const { threshold, measuredMax } = auto.titleThreshold();
  assert.ok(threshold <= 0.5 && near(threshold, Math.min(measuredMax + 0.05, 0.5)));

  // A1. 候補の検査：形・重なり・知らない事実・禁止の言葉・数字・ゲームの名前・ほかのページの受け持ち
  const someGame = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/games.json'), 'utf8')).games.find(
    (g) => !g.requiresBaseGame && g.nameJa && [...g.nameJa].length >= 4 && !/[\/／：:]/.test(g.nameJa),
  );
  const OWNED = [{ path: '/shop', title: 'ボードゲームの販売', keywords: ['ボードゲーム 購入'] }];
  const BAD_CANDIDATES = [
    [T('ドラフト とは', 'カードを順に選び取る遊び方のしくみ', '用語'), /同じ検索意図/],
    [T('カード 取り合い 流れ', 'ドラフトという仕組みが面白い理由とは', '用語'), /題名が.*に近い/],
    [T('ボードゲーム 駐車場', '車で来るときに知っておきたいこと', 'エリア', { factsUsed: ['shop:parking'] }), /使ってよい事実にない/],
    [T('ボードゲーム 空き時間', '空き時間に遊ぶ', 'ニュース'), /カテゴリ「ニュース」/],
    [T('ボードゲーム 雑談 苦手', '雑談が苦手でも楽しめるおすすめの遊び方', '遊び方'), /お題に使わない言葉|禁止表現/],
    [T('ボードゲーム 季節 楽しみ方', 'クリスマスの集まりで遊ぶときの考え方', '遊び方'), /イベント・季節行事/],
    [T('ボードゲーム 練習 回数', '上達のための3つの練習の考え方', '遊び方'), /数字/],
    [T(`${someGame.nameJa} 遊び方`, `${someGame.nameJa}を遊ぶ前に知っておきたいこと`, '遊び方'), /ゲームの名前/],
    [T('ボードゲーム 購入', '買う前に確かめておきたいことのまとめ', '選び方'), /\/shop が受け持つ/],
    [T('ボードゲーム 時間配分', '遊ぶ時間の配分を考えるときのヒント', '遊び方', { factsUsed: [] }), /factsUsed が空/],
  ];
  const usedIds = new Set(gen.TOPICS.map((t) => gen.topicIdOf(t.intent)));
  const v = auto.validateCandidates([...GOOD_CANDIDATES, ...BAD_CANDIDATES.map(([c]) => c)], { existing: gen.TOPICS, usedIds, owned: OWNED });
  assert.deepEqual(v.accepted.map((x) => x.intent), GOOD_CANDIDATES.map((x) => x.intent), JSON.stringify(v.rejected.slice(0, 3)));
  assert.equal(v.rejected.length, BAD_CANDIDATES.length);
  BAD_CANDIDATES.forEach(([c, re], k) => assert.ok(v.rejected[k].reasons.some((r) => re.test(r)), `${c.intent}: ${v.rejected[k].reasons.join('／')}`));
  assert.ok(v.accepted.every((x) => x.source === 'auto' && x.createdAt && x.id === gen.topicIdOf(x.intent) && x.factsUsed.length));
  const dupAgain = auto.validateCandidates([GOOD_CANDIDATES[0]], { existing: [...gen.TOPICS, ...v.accepted], usedIds, owned: OWNED });
  assert.equal(dupAgain.accepted.length, 0, '同じ候補は2回足さない');
  ok(`お題の候補の検査：${BAD_CANDIDATES.length}種類の不合格を落とし、3本を採る（題名のしきい値 ${threshold}＝人が書いたお題どうしの最大 ${measuredMax}＋0.05）`);

  // A1b. 2026-12-07 の本番の補充で落ちた2本：仕組みの言葉の一部のゲーム名（ゲーム「セット」と「セットコレクション」）と、
  //      ほかのページの短い題名（「2人で遊ぶボードゲーム」）に「ボードゲーム」の語だけで近く見えたもの。どちらも採る。本物のゲーム名は落とす
  const FOR_TWO = [{ path: '/games/for-two', title: '2人で遊ぶボードゲーム', keywords: ['2人 ボードゲーム', '2人専用 ボードゲーム'] }];
  const hasSetGame = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/games.json'), 'utf8')).games.some((g) => g.nameJa === 'セット');
  const v2 = auto.validateCandidates(
    [
      T('ボードゲーム セットコレクション とは', 'セットコレクションという遊び。集める面白さの正体', '用語', { factsUsed: [fid('mechanic:')] }),
      T('ボードゲーム 喋らない 遊び方', 'しゃべらないで遊ぶボードゲーム。静かに楽しむ方法', '遊び方'),
      T('ボードゲーム 2人 ボードゲーム', '二人で遊ぶゲームの探し方を考える', '選び方'),
      ...(hasSetGame ? [T('セット 遊び方 コツ', 'セットを遊ぶ前に知っておきたいこと', '遊び方')] : []),
    ],
    { existing: gen.TOPICS, usedIds: new Set(usedIds), owned: FOR_TWO },
  );
  assert.deepEqual(v2.accepted.map((x) => x.intent), ['ボードゲーム セットコレクション とは', 'ボードゲーム 喋らない 遊び方'], JSON.stringify(v2.rejected));
  assert.ok(v2.rejected[0].reasons.some((r) => /\/games\/for-two が受け持つ/.test(r)), JSON.stringify(v2.rejected[0]));
  if (hasSetGame) assert.ok(v2.rejected[1].reasons.some((r) => r.includes('ゲームの名前「セット」')), JSON.stringify(v2.rejected[1]));
  assert.equal(auto.namedGame('セットコレクションとセット', ['セット'], ['セットコレクション']), 'セット', '仕組みの言葉の外に出てくれば数える');
  assert.equal(auto.namedGame('セットコレクションの考え方', ['セット'], ['セットコレクション']), null);
  ok('仕組みの言葉の一部のゲーム名（セットコレクションの「セット」）と、「ボードゲーム」の語だけの近さでは落とさない');

  // A2. 人が書いたお題が先。使い切ったら自動のお題を古い順に
  const autoA = { ...v.accepted[1], createdAt: '2026-12-01T00:00:00.000Z' };
  const autoB = { ...v.accepted[0], createdAt: '2026-12-02T00:00:00.000Z' };
  const p2 = gen.pickTopic(ledger, DAY, 0, { autoTopics: [autoB, autoA] });
  assert.ok(gen.TOPICS.includes(p2.pick), '人が書いたお題が残っていれば、そちらを選ぶ');
  assert.equal(p2.remaining.length, gen.TOPICS.length - 2 + 2);
  const allDir = path.join(tmp, 'all');
  fs.mkdirSync(allDir);
  gen.TOPICS.forEach((t, k) =>
    fs.writeFileSync(path.join(allDir, `2026-02-${String(k + 1).padStart(2, '0')}-t${k}.md`), manual('2026-02-01', t.intent, t.title, `${t.title}について試験用に書いた、短い本文の${k}番目です。`)),
  );
  const ledgerAll = gen.existingPosts(allDir);
  assert.equal(gen.pickTopic(ledgerAll, DAY, 0, { autoTopics: [autoB, autoA] }).pick.intent, autoA.intent, '自動のお題は古い順');
  assert.equal(gen.pickTopic(ledgerAll, DAY, 0).pick, null);
  ok('人が書いたお題が先・使い切ったら自動で足したお題を古い順に選ぶ');

  // A3. 未使用が30本以上なら、お題の補充の回は API を呼ばない（skipped）
  const opsT = memoryBlobOps();
  const twelve = Array.from({ length: 12 }, (_, k) => ({ ...autoA, intent: `試験 お題 ${k}`, id: gen.topicIdOf(`試験 お題 ${k}`) }));
  await opsT.create(auto.TOPICS_AUTO_PATH, JSON.stringify({ version: 1, topics: twelve }), 'application/json');
  const cA3 = mock.calls;
  const rA3 = await auto.runTopicsSlot({ store: store(gitDir, opsT), today: DAY });
  assert.equal(rA3.status, 'skipped', JSON.stringify(rA3));
  assert.equal(rA3.unusedBefore, 30);
  assert.equal(mock.calls, cA3, 'Claude を呼ばない');
  ok(`未使用のお題が30本以上なら API を呼ばない（${rA3.reason}）`);

  // A4. 30本未満なら補充する（最大2回呼ぶ）。足すだけで消さない・鍵は消す・記録を残す
  const opsU = memoryBlobOps();
  await opsU.create(auto.TOPICS_AUTO_PATH, JSON.stringify({ version: 1, topics: [autoA] }), 'application/json');
  mock.topics = [...GOOD_CANDIDATES, ...BAD_CANDIDATES.map(([c]) => c)];
  const cA4 = mock.calls;
  const rA4 = await auto.runTopicsSlot({ store: store(gitDir, opsU), today: DAY, owned: OWNED });
  assert.equal(rA4.status, 'added', JSON.stringify(rA4));
  assert.equal(mock.calls - cA4, auto.TOPICS_MAX_CALLS, '30本に届かないので2回まで呼ぶ（2回目の同じ候補は重なりで落ちる）');
  assert.equal(rA4.added, 2, '1本目の候補（autoA と同じ）は前に使ったので落ちる');
  const fileA4 = JSON.parse(opsU.files.get(auto.TOPICS_AUTO_PATH).body);
  assert.equal(fileA4.topics.length, 3, '前からあった1本を消さずに足す');
  assert.equal(fileA4.topics[0].intent, autoA.intent);
  assert.deepEqual(locks(opsU), [], 'お題の鍵は消えている');
  assert.ok(rA4.rejected.some((x) => x.reasons.some((r) => /前に使った|同じ検索意図/.test(r))));
  assert.equal(rA4.calls, 2);
  assert.ok(near(rA4.costUsd, 2 * CALL_COST));
  assert.equal(rA4.model, 'claude-sonnet-5-5');
  const reqA4 = mock.requests.at(-1);
  assert.equal(reqA4.body.output_config.effort, 'high');
  assert.ok(reqA4.body.messages[0].content.includes(fid('mechanic:')), 'プロンプトに使ってよい事実の id を渡す');
  const pathA4 = await auto.recordTopicsRun(opsU, rA4);
  assert.match(pathA4, /^blog\/runs\/\d{4}-\d{2}-\d{2}\/\d{6}-topics-added\.json$/);
  const recA4 = JSON.parse(opsU.files.get(pathA4).body);
  assert.equal(recA4.added, 2);
  assert.equal(recA4.accepted.length, 2);
  assert.ok(recA4.rejected.length >= BAD_CANDIDATES.length && recA4.rejected.every((x) => x.reasons.length));
  assert.ok(recA4.usage.length === 2 && typeof recA4.seconds === 'number');
  ok(`未使用が30本未満なら補充する（採用 ${rA4.added}・不採用 ${rA4.rejected.length}・呼び出し ${rA4.calls} 回・記録 ${pathA4}）`);

  // A5. 補充の鍵：実行中なら呼ばない・15分より古い鍵は引き継ぐ
  await opsU.create(auto.TOPICS_LOCK_PATH, JSON.stringify({ runId: 'other' }), 'application/json');
  const cA5 = mock.calls;
  const rA5 = await auto.replenishTopics({ ops: opsU, posted: ledger, today: DAY });
  assert.equal(rA5.status, 'skipped');
  assert.equal(mock.calls, cA5);
  opsU.age(auto.TOPICS_LOCK_PATH, auto.TOPICS_LOCK_STALE_MS + 60_000);
  mock.topics = [T('ボードゲーム 片付け 段取り', '遊び終わりの片付けを手早くする段取り', '遊び方')];
  const rA5b = await auto.replenishTopics({ ops: opsU, posted: ledger, today: DAY, maxCalls: 1 });
  assert.equal(rA5b.status, 'added', JSON.stringify(rA5b));
  assert.equal(JSON.parse(opsU.files.get(auto.TOPICS_AUTO_PATH).body).topics.length, 4);
  assert.deepEqual(locks(opsU), []);
  ok('お題の補充の鍵：実行中なら何もしない・15分より古い鍵は引き継ぐ');

  // A6. 生成の失敗 → failed の記録・何も書かない・鍵は消す
  const opsF = memoryBlobOps();
  mock.queue = ['error'];
  const rA6 = await auto.runTopicsSlot({ store: store(gitDir, opsF), today: DAY });
  assert.equal(rA6.status, 'failed');
  assert.match(rA6.reason, /Claude API 500/);
  assert.equal(opsF.files.has(auto.TOPICS_AUTO_PATH), false);
  assert.deepEqual(locks(opsF), []);
  assert.match(await auto.recordTopicsRun(opsF, rA6), /-topics-failed\.json$/);
  ok(`お題の生成に失敗したら何も書かない（${rA6.reason.slice(0, 40)}…）`);

  // A7. 投稿の回でお題が尽きていたら、その場で1回だけ補充してから、自動で足したお題で書いて公開する
  const opsP = memoryBlobOps();
  mock.topics = GOOD_CANDIDATES;
  const cA7 = mock.calls;
  const replenish = ({ posted }) => auto.replenishTopics({ ops: opsP, posted, today: DAY, owned: OWNED, maxCalls: 1 });
  const rA7 = await runDailyPost({ store: store(allDir, opsP), today: DAY, replenish });
  assert.equal(rA7.status, 'published', JSON.stringify(summarizeRun(rA7)));
  assert.equal(rA7.topicSource, 'auto');
  assert.equal(rA7.intent, GOOD_CANDIDATES[0].intent);
  assert.equal(rA7.replenished.status, 'added');
  assert.equal(rA7.replenished.added, 3);
  assert.equal(mock.calls - cA7, 2, 'お題の補充1回＋記事1本');
  assert.equal(JSON.parse(opsP.files.get(auto.TOPICS_AUTO_PATH).body).topics.length, 3);
  assert.match(opsP.files.get(posts(DAY, opsP)[0]).body, new RegExp(`^intent: ${JSON.stringify(GOOD_CANDIDATES[0].intent)}$`, 'm'));
  assert.deepEqual(locks(opsP), []);
  ok(`お題が尽きた日は、その場で補充して自動のお題「${rA7.intent}」で公開する`);

  // A8. 補充も失敗した日は、何も置かずに failed（鍵は全部消す）
  const opsQ = memoryBlobOps();
  mock.queue = ['error'];
  const rA8 = await runDailyPost({ store: store(allDir, opsQ), today: DAY, replenish: ({ posted }) => auto.replenishTopics({ ops: opsQ, posted, today: DAY, maxCalls: 1 }) });
  assert.equal(rA8.status, 'failed');
  assert.match(rA8.reason, /お題がありません/);
  assert.equal(rA8.replenished.status, 'failed');
  assert.equal(posts(DAY, opsQ).length, 0);
  assert.deepEqual(locks(opsQ), []);
  ok(`お題の補充も失敗した日は何も置かない（${rA8.reason}）`);

  // 13. GitHub の方式（node scripts/generate-blog.mjs）も、同じ中身のファイルを content/blog に書ける
  const cliRoot = path.join(tmp, 'cli');
  fs.mkdirSync(path.join(cliRoot, 'content', 'blog'), { recursive: true });
  fs.mkdirSync(path.join(cliRoot, 'src', 'data'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'src/data/games.json'), path.join(cliRoot, 'src/data/games.json'));
  for (const f of fs.readdirSync(gitDir)) fs.copyFileSync(path.join(gitDir, f), path.join(cliRoot, 'content', 'blog', f));
  const fixture = path.join(tmp, 'fixture.json');
  fs.writeFileSync(fixture, JSON.stringify(GOOD));
  const cli = spawnSync(process.execPath, [path.join(ROOT, 'scripts/generate-blog.mjs')], {
    cwd: cliRoot,
    env: { ...process.env, DRY_RUN_FIXTURE: fixture },
    encoding: 'utf8',
  });
  assert.equal(cli.status, 0, cli.stderr || cli.stdout);
  const written = fs.readdirSync(path.join(cliRoot, 'content', 'blog')).filter((f) => !f.startsWith('2026-01-'));
  assert.equal(written.length, 1, cli.stdout);
  assert.match(written[0], /^\d{4}-\d{2}-\d{2}-rainy-day-switch\.md$/);
  assert.match(fs.readFileSync(path.join(cliRoot, 'content', 'blog', written[0]), 'utf8'), /^source: auto$/m);
  ok(`GitHub の方式の CLI もそのまま動く（${written[0]}）`);
} finally {
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(results.join('\n'));
console.log(`\n${results.length} 件の試験に合格しました。`);
