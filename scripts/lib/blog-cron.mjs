/**
 * 読みもの（/blog）の毎日の自動投稿を Vercel の中で行う（2026-12-07 から本番。依頼者の方針）。
 *
 *   Vercel Cron → src/app/api/cron/daily-post/route.ts → runDailyPost（ここ）
 *     1. その日（日本時間）の自動投稿が Vercel Blob か content/blog（前付けに source: auto と date）にあれば、何もしない
 *     2. その日の鍵 blog/locks/<日付>.json を「無いときだけ作る」（同時に2つ動かさない。Vercel Cron は同じ回を2回呼ぶことがある）
 *     3. 店舗情報の二重管理を確かめる（scripts/check-shop-facts.mjs。GitHub Actions の「店舗情報の整合を確認」と同じ。ずれていたら書かない）
 *     4. 既存の記事（content/blog ＋ Blob）を読み、scripts/generate-blog.mjs の generateOne で書いて品質ゲートにかける
 *        （お題選び・プロンプト・モデル・ゲート・類似度・ファイルの形は GitHub Actions の方式とまったく同じ）。
 *        ゲートに落ちたら、落ちた理由を添えて同じお題を最大2回まで書き直させる（generate-blog.mjs の MAX_FIX_ROUNDS）
 *     5. 通れば、サイトと同じ形で読み戻せることを確かめて blog/posts/<日付>/<日付>-<slug>.md を置く（上書きしない）＝そのまま公開。
 *        書き直しても落ちたお題は公開しない・下書きとしても待たせない（2026-12-07 夜から。依頼者の指示「下書きせずにそのまま反映させて」）。
 *        同じ実行の中で別のお題を試す（最大 MAX_ATTEMPTS 本。時間の予算 RUN_BUDGET_MS の中で）。落ちた案と理由は実行の記録にだけ残す。
 *        どの場合も鍵を消す
 *     ・その日に試して落ちたお題は、その日はもう選ばない（予備の回は朝と別のお題で書く）
 *     ・選べるお題が無ければ、お題を1回だけ足してから続ける（scripts/lib/auto-topics.mjs。route から replenish で渡す）
 *
 * 置き方は scripts/lib/blog-blob.mjs。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';
import { checkShopFacts } from '../check-shop-facts.mjs';
import { CALL_TIMEOUT_MS, EFFORT, MODEL, existingPosts, generateOne, ledgerEntry, pickTopic, topicIdOf } from '../generate-blog.mjs';
import { readTopicsFile } from './auto-topics.mjs';
import { LOCKS_PREFIX, POSTS_PREFIX, RUNS_PREFIX, jstDate, jstTime, lockPath, mapLimit, parseRunPath, postPath, runPath, slugFromPath, vercelBlobOps } from './blog-blob.mjs';

/** 鍵がこれより古ければ、止まった実行の残りとみなす（関数の上限 maxDuration 800 秒より長く） */
export const LOCK_STALE_MS = 15 * 60 * 1000;
/** 1回の実行の時間の予算（関数の上限 maxDuration 800 秒の中で、保存・記録・描き直し・公開の確認の分を残す） */
export const RUN_BUDGET_MS = 600_000;
/** 1回の実行で試すお題の数の上限（1本ごとに書き直し MAX_FIX_ROUNDS 回つき） */
export const MAX_ATTEMPTS = 3;

/** 前付けの値を1つ読む（JSON の文字列ならほどく） */
function frontValue(raw, key) {
  const fm = raw.replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '';
  const v = fm.match(new RegExp(`^${key}:\\s*(.*)$`, 'm'))?.[1]?.trim() ?? '';
  try {
    const parsed = JSON.parse(v);
    if (typeof parsed === 'string') return parsed;
  } catch {}
  return v.replace(/^['"]|['"]$/g, '');
}

/** content/blog にある、その日の自動投稿（前付けに source: auto と date: "<日付>"）。GitHub の方式で書いたものと二重にしない */
export function todaysGitAutoPost(dir, today) {
  if (!fs.existsSync(dir)) return null;
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.md'))) {
    const raw = fs.readFileSync(path.join(dir, f), 'utf8');
    if (frontValue(raw, 'source') === 'auto' && frontValue(raw, 'date') === today) {
      return { slug: f.replace(/\.md$/, ''), title: frontValue(raw, 'title') };
    }
  }
  return null;
}

/**
 * サイト（src/lib/blog.ts の parsePost）と同じ読み方で読み戻せるか。読めなければ例外（置かない）。
 * サイトは gray-matter で読み、title・date・本文のどれかが空の記事を出さない
 */
export function assertReadable(text, today) {
  const { data, content } = matter(text);
  if (!String(data.title ?? '') || !String(data.date ?? '') || !content.trim()) throw new Error('サイトの読み方で記事を読み戻せません（title・date・本文）');
  if (String(data.date) !== today) throw new Error(`記事の日付（${data.date}）が今日（${today}）と違います`);
  if (data.source !== 'auto') throw new Error('前付けに source: auto がありません');
}

/**
 * Vercel Blob に書く。二重投稿の防ぎ（Vercel Cron は「同じ回を2回呼ぶことがある」「失敗しても再試行しない」）：
 *   1. その日（日本時間）の記事が Blob か content/blog にあれば、何もしない
 *   2. その日の鍵を「無いときだけ作る」。あれば、15分以内は実行中として何もしない。
 *      15分より古い鍵（関数の上限で止まった実行の残り）は、ETag が同じときだけ書き換えて引き継ぐ（2つが同時に引き継がない）
 *   3. 鍵を取ったあとと、保存の直前に、もう一度その日の記事を探す。記事は「無いときだけ作る」（上書きしない）
 * 鍵は runDailyPost の最後に必ず消す（予備の回がすぐやり直せる）。
 */
export class BlobStore {
  /**
   * @param {import('./blog-blob.mjs').BlobOps} [ops] 既定は本物の Vercel Blob（試験は memoryBlobOps）
   * @param {string} [gitDir] 既定は content/blog（試験は一時フォルダ）
   */
  constructor(ops = vercelBlobOps(), gitDir = path.join(process.cwd(), 'content/blog')) {
    this.ops = ops;
    this.gitDir = gitDir;
    this.runId = crypto.randomUUID();
  }

  /**
   * content/blog の記事（お題の台帳・重複の判定に使う）。
   * 1本も読めなければ止める：関数の中に content/blog が無い（next.config.ts の outputFileTracingIncludes の漏れ）と、
   * 手書きの記事のお題をもう一度書いてしまうため
   */
  gitPosts() {
    const posts = fs.existsSync(this.gitDir) ? existingPosts(this.gitDir) : [];
    if (!posts.length) throw new Error(`content/blog の記事を読めません（${this.gitDir}）。関数にファイルが入っていない可能性があります`);
    return posts;
  }

  /** Blob の記事（ledgerEntry の形） */
  async blobPosts() {
    const entries = (await this.ops.list(POSTS_PREFIX)).filter((e) => e.pathname.endsWith('.md'));
    const texts = await mapLimit(entries, 8, (e) => this.ops.read(e.pathname));
    const out = [];
    entries.forEach((e, k) => {
      if (texts[k] !== null) out.push(ledgerEntry(`${slugFromPath(e.pathname)}.md`, texts[k]));
    });
    return out;
  }

  /** 既存の記事（content/blog ＋ Blob。同じ名前は content/blog を優先）。generate-blog.mjs の existingPosts と同じ形 */
  async listExisting() {
    const git = this.gitPosts();
    const seen = new Set(git.map((p) => p.slug));
    return [...git, ...(await this.blobPosts()).filter((p) => !seen.has(p.slug))];
  }

  /** その日の自動投稿（Blob → content/blog の順に探す）。公開の確認と二重投稿の防ぎに使う */
  async todaysPost(today) {
    const entries = (await this.ops.list(`${POSTS_PREFIX}${today}/`)).filter((e) => e.pathname.endsWith('.md'));
    for (const e of entries) {
      const raw = await this.ops.read(e.pathname);
      // 読めない記事でも「その日の記事がある」には数える（二重投稿にしない）
      return { slug: slugFromPath(e.pathname), title: raw ? frontValue(raw, 'title') : '', source: 'blob' };
    }
    const local = todaysGitAutoPost(this.gitDir, today);
    return local ? { ...local, source: 'local' } : null;
  }

  /**
   * その日に試して公開できなかったお題の id（実行の記録の名前と、記録の中の attempts から）。
   * 同じ日には同じお題を書き直さない（予備の回は朝と別のお題で書く）。翌日からはまた選べる
   */
  async triedTopicsToday(today) {
    const ids = new Set();
    for (const e of await this.ops.list(`${RUNS_PREFIX}${today}/`)) {
      const r = parseRunPath(e.pathname);
      if (!r || r.slot === 'topics' || !/^(draft|failed)$/.test(r.status)) continue;
      if (r.topicId) ids.add(r.topicId);
      const raw = await this.ops.read(e.pathname, { fresh: true }).catch(() => null);
      try {
        for (const a of JSON.parse(raw ?? '{}').attempts ?? []) if (a?.topicId) ids.add(a.topicId);
      } catch {}
    }
    return ids;
  }

  /** 自動で足したお題（Blob の blog/state/topics-auto.json。無ければ空）。形が崩れていれば例外 */
  async autoTopics() {
    return (await readTopicsFile(this.ops)).data.topics;
  }

  /** @returns {Promise<{ ok: true; ref: string; reused: boolean } | { ok: false; reason: string }>} */
  async acquireLock(today) {
    const done = await this.todaysPost(today);
    if (done) return { ok: false, reason: `今日の自動投稿は公開済みです（${done.slug}）` };
    const lock = await this.takeLock(today);
    if (!lock.ok) return lock;
    // 鍵を取る間に、ほかの実行が公開を終えて鍵を消していた場合
    const again = await this.todaysPost(today);
    if (again) {
      await this.release(lock.ref);
      return { ok: false, reason: `今日の自動投稿は公開済みです（${again.slug}）` };
    }
    return lock;
  }

  async takeLock(today) {
    const p = lockPath(today);
    const body = JSON.stringify({ runId: this.runId, startedAt: new Date().toISOString() });
    if ((await this.ops.create(p, body, 'application/json')) === 'created') return { ok: true, ref: p, reused: false };
    const held = await this.ops.head(p);
    if (!held) {
      // ちょうど前の実行が終わって消した
      if ((await this.ops.create(p, body, 'application/json')) === 'created') return { ok: true, ref: p, reused: false };
      return { ok: false, reason: '同じ時刻に別の実行が始まったため、こちらは止めました' };
    }
    if (Date.now() - Date.parse(held.uploadedAt) < LOCK_STALE_MS) {
      // 自分が置いた鍵が、送り直しで「すでにある」と返った場合は、自分の鍵
      const raw = await this.ops.read(p, { fresh: true }).catch(() => null);
      if (raw?.includes(this.runId)) return { ok: true, ref: p, reused: false };
      return { ok: false, reason: '今日の自動投稿が実行中です' };
    }
    if ((await this.ops.replace(p, body, 'application/json', held.etag)) === 'replaced') return { ok: true, ref: p, reused: true };
    return { ok: false, reason: '同じ時刻に別の実行が始まったため、こちらは止めました' };
  }

  /** 記事を置く（上書きしない）。置かなかったときは saved: false と理由 */
  async save(name, text, today) {
    const done = await this.todaysPost(today);
    if (done) return { saved: false, reason: `保存の直前に、同じ日の記事が見つかりました（${done.slug}）。ほかの実行が先に公開したため、こちらは保存しません` };
    assertReadable(text, today);
    const p = postPath(today, name);
    if ((await this.ops.create(p, text, 'text/markdown; charset=utf-8')) === 'exists') return { saved: false, reason: '同じファイルが既にあります。何もしません。' };
    return { saved: true, pathname: p };
  }

  async release(ref) {
    if (typeof ref !== 'string' || !ref.startsWith(LOCKS_PREFIX)) return;
    await this.ops.remove(ref).catch((e) => console.warn('[blog] 鍵を消せませんでした（15分たつと、次の実行が古い鍵として引き継ぎます）', e));
  }
}

const sumCost = (calls) => Math.round((calls ?? []).reduce((t, c) => t + (c?.costUsd ?? 0), 0) * 10000) / 10000;

/**
 * 1日1本の自動投稿（Vercel Cron から）。品質ゲートを全部通った記事だけを、そのまま公開する。
 *   1本目のお題が書き直しても落ちたら、同じ実行の中で別のお題を試す（最大 maxAttempts 本）。
 *   次のお題を始めるのは「経過 + 1.3 × それまでで一番長かった1本 + 60 秒 < 時間の予算（budgetMs）」のときだけ。
 *   その日にすでに試したお題は選ばない。選べるお題が無ければ replenish（お題を足す）を1回だけ呼んでから続ける。
 *   status: published（公開した）| skipped（その日の記事がある・実行中）
 *         | failed（どのお題も品質ゲートを通らなかった・API の失敗・お題切れ・店舗情報のずれ・保存の失敗）| dry-run（書いて検査しただけ）
 * 落ちた案と理由は attempts（お題ごとの経過・使った量・費用）に入れ、実行の記録（Blob の blog/runs/）にだけ残す。
 * @param {{ store: BlobStore; today?: string; dryRun?: boolean; budgetMs?: number; maxAttempts?: number; timeoutMs?: number;
 *           log?: (m: string) => void; readSource?: (rel: string) => string;
 *           replenish?: (a: { posted: any[]; today: string }) => Promise<any>; generate?: typeof generateOne }} opts
 * @returns {Promise<any>}
 */
export async function runDailyPost({
  store,
  today = jstDate(),
  dryRun = false,
  budgetMs = RUN_BUDGET_MS,
  maxAttempts = MAX_ATTEMPTS,
  timeoutMs = CALL_TIMEOUT_MS,
  log = () => {},
  readSource,
  replenish,
  generate = generateOne,
}) {
  const started = Date.now();
  const deadline = started + budgetMs;
  /** @type {any[]} */
  const attempts = [];
  /** @type {any} */
  let replenished;
  let note;
  /** @type {any} */
  let seasonDeferred;
  const done = (r) => ({
    model: MODEL,
    effort: EFFORT,
    today,
    ...r,
    attempts,
    calls: attempts.reduce((n, a) => n + a.calls.length, 0),
    costUsd: Math.round(attempts.reduce((t, a) => t + (a.costUsd ?? 0), 0) * 10000) / 10000,
    ...(replenished ? { replenished } : {}),
    ...(seasonDeferred ? { seasonDeferred: seasonDeferred.count, seasonDeferredTitles: seasonDeferred.titles } : {}),
    ...(note ? { note } : {}),
    durationMs: Date.now() - started,
  });

  const lock = await store.acquireLock(today).catch((e) => ({ ok: false, error: e }));
  if (!lock.ok) {
    if (lock.error) return done({ status: 'failed', reason: `その日の記事・鍵を確かめられませんでした：${String(lock.error?.message ?? lock.error).slice(0, 300)}` });
    return done({ status: 'skipped', reason: lock.reason });
  }
  try {
    // GitHub Actions の「店舗情報の整合を確認」の段と同じ。ずれていたら書かない
    const factErrors = readSource ? checkShopFacts(readSource) : checkShopFacts();
    if (factErrors.length) return done({ status: 'failed', reason: '店舗情報の二重管理がずれています。', errors: factErrors });

    const posted = await store.listExisting();
    let autoTopics = [];
    try {
      autoTopics = await store.autoTopics();
    } catch (e) {
      // 読めなくても、人が書いたお題では書ける。止めずに記録に残す
      note = `自動で足したお題を読めませんでした：${String(e?.message ?? e).slice(0, 200)}`;
      log(note);
    }
    const exclude = await store.triedTopicsToday(today).catch(() => new Set());
    const triedEarlierToday = exclude.size;
    let stop = '';

    for (let i = 0; i < maxAttempts; i++) {
      if (attempts.length) {
        const elapsed = Date.now() - started;
        const longest = Math.max(...attempts.map((a) => a.ms));
        if (elapsed + 1.3 * longest + 60_000 >= budgetMs) {
          stop = `時間の予算が足りないため、次のお題は試しませんでした（経過 ${Math.round(elapsed / 1000)} 秒・一番長かった1本 ${Math.round(longest / 1000)} 秒・予算 ${Math.round(budgetMs / 1000)} 秒）`;
          break;
        }
      }
      let { pick, seasonDeferred: deferredNow } = pickTopic(posted, today, 0, { exclude, autoTopics });
      seasonDeferred = { count: deferredNow.length, titles: deferredNow.slice(0, 5).map((t) => t.title) };
      if (!pick && replenish && !replenished) {
        log('選べるお題が無いため、お題を足してから続けます');
        const r = await replenish({ posted, today }).catch((e) => ({ status: 'failed', reason: String(e?.message ?? e).slice(0, 300) }));
        replenished = { status: r?.status, added: r?.added ?? 0, costUsd: r?.costUsd ?? 0, ...(r?.reason ? { reason: r.reason } : {}) };
        try {
          autoTopics = await store.autoTopics();
        } catch {}
        ({ pick } = pickTopic(posted, today, 0, { exclude, autoTopics }));
      }
      if (!pick) {
        stop = exclude.size ? '今日まだ試していないお題がありません（自動で足すお題も尽きています）' : '未執筆のお題がありません（自動で足すお題も尽きています）';
        break;
      }

      const t0 = Date.now();
      const r = await generate({ posted, today, timeoutMs, log, exclude, autoTopics, deadline });
      if (r.status === 'exhausted') {
        stop = r.errs[0];
        break;
      }
      const topic = r.topic ?? pick;
      const topicId = topicIdOf(topic.intent);
      exclude.add(topicId);
      const attempt = {
        topicId,
        intent: topic.intent,
        category: topic.category,
        source: topic.source === 'auto' ? 'auto' : 'curated',
        status: r.status === 'ok' ? 'passed' : r.status,
        ms: Date.now() - t0,
        calls: r.calls ?? [],
        costUsd: sumCost(r.calls),
        rounds: r.rounds ?? [],
        ...(r.status === 'ok' ? { title: r.post.title } : { errors: r.errs, ...(r.post ? { title: r.post.title, article: r.post } : {}) }),
      };
      attempts.push(attempt);
      if (r.status !== 'ok') {
        log(`お題「${topic.intent}」は公開しません（${r.status}）：${r.errs.slice(0, 4).join('／')}`);
        continue;
      }

      const info = { intent: topic.intent, topicId, topicSource: attempt.source, remainingTopics: r.remaining, existingPosts: posted.length, triedEarlierToday };
      if (dryRun) return done({ status: 'dry-run', ...info, slug: r.name, title: r.post.title, chars: r.post.body.length, article: r.post });
      const saved = await store.save(r.name, r.text, today);
      if (!saved.saved) return done({ status: 'skipped', reason: saved.reason, ...info });
      return done({ status: 'published', ...info, slug: r.name, title: r.post.title, pathname: saved.pathname, chars: r.post.body.length });
    }

    const last = attempts.at(-1);
    return done({
      status: 'failed',
      reason: attempts.length
        ? `${attempts.length}本のお題を試しましたが、どれも品質ゲートを通らなかった（または書けなかった）ため、公開しませんでした。${stop ? `（${stop}）` : ''}`
        : stop,
      ...(last ? { topicId: last.topicId, intent: last.intent, errors: last.errors } : {}),
      triedEarlierToday,
    });
  } catch (e) {
    return done({ status: 'failed', reason: String(e?.message ?? e).slice(0, 500) });
  } finally {
    await store.release(lock.ref);
  }
}

/** ログと応答に出す形（落ちた案の本文は出さない。実行の記録にだけ残す） */
export function summarizeRun(result) {
  const { article, attempts, ...rest } = result;
  return {
    ...rest,
    ...(attempts ? { attempts: attempts.map(({ article: _a, calls, ...a }) => ({ ...a, calls: calls?.length ?? 0 })) } : {}),
  };
}

/**
 * 実行の記録を Blob に残す（失敗しても本体は止めない）。品質ゲートに落ちたお題は、案と理由も残す（人が読んで直せるように）
 * @param {import('./blog-blob.mjs').BlobOps} ops
 */
export async function recordRun(ops, slot, result, check) {
  if (result.status === 'dry-run') return null;
  const now = new Date();
  // 落ちたお題の案と理由・使った量は attempts に入っている（公開した回にも、その前に落ちたお題があれば残す）
  const { article, ...rest } = result;
  const body = { at: now.toISOString(), slot, ...rest, check };
  const p = runPath(jstDate(now), jstTime(now), slot, result.status, result.topicId);
  await ops.create(p, JSON.stringify(body, null, 2), 'application/json').catch((e) => console.warn('[blog] 実行の記録を残せませんでした', e));
  return p;
}

/**
 * 公開した記事が、本番のページに出ているかを確かめる。/blog/<slug> が 200 で、転送で別のページへ移っていない、h1 が題名と同じ
 * （タグを外し、文字の参照を戻し、空白を落として比べる）。
 * Cron の中で使うのは「その日の記事がすでにある」回（予備の回・手で動かしたとき）だけ：
 * route handler の revalidateTag/revalidatePath は応答を返したあとに効くので、公開した回の中で開くと古いキャッシュを見てしまう。
 * origin は公開のドメイン（Cron が呼ぶデプロイの URL はチームの保護でログインの画面になる）
 */
const decode = (s) =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
export const normTitle = (s) => decode(s.replace(/<[^>]*>/g, '')).replace(/\s+/g, '');

export async function verifyPublishedPage(origin, slug, title, tries = 2) {
  const url = `${origin.replace(/\/+$/, '')}/blog/${encodeURIComponent(slug)}`;
  let detail = '';
  for (let i = 1; i <= tries; i++) {
    try {
      const res = await fetch(url, { redirect: 'follow', cache: 'no-store', headers: { 'user-agent': 'bodolab-blog-verify' }, signal: AbortSignal.timeout(20_000) });
      const html = await res.text();
      const pathname = new URL(res.url).pathname;
      const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? '';
      if (res.status === 200 && pathname === new URL(url).pathname && normTitle(h1) === normTitle(title)) return { ok: true, url, detail: `確認済み（${i} 回目）` };
      detail = `HTTP ${res.status}・最終 URL ${pathname}・h1「${normTitle(h1).slice(0, 40)}」`;
    } catch (e) {
      detail = String(e).slice(0, 200);
    }
    if (i < tries) await new Promise((r) => setTimeout(r, 5_000));
  }
  return { ok: false, url, detail };
}
