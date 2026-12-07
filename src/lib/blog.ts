import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';
import { unstable_cache } from 'next/cache';
import { cache } from 'react';
import { BLOB_TAG, POSTS_PREFIX, isBlobConfigured, mapLimit, slugFromPath, vercelBlobOps } from '../../scripts/lib/blog-blob.mjs';

/**
 * ブログ記事。2か所から読んで合わせる。
 *   content/blog/*.md … 手書きの記事（と、GitHub Actions の方式で書いた自動投稿）。ビルドに入る
 *   Vercel Blob       … 2026-12-07 からの自動投稿（blog/posts/<日付>/<日付>-<slug>.md。content/blog と同じ形）
 *
 * 記事は Vercel Cron（src/app/api/cron/daily-post）が scripts/generate-blog.mjs（Claude API）で1日1本まで書き、
 * 品質ゲートを通ったものだけを Blob に置く。置いたら一覧・記事・sitemap.xml を描き直す（ISR。push も再デプロイも要らない）。
 * GitHub のアカウントの制限で Actions と Vercel への push の通知が止まったため（2026-12-07 依頼者の方針）。
 *
 * お知らせ（/news）とは役割を分けている。
 *   /news … 店舗からの告知。過去の告知も日付つきで残す。
 *   /blog … 遊び方やエリアの読みもの。店舗の営業情報は断定せず /system へ誘導する。
 */

export type Post = {
  slug: string;
  title: string;
  description: string;
  date: string;
  updated?: string;
  category: string;
  tags: string[];
  /** 本文中で触れたゲームのslug。内部リンクに使う。 */
  games: string[];
  /** 記事の主題にしたクエリ。1記事1クエリで作り、重複を避ける。 */
  intent: string;
  body: string;
  /** 自動生成か手書きか。表示はしないが運用で見分けるために持つ。 */
  source: 'auto' | 'manual';
};

const DIR = path.join(process.cwd(), 'content/blog');

/** 記事ファイル1本を読む（content/blog と Blob で同じ）。title・date・本文のどれかが空なら null（出さない） */
export function parsePost(raw: string, slug: string): Post | null {
  const { data, content } = matter(raw);
  const post: Post = {
    slug,
    title: String(data.title ?? ''),
    description: String(data.description ?? ''),
    date: String(data.date ?? ''),
    updated: data.updated ? String(data.updated) : undefined,
    category: String(data.category ?? 'ボードゲームの楽しみ方'),
    tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
    games: Array.isArray(data.games) ? data.games.map(String) : [],
    intent: String(data.intent ?? ''),
    body: content.trim(),
    source: data.source === 'manual' ? 'manual' : 'auto',
  };
  return post.title && post.date && post.body ? post : null;
}

const byDateDesc = (a: Post, b: Post) => (a.date < b.date ? 1 : -1);

function readGit(): Post[] {
  const posts = fs.existsSync(DIR)
    ? fs
        .readdirSync(DIR)
        .filter((f) => f.endsWith('.md'))
        .map((file) => parsePost(fs.readFileSync(path.join(DIR, file), 'utf8'), file.replace(/\.md$/, '')))
        .filter((p): p is Post => p !== null)
    : [];
  // Vercel の上で1本も読めないのは、関数の中に content/blog が入っていないとき（next.config.ts の outputFileTracingIncludes）。
  // 手書きの記事が消えた一覧を描かないよう止める（ISR は前のページを出しつづける）
  if (!posts.length && process.env.VERCEL) throw new Error('[blog] content/blog の記事を読めません');
  return posts;
}

let gitCache: Post[] | null = null;
const gitPosts = () => (gitCache ??= readGit());

/**
 * Vercel Blob の記事。Next.js のキャッシュで包む：
 * - 一覧（list）はタグ BLOB_TAG・1時間。Cron が公開したら revalidateTag(BLOB_TAG) ですぐ捨てる
 * - 本文は pathname と ETag を鍵に持ちつづける（記事は上書きしない。変われば ETag が変わる＝別の鍵）
 */
const cachedBlobList = unstable_cache(async () => vercelBlobOps().list(POSTS_PREFIX), ['bodolab-blob-list-v1'], {
  tags: [BLOB_TAG],
  revalidate: 3600,
});
const cachedBlobText = unstable_cache(
  async (pathname: string, etag: string) => {
    void etag; // 鍵にだけ使う
    return vercelBlobOps().read(pathname);
  },
  ['bodolab-blob-text-v1'],
);

async function blobPosts(): Promise<Post[]> {
  if (!isBlobConfigured()) return [];
  let entries: { pathname: string; etag: string }[];
  let read: (pathname: string, etag: string) => Promise<string | null>;
  try {
    entries = await cachedBlobList();
    read = cachedBlobText;
  } catch (e) {
    // Next.js の外（スクリプト）では unstable_cache が使えない → そのまま読む
    if (!String(e).includes('incrementalCache missing')) {
      // 読めないときは投げる：実行時は ISR が前のページを出しつづけ、ビルド時は公開が止まる（前の本番がそのまま）。
      // 「記事が消えた一覧」を作って配らないため
      console.error('[blog] Vercel Blob の記事を読めませんでした', e);
      throw e;
    }
    const ops = vercelBlobOps();
    entries = await ops.list(POSTS_PREFIX);
    read = (pathname) => ops.read(pathname);
  }
  const files = entries.filter((e) => e.pathname.endsWith('.md'));
  const texts = await mapLimit(files, 8, (e) => read(e.pathname, e.etag));
  const posts: Post[] = [];
  files.forEach((e, k) => {
    const raw = texts[k];
    if (raw === null) return; // 一覧と読み出しの間に消された
    try {
      const p = parsePost(raw, slugFromPath(e.pathname));
      if (p) posts.push(p);
    } catch (err) {
      // 読めない記事は、その1本だけ外す（一覧全体は止めない）
      console.error(`[blog] Blob の記事を読めませんでした（${e.pathname}）`, err);
    }
  });
  return posts;
}

/**
 * 記事の読み出し口（一覧・記事・sitemap.xml はここだけを使う）。
 * content/blog ＋ Vercel Blob。同じ slug・同じ intent は content/blog を優先（Blob の記事を content/blog に移したときに二重にならない）。
 * 1回の描画の中では1回だけ読む（react の cache）
 */
export const getAllPosts = cache(async (): Promise<Post[]> => {
  const git = gitPosts();
  const slugs = new Set(git.map((p) => p.slug));
  const intents = new Set(git.map((p) => p.intent).filter(Boolean));
  const blob = (await blobPosts()).filter((p) => !slugs.has(p.slug) && !(p.intent && intents.has(p.intent)));
  return [...git, ...blob].sort(byDateDesc);
});

export async function getPost(slug: string): Promise<Post | null> {
  return (await getAllPosts()).find((p) => p.slug === slug) ?? null;
}

export async function postCategories(): Promise<{ name: string; count: number }[]> {
  const map = new Map<string, number>();
  for (const p of await getAllPosts()) map.set(p.category, (map.get(p.category) ?? 0) + 1);
  return [...map.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
}

/** 同じカテゴリ → 同じタグの順に近いものを選ぶ。 */
export async function relatedPosts(post: Post, limit = 3): Promise<Post[]> {
  return (await getAllPosts())
    .filter((p) => p.slug !== post.slug)
    .map((p) => ({
      p,
      score:
        (p.category === post.category ? 3 : 0) +
        p.tags.filter((t) => post.tags.includes(t)).length * 2 +
        p.games.filter((g) => post.games.includes(g)).length,
    }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || (a.p.date < b.p.date ? 1 : -1))
    .slice(0, limit)
    .map((x) => x.p);
}
