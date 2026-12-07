/**
 * 読みもの（/blog）の自動投稿の置き場所：Vercel Blob（非公開のストア）。
 *
 * 2026-12-07 から（依頼者の方針）：GitHub のアカウントの制限で Actions も Vercel への push の通知も止まったため、
 * 毎日の記事を Git に書いて push する方式をやめ、Vercel の中で完結させる（Cron → 書く・検査 → ここへ保存 → ISR で表示）。
 * 手書きの記事（と、GitHub の方式で書いた自動投稿があればそれも）は、これまでどおり content/blog（Git）にある。
 * サイトは両方を読む（src/lib/blog.ts）。
 *
 * 置き方（pathname。ほかのサイトと同じ形）
 *   blog/posts/<YYYY-MM-DD>/<YYYY-MM-DD>-<slug>.md … 公開した記事。content/blog と同じ前付けつきの Markdown・同じファイル名
 *                                                  （そのまま content/blog に移せる）。上書きしない
 *   blog/locks/<YYYY-MM-DD>.json                 … その日の実行の鍵（同時に2つ動かさない。終われば消す。15分より古い鍵は止まった実行の残り）
 *   blog/runs/<YYYY-MM-DD>/<HHmmss>-<回>-<結果>[-<お題の id>].json … 毎回の実行の記録（公開・見送り・失敗の理由。
 *                                                  品質ゲートに落ちたお題は案と理由も。2026-12-07 朝の2回だけ「draft」）
 *   blog/runs/<YYYY-MM-DD>/<HHmmss>-topics-<added|skipped|failed>.json … お題の補充の記録（scripts/lib/auto-topics.mjs）
 *   blog/state/topics-auto.json                  … 自動で足したお題（足すだけで消さない）
 *   blog/locks/topics.json                       … お題を足している間の鍵
 * 日付は日本時間。
 *
 * 環境変数：BLOB_READ_WRITE_TOKEN（ストアをプロジェクトにつなぐと Vercel が入れる）
 */
import { BlobError, BlobNotFoundError, BlobPreconditionFailedError, del, get, head, list, put } from '@vercel/blob';

export const BLOB_TAG = 'blob-posts';
export const POSTS_PREFIX = 'blog/posts/';
export const DRAFTS_PREFIX = 'blog/drafts/';
export const LOCKS_PREFIX = 'blog/locks/';
export const RUNS_PREFIX = 'blog/runs/';

/**
 * @typedef {{ pathname: string; etag: string; uploadedAt: string; size: number }} BlobEntry
 * @typedef {{
 *   list(prefix: string): Promise<BlobEntry[]>;
 *   read(pathname: string, opts?: { fresh?: boolean }): Promise<string | null>;
 *   head(pathname: string): Promise<BlobEntry | null>;
 *   create(pathname: string, body: string, contentType: string): Promise<'created' | 'exists'>;
 *   replace(pathname: string, body: string, contentType: string, ifMatch: string): Promise<'replaced' | 'conflict'>;
 *   remove(pathname: string): Promise<void>;
 * }} BlobOps
 *   Blob の操作（本物は vercelBlobOps、試験は memoryBlobOps）。
 *   read の fresh は CDN のキャッシュを通さずに読む（鍵を読むとき）。create は無いときだけ作る（あれば 'exists'）。
 *   replace は ETag が同じときだけ書き換える（ほかの実行が先に書き換えていれば 'conflict'）。
 */

export const isBlobConfigured = () => Boolean(process.env.BLOB_READ_WRITE_TOKEN?.trim() || process.env.BLOB_STORE_ID?.trim());

/** 日本時間の日付 YYYY-MM-DD と時刻 HHmmss */
export const jstDate = (d = new Date()) => new Date(d.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10);
export const jstTime = (d = new Date()) => new Date(d.getTime() + 9 * 3600 * 1000).toISOString().slice(11, 19).replaceAll(':', '');

/** name はファイル名から .md を除いたもの（＝ URL の slug。`<日付>-<slug>`） */
export const postPath = (date, name) => `${POSTS_PREFIX}${date}/${name}.md`;
export const lockPath = (date) => `${LOCKS_PREFIX}${date}.json`;
export const slugFromPath = (p) => p.slice(p.lastIndexOf('/') + 1).replace(/\.md$/, '');

/** 実行の記録の置き場所。topicId はお題の id（英小文字・数字・ハイフン。generate-blog.mjs の topicIdOf） */
export const runPath = (date, time, slot, status, topicId) =>
  `${RUNS_PREFIX}${date}/${time}-${slot}-${status}${topicId && /^[a-z0-9-]+$/.test(topicId) ? `-${topicId}` : ''}.json`;

/** 実行の記録の名前を読む（形が違えば null） */
export function parseRunPath(p) {
  if (!p.startsWith(RUNS_PREFIX)) return null;
  const m = p
    .slice(RUNS_PREFIX.length)
    .match(/^(\d{4}-\d{2}-\d{2})\/(\d{6})-([a-z]+)-(published|skipped|draft|failed|added)(?:-([a-z0-9-]+))?\.json$/);
  return m ? { date: m[1], time: m[2], slot: m[3], status: m[4], topicId: m[5] } : null;
}

/** @returns {BlobEntry} */
const toEntry = (b) => ({
  pathname: b.pathname,
  etag: b.etag,
  uploadedAt: new Date(b.uploadedAt).toISOString(),
  size: b.size ?? 0,
});

/**
 * 本物の Vercel Blob（非公開）。記事は変えないので、キャッシュの時間は既定のまま。鍵と実行の記録だけ 60 秒
 * @returns {BlobOps}
 */
export function vercelBlobOps() {
  const access = 'private';
  const headOf = async (pathname) => {
    try {
      return toEntry(await head(pathname));
    } catch (e) {
      if (e instanceof BlobNotFoundError) return null;
      throw e;
    }
  };
  return {
    async list(prefix) {
      const out = [];
      let cursor;
      do {
        const r = await list({ prefix, cursor, limit: 1000 });
        out.push(...r.blobs.map(toEntry));
        cursor = r.hasMore ? r.cursor : undefined;
      } while (cursor);
      return out;
    },
    async read(pathname, opts) {
      const r = await get(pathname, { access, useCache: !opts?.fresh });
      if (!r || r.statusCode !== 200) return null;
      return await new Response(r.stream).text();
    },
    head: headOf,
    async create(pathname, body, contentType) {
      try {
        await put(pathname, body, {
          access,
          contentType,
          allowOverwrite: false,
          ...(pathname.startsWith(POSTS_PREFIX) ? {} : { cacheControlMaxAge: 60 }),
        });
        return 'created';
      } catch (e) {
        // 「This blob already exists」は BlobError で返る（白岩Works で 2026-12-07 に確かめた）。
        // 文言に頼り切らず、ほかの誤りでも、そこに物があれば「ある」と答える（送った直後に通信が切れて、SDK が再送したときなど）
        if (e instanceof BlobError && /already exists/i.test(e.message)) return 'exists';
        if (await headOf(pathname).catch(() => null)) return 'exists';
        throw e;
      }
    },
    async replace(pathname, body, contentType, ifMatch) {
      try {
        await put(pathname, body, { access, contentType, ifMatch, allowOverwrite: true, cacheControlMaxAge: 60 });
        return 'replaced';
      } catch (e) {
        if (e instanceof BlobPreconditionFailedError) return 'conflict';
        throw e;
      }
    },
    async remove(pathname) {
      await del(pathname);
    },
  };
}

/** 試験用（メモリーの中）。age で uploadedAt を過去にずらして「止まった実行の古い鍵」を作れる */
export function memoryBlobOps() {
  /** @type {Map<string, { body: string; etag: string; uploadedAt: string }>} */
  const files = new Map();
  let n = 0;
  const entry = (pathname) => {
    const f = files.get(pathname);
    return f ? { pathname, etag: f.etag, uploadedAt: f.uploadedAt, size: Buffer.byteLength(f.body) } : null;
  };
  const write = (pathname, body) => files.set(pathname, { body, etag: `"m${++n}"`, uploadedAt: new Date().toISOString() });
  return {
    files,
    age(pathname, ms) {
      const f = files.get(pathname);
      if (f) f.uploadedAt = new Date(Date.parse(f.uploadedAt) - ms).toISOString();
    },
    async list(prefix) {
      return [...files.keys()]
        .filter((p) => p.startsWith(prefix))
        .sort()
        .map((p) => entry(p));
    },
    async read(pathname) {
      return files.get(pathname)?.body ?? null;
    },
    async head(pathname) {
      return entry(pathname);
    },
    async create(pathname, body) {
      if (files.has(pathname)) return 'exists';
      write(pathname, body);
      return 'created';
    },
    async replace(pathname, body, _type, ifMatch) {
      if (files.get(pathname)?.etag !== ifMatch) return 'conflict';
      write(pathname, body);
      return 'replaced';
    },
    async remove(pathname) {
      files.delete(pathname);
    },
  };
}

/**
 * 少しずつ並べて読む（記事が数百本になっても、一度に数百の要求を出さない）
 * @template T, R
 * @param {T[]} items
 * @param {number} limit
 * @param {(item: T) => Promise<R>} fn
 * @returns {Promise<R[]>}
 */
export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k]);
      }
    }),
  );
  return out;
}
