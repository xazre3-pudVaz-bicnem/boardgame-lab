import { timingSafeEqual } from 'node:crypto';
import { revalidatePath, revalidateTag } from 'next/cache';
import { AREAS } from '@/data/areas';
import gamesData from '@/data/games.json';
import { SCENES } from '@/data/scenes';
import { SITE_URL } from '@/data/shop';
import { CONDITIONS, genreList } from '@/lib/games';
import { setGames } from '../../../../../scripts/generate-blog.mjs';
import { recordTopicsRun, replenishTopics, runTopicsSlot } from '../../../../../scripts/lib/auto-topics.mjs';
import { BLOB_TAG, isBlobConfigured, jstDate } from '../../../../../scripts/lib/blog-blob.mjs';
import { BlobStore, recordRun, runDailyPost, summarizeRun, verifyPublishedPage } from '../../../../../scripts/lib/blog-cron.mjs';

/**
 * 読みもの（/blog）の毎日の自動投稿（Vercel Cron：vercel.json の crons）。**2026-12-07 から本番**
 * （GitHub のアカウントの制限で Actions と Vercel への push の通知が止まったため、Vercel の中で完結させる。依頼者の方針）。
 *
 *   毎日 9:20（日本時間）GET /api/cron/daily-post?slot=topics   … お題の補充。未使用のお題が30本未満なら Claude に候補を出させ、
 *                                                               機械で確かめて Blob の blog/state/topics-auto.json に足す（最大2回呼ぶ）。
 *                                                               30本以上なら API を呼ばずに skipped（scripts/lib/auto-topics.mjs）
 *   毎日 10:40           GET /api/cron/daily-post              … 書く → 品質ゲート（落ちたら理由を添えて最大2回書き直し）→ 通れば
 *                                                               Vercel Blob に保存＝公開 → 一覧・記事・sitemap.xml を描き直す。
 *                                                               落ちたお題は公開せず（下書きにもしない）、同じ回の中で別のお題を試す（最大3本・600 秒の予算の中で）
 *   予備 15:40           GET /api/cron/daily-post?slot=backup  … その日の記事が無ければ、その日まだ試していないお題で書く。
 *                                                               あれば本番のページで公開を確かめる（出ていなければ描き直しをもう一度指示する）
 *   ?dry=1 … 書いて検査するだけ（保存しない。案を応答に出す）
 *
 * 中身は GitHub Actions の方式（.github/workflows/blog.yml）と同じ：店舗情報の整合の確認 → scripts/generate-blog.mjs の
 * お題選び・生成・品質ゲート（scripts/lib/blog-cron.mjs の runDailyPost）。
 * 認証：Authorization: Bearer CRON_SECRET（Vercel Cron が自動で付ける）。手で動かすとき：`vercel crons run /api/cron/daily-post`
 * Cron は転送を追わない・失敗しても再試行しない → 予備の回。関数の上限はチームの Pro（Fluid compute）で 800 秒。
 * 毎回の結果は Vercel Blob の blog/runs/<日付>/<時刻>-<回>-<結果>-<お題>.json に残す（品質ゲートに落ちた日は案と理由も）。
 * ログは Vercel の Logs で "blog.daily" を検索。
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 800;

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const got = Buffer.from(req.headers.get('authorization') ?? '');
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

/**
 * 公開のサイトの URL（公開の確認に使う）。Vercel Cron はデプロイの URL（xxx-….vercel.app）を呼ぶ。
 * そこはチームの保護でログインの画面に転送されるので、本番のドメインで確かめる
 */
function publicOrigin(): string {
  return SITE_URL.replace(/\/+$/, '');
}

/**
 * サイトを描き直す（応答を返したあとに効く）。記事を読むのは一覧・記事・sitemap.xml だけ（トップなどは記事を出さない）なので、そこだけ。
 * - BLOB_TAG：Blob の一覧のキャッシュと、それを読んだページ
 * - /blog の layout：/blog と /blog/<slug> のすべて（ビルドの時に無かった slug の 404 も捨てる）
 * - /sitemap.xml（ファイルの形の URL は、パスと layout の両方で指示する）
 */
function refreshSite() {
  revalidateTag(BLOB_TAG);
  revalidatePath('/blog', 'layout');
  revalidatePath('/sitemap.xml');
  revalidatePath('/sitemap.xml', 'layout');
}

const log = (evt: Record<string, unknown>) => console.log(JSON.stringify({ evt: 'blog.daily', ...evt }));

type OwnedPage = { path: string; title?: string; keywords: string[] };

/** 人数・時間・型の一覧ページ（/games/<slug>）が受け持つ検索語 */
const CONDITION_KEYWORDS: Record<string, string[]> = {
  'for-two': ['2人 ボードゲーム', '2人専用 ボードゲーム', '2人用 ボードゲーム'],
  'for-groups': ['大人数 ボードゲーム', '6人以上 ボードゲーム', 'グループ ボードゲーム'],
  'short-play': ['短時間 ボードゲーム', '30分以内 ボードゲーム'],
  cooperative: ['協力 ボードゲーム', '協力型 ボードゲーム', '協力ゲーム'],
};

/**
 * 検索意図を受け持つページ（1つの検索意図＝1つの URL）。自動で足すお題が、これらのページと同じ検索意図にならないように確かめる
 * （scripts/lib/auto-topics.mjs の validateCandidates）。場面・エリア・条件・ジャンルのページはデータから作る
 */
function ownedPages(): OwnedPage[] {
  return [
    { path: '/', title: '大阪・中津のボードゲームプレイスペース＆ショップ', keywords: ['中津 ボードゲーム', '大阪 ボードゲーム プレイスペース', 'ボードゲームカフェ 大阪', 'ボードゲームカフェ 中津'] },
    { path: '/system', title: '料金・ご利用案内', keywords: ['ボードゲームカフェ 料金', 'ボードゲームカフェ 利用方法', 'ボードゲームカフェ 使い方'] },
    { path: '/access', title: 'アクセス・店舗情報', keywords: ['中津駅 ボードゲーム', 'ボードゲームカフェ アクセス'] },
    { path: '/faq', title: 'よくあるご質問', keywords: ['ボードゲームカフェ よくある質問'] },
    { path: '/shop', title: 'ボードゲームの販売｜遊んでから買える', keywords: ['大阪 ボードゲーム 販売', '中津 ボードゲームショップ', '梅田 ボードゲーム 購入', 'ボードゲーム 遊んでから買える', 'ボードゲーム 購入'] },
    { path: '/schedule', title: 'イベント・営業カレンダー', keywords: ['ボドゲ会', 'テストプレイ会', 'ボードゲーム 貸切'] },
    { path: '/part-timejob', title: 'アルバイト募集', keywords: ['ボードゲーム アルバイト'] },
    { path: '/games', title: 'ボードゲーム一覧｜人数・時間・ジャンルで探す', keywords: ['ボードゲーム 一覧', 'ボードゲーム 探す'] },
    ...CONDITIONS.map((c): OwnedPage => ({ path: `/games/${c.slug}`, title: c.heading, keywords: CONDITION_KEYWORDS[c.slug] ?? [c.heading] })),
    ...genreList().map((g): OwnedPage => ({ path: `/games/genre/${g.key}`, title: `${g.label}のボードゲーム`, keywords: [`${g.label} ボードゲーム`] })),
    ...SCENES.map((sc): OwnedPage => ({ path: `/scene/${sc.slug}`, title: sc.title.split('｜')[0], keywords: [sc.label] })),
    ...AREAS.map((a): OwnedPage => ({ path: `/area/${a.slug}`, title: a.title.split('｜')[0], keywords: a.keywords })),
  ];
}

export async function GET(req: Request) {
  if (!authorized(req)) return Response.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  if (!isBlobConfigured()) {
    log({ status: 'failed', reason: 'BLOB_READ_WRITE_TOKEN がありません' });
    return Response.json({ ok: false, error: 'BLOB_READ_WRITE_TOKEN がありません' }, { status: 500 });
  }
  const url = new URL(req.url);
  const param = url.searchParams.get('slot');
  const slot = param === 'backup' ? 'backup' : param === 'topics' ? 'topics' : 'main';
  const dryRun = url.searchParams.get('dry') === '1';

  setGames(gamesData.games);
  const store = new BlobStore();
  const today = jstDate();
  const owned = ownedPages();

  if (slot === 'topics') {
    // お題の補充だけ（記事は書かない）。結果は blog/runs/<日付>/<時刻>-topics-<added|skipped|failed>.json
    const r = await runTopicsSlot({ store, today, owned, log: (msg: string) => log({ slot, msg }) });
    log({ slot, ...r });
    await recordTopicsRun(store.ops, r);
    return Response.json({ ok: r.status !== 'failed', slot, ...r }, { status: r.status === 'failed' ? 500 : 200 });
  }

  // 選べるお題が無いときに、その場で1回だけお題を足す（書いて検査するだけの回では足さない）
  const replenish = async ({ posted }: { posted: unknown[]; today: string }) => {
    const r = await replenishTopics({ ops: store.ops, posted, today, owned, maxCalls: 1, log: (msg: string) => log({ slot, msg }) });
    await recordTopicsRun(store.ops, r, slot);
    return r;
  };
  const result = await runDailyPost({ store, today, dryRun, log: (msg: string) => log({ slot, msg }), ...(dryRun ? {} : { replenish }) });

  let check: { ok: boolean; url: string; detail: string } | undefined;
  if (result.status === 'published') {
    refreshSite();
  } else if (result.status === 'skipped' && !dryRun) {
    // その日の記事がある回：本番のページで公開を確かめる。出ていなければ、描き直しをもう一度指示する
    const todays = await store.todaysPost(today).catch(() => null);
    if (todays?.title) {
      check = await verifyPublishedPage(publicOrigin(), todays.slug, todays.title);
      if (!check.ok) {
        refreshSite();
        console.error(JSON.stringify({ evt: 'blog.verify', ...check }));
      }
    }
  }

  // 落ちた案の本文はログと応答に出さない（実行の記録にだけ残す）
  const rest = summarizeRun(result) as Record<string, unknown>;
  log({ slot, ...rest, check });
  if (!dryRun) await recordRun(store.ops, slot, result, check);

  // 案は、書いて検査するだけの回（dry）だけ応答に出す（ほかの回は Blob の実行の記録に残す）
  return Response.json(
    { ok: result.status !== 'failed' && (check?.ok ?? true), slot, ...rest, check, ...(dryRun ? { article: result.article } : {}) },
    { status: result.status === 'failed' ? 500 : 200 },
  );
}
