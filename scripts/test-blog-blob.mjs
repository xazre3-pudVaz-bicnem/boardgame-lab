/**
 * 読みものの自動投稿（Vercel Cron ＋ Vercel Blob。2026-12-07 から本番）の端から端までの試験。外部には何も送らない。
 *
 *   npm run blog:test
 *
 * 偽の Claude API（この中の http サーバー。ANTHROPIC_BASE_URL で向ける）と、メモリーの中の Blob（memoryBlobOps）と、
 * 一時フォルダの content/blog（手書きの記事2本）で、本物の流れ（scripts/lib/blog-cron.mjs の runDailyPost →
 * scripts/generate-blog.mjs の generateOne → BlobStore）を動かす。日付は決まった値（今日の日付にも公開済みの記事にもよらない）。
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

/* ------------------------------------------------------------ 偽の Claude API */

const mock = { mode: 'good', calls: 0, models: [] };
const server = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    mock.calls++;
    try {
      mock.models.push(JSON.parse(raw).model);
    } catch {}
    if (mock.mode === 'error') {
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'boom' } }));
      return;
    }
    const article = mock.mode === 'bad' ? BAD : mock.mode === 'good2' ? GOOD2 : GOOD;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({
        id: 'msg_test',
        type: 'message',
        role: 'assistant',
        content: [{ type: 'text', text: JSON.stringify(article) }],
        stop_reason: 'end_turn',
        usage: { input_tokens: 1, output_tokens: 1 },
      }),
    );
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${server.address().port}`;
process.env.ANTHROPIC_API_KEY = 'test-key';
delete process.env.DRY_RUN_FIXTURE;
delete process.env.BLOB_READ_WRITE_TOKEN;
delete process.env.BLOB_STORE_ID;
delete process.env.CLAUDE_MODEL;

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
const { BlobStore, LOCK_STALE_MS, assertReadable, recordRun, runDailyPost, todaysGitAutoPost } = await import('./lib/blog-cron.mjs');
const { POSTS_PREFIX, LOCKS_PREFIX, lockPath, memoryBlobOps, parseRunPath, runPath } = await import('./lib/blog-blob.mjs');
const { checkShopFacts } = await import('./check-shop-facts.mjs');

const ops = memoryBlobOps();
const store = (dir = gitDir) => new BlobStore(ops, dir);
const posts = (day = DAY) => [...ops.files.keys()].filter((p) => p.startsWith(`${POSTS_PREFIX}${day}/`));
const locks = () => [...ops.files.keys()].filter((p) => p.startsWith(LOCKS_PREFIX));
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
  assert.equal(r1.status, 'published', JSON.stringify({ ...r1, article: undefined }));
  assert.equal(r1.slug, `${DAY}-rainy-day-switch`);
  assert.deepEqual(posts(), [`${POSTS_PREFIX}${DAY}/${DAY}-rainy-day-switch.md`]);
  assert.deepEqual(locks(), [], '鍵は消えている');
  const md = ops.files.get(posts()[0]).body;
  assert.equal(md, gen.buildPostFile({ ...GOOD, intent: r1.intent, category: GOOD.category }, DAY), 'GitHub の方式と同じファイルの中身');
  assert.match(md, /^source: auto$/m);
  assert.match(md, new RegExp(`^date: "${DAY}"$`, 'm'));
  assert.ok(!['ボードゲーム 2人 おすすめ', 'ボードゲーム 初心者 選び方'].includes(r1.intent), '手書きの記事のお題は選ばない');
  assert.equal(r1.model, 'claude-haiku-4-5-20251001', '既定のモデル（Haiku 4.5 のまま）');
  assert.deepEqual(mock.models, ['claude-haiku-4-5-20251001']);
  assert.equal(r1.existingPosts, 2);
  assert.match(r1.topicId, /^t[0-9a-f]{8}$/);
  ok(`品質ゲートを通る記事は Blob の記事になる（${posts()[0]}・お題「${r1.intent}」）`);

  // 1b. お題の選び方は GitHub の方式と同じ（日付のハッシュ。offset 0 のとき）
  const ledger = gen.existingPosts(gitDir);
  const { remaining, pick } = gen.pickTopic(ledger, DAY, 0);
  assert.equal(pick.intent, remaining[crypto.createHash('sha1').update(DAY).digest()[0] % remaining.length].intent);
  assert.equal(pick.intent, r1.intent);
  assert.notEqual(gen.pickTopic(ledger, DAY, 1).pick.intent, pick.intent, 'その日に落ちた回数だけ、次のお題にずらす');
  ok('お題の選び方は GitHub の方式と同じ（日付で決まる）・予備の回はずらせる');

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
  assert.equal(r3.status, 'published', JSON.stringify({ ...r3, article: undefined }));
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
  assert.equal(r5b.status, 'published', JSON.stringify({ ...r5b, article: undefined }));
  assert.deepEqual(locks(), [], '引き継いだ鍵も消える');
  ok('実行中の鍵があれば何もしない／15分より古い鍵は引き継いで公開する');

  // 6. 品質ゲートに落ちる案 → 何も置かない（draft）。理由と案を返す。鍵も消す
  clearDay();
  mock.mode = 'bad';
  const r6 = await runDailyPost({ store: store(), today: DAY });
  assert.equal(r6.status, 'draft', JSON.stringify({ ...r6, article: undefined }));
  assert.equal(posts().length, 0, '記事を置いていない');
  assert.deepEqual(locks(), []);
  assert.ok(r6.errors.some((e) => e.includes('おすすめ')), JSON.stringify(r6.errors));
  assert.ok(r6.errors.some((e) => e.includes('未確認の金額')), JSON.stringify(r6.errors));
  assert.equal(r6.article.title, GOOD.title, '案を返す（実行の記録に残す）');
  ok(`品質ゲートに落ちた案は置かない（${r6.errors.join('／')}）`);

  // 7. API の失敗 → 何も置かない（failed）。鍵も消す
  mock.mode = 'error';
  const r7 = await runDailyPost({ store: store(), today: DAY });
  assert.equal(r7.status, 'failed');
  assert.match(r7.reason, /生成に失敗しました: Claude API 500/);
  assert.equal(posts().length, 0);
  assert.deepEqual(locks(), []);
  ok(`API の失敗は何も置かない（${r7.reason.slice(0, 40)}…）`);
  mock.mode = 'good';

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

  // 11. 実行の記録：名前（結果・お題）と中身（下書きは案と理由）。その日に落ちた回数を数える
  for (const p of [...ops.files.keys()].filter((x) => x.startsWith('blog/runs/'))) ops.files.delete(p);
  const recorded = await recordRun(ops, 'main', r6);
  const parsed = parseRunPath(recorded);
  assert.equal(parsed.status, 'draft');
  assert.equal(parsed.slot, 'main');
  assert.equal(parsed.topicId, r6.topicId);
  const rec = JSON.parse(ops.files.get(recorded).body);
  assert.equal(rec.article.title, GOOD.title);
  assert.ok(rec.errors.length > 0);
  await ops.create(runPath(DAY, '104000', 'main', 'failed', 'tabc12345'), '{}', 'application/json');
  await ops.create(runPath(DAY, '104100', 'main', 'draft'), '{}', 'application/json');
  await ops.create(runPath(DAY, '154000', 'backup', 'published', 'tabc12345'), '{}', 'application/json');
  assert.equal(await store().failedRunsToday(DAY), 2);
  assert.equal(parseRunPath(`${POSTS_PREFIX}${DAY}/x.md`), null);
  ok(`実行の記録（${recorded}）・その日に落ちた回数を数えられる`);

  // 12. サイトと同じ読み方で読み戻せないものは置かない
  assert.throws(() => assertReadable('---\ntitle: ""\ndate: "2026-10-08"\nsource: auto\n---\n\n本文\n', DAY), /読み戻せません/);
  assert.throws(() => assertReadable(md, NEXT_DAY), /日付/);
  assertReadable(md, DAY);
  ok('サイトの読み方で読み戻せない記事・日付の違う記事は置かない');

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
