/**
 * 読みもの（/blog）の毎日の自動投稿を Vercel の中で行う（2026-12-07 から本番。依頼者の方針）。
 *
 *   Vercel Cron → src/app/api/cron/daily-post/route.ts → runDailyPost（ここ）
 *     1. その日（日本時間）の自動投稿が Vercel Blob か content/blog（前付けに source: auto と date）にあれば、何もしない
 *     2. その日の鍵 blog/locks/<日付>.json を「無いときだけ作る」（同時に2つ動かさない。Vercel Cron は同じ回を2回呼ぶことがある）
 *     3. 店舗情報の二重管理を確かめる（scripts/check-shop-facts.mjs。GitHub Actions の「店舗情報の整合を確認」と同じ。ずれていたら書かない）
 *     4. 既存の記事（content/blog ＋ Blob）を読み、scripts/generate-blog.mjs の generateOne で書いて品質ゲートにかける
 *        （お題選び・プロンプト・モデル・ゲート・類似度・ファイルの形は GitHub Actions の方式とまったく同じ）
 *     5. 通れば、サイトと同じ形で読み戻せることを確かめて blog/posts/<日付>/<日付>-<slug>.md を置く（上書きしない）。
 *        落ちれば何も置かない（量を出すための記事は書かない。案と理由は実行の記録に残す）。どの場合も鍵を消す
 *
 * 置き方は scripts/lib/blog-blob.mjs。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';
import { checkShopFacts } from '../check-shop-facts.mjs';
import { MODEL, existingPosts, generateOne, ledgerEntry, topicIdOf } from '../generate-blog.mjs';
import { LOCKS_PREFIX, POSTS_PREFIX, RUNS_PREFIX, jstDate, jstTime, lockPath, mapLimit, parseRunPath, postPath, runPath, slugFromPath, vercelBlobOps } from './blog-blob.mjs';

/** 鍵がこれより古ければ、止まった実行の残りとみなす（関数の上限 maxDuration 800 秒より長く） */
export const LOCK_STALE_MS = 15 * 60 * 1000;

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

  /** その日に公開できなかった回数（実行の記録の draft・failed。予備の回が、朝に落ちたお題をもう一度選ばないように） */
  async failedRunsToday(today) {
    return (await this.ops.list(`${RUNS_PREFIX}${today}/`)).filter((e) => /^(draft|failed)$/.test(parseRunPath(e.pathname)?.status ?? '')).length;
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

/**
 * 1日1本の自動投稿（Vercel Cron から）。
 *   status: published（公開した）| skipped（その日の記事がある・実行中）| draft（品質ゲートに落ちた。何も置かない）
 *         | failed（API の失敗・お題切れ・店舗情報のずれ・保存の失敗）| dry-run（書いて検査しただけ）
 * @param {{ store: BlobStore; today?: string; offset?: number; dryRun?: boolean; timeoutMs?: number;
 *           log?: (m: string) => void; readSource?: (rel: string) => string }} opts
 */
export async function runDailyPost({ store, today = jstDate(), offset = 0, dryRun = false, timeoutMs = 300_000, log = () => {}, readSource }) {
  const started = Date.now();
  const done = (r) => ({ model: MODEL, today, offset, ...r, durationMs: Date.now() - started });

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
    const r = await generateOne({ posted, today, offset, timeoutMs, log });
    const info = {
      intent: r.topic?.intent,
      topicId: r.topic ? topicIdOf(r.topic.intent) : undefined,
      remainingTopics: r.remaining,
      existingPosts: posted.length,
    };
    if (r.status === 'exhausted') return done({ status: 'failed', reason: r.errs[0], ...info });
    if (r.status === 'error') return done({ status: 'failed', reason: r.errs[0], ...info, ...(r.post ? { article: r.post } : {}) });
    if (r.status === 'rejected') {
      return done({ status: 'draft', reason: '品質ゲートを通らなかったため、記事を書き出しません。', errors: r.errs, ...info, article: r.post });
    }
    if (dryRun) return done({ status: 'dry-run', ...info, slug: r.name, title: r.post.title, chars: r.post.body.length, article: r.post });

    const saved = await store.save(r.name, r.text, today);
    if (!saved.saved) return done({ status: 'skipped', reason: saved.reason, ...info });
    return done({ status: 'published', ...info, slug: r.name, title: r.post.title, pathname: saved.pathname, chars: r.post.body.length });
  } catch (e) {
    return done({ status: 'failed', reason: String(e?.message ?? e).slice(0, 500) });
  } finally {
    await store.release(lock.ref);
  }
}

/**
 * 実行の記録を Blob に残す（失敗しても本体は止めない）。品質ゲートに落ちた日・失敗した日は案と理由も残す（人が読んで直せるように）
 * @param {import('./blog-blob.mjs').BlobOps} ops
 */
export async function recordRun(ops, slot, result, check) {
  if (result.status === 'dry-run') return null;
  const now = new Date();
  const { article, ...rest } = result;
  const body = { at: now.toISOString(), slot, ...rest, check, ...(result.status === 'published' ? {} : article ? { article } : {}) };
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
