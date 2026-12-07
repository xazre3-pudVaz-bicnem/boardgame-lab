import { timingSafeEqual } from 'node:crypto';
import { revalidatePath, revalidateTag } from 'next/cache';
import gamesData from '@/data/games.json';
import { SITE_URL } from '@/data/shop';
import { setGames } from '../../../../../scripts/generate-blog.mjs';
import { BLOB_TAG, isBlobConfigured, jstDate, vercelBlobOps } from '../../../../../scripts/lib/blog-blob.mjs';
import { BlobStore, recordRun, runDailyPost, verifyPublishedPage } from '../../../../../scripts/lib/blog-cron.mjs';

/**
 * 読みもの（/blog）の毎日の自動投稿（Vercel Cron：vercel.json の crons）。**2026-12-07 から本番**
 * （GitHub のアカウントの制限で Actions と Vercel への push の通知が止まったため、Vercel の中で完結させる。依頼者の方針）。
 *
 *   毎日 10:40（日本時間）GET /api/cron/daily-post              … 書く → 品質ゲート → 通れば Vercel Blob に保存 → 一覧・記事・sitemap.xml を描き直す
 *   予備 15:40           GET /api/cron/daily-post?slot=backup  … その日の記事が無ければ書く（朝に落ちたお題は避ける）。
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

export async function GET(req: Request) {
  if (!authorized(req)) return Response.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  if (!isBlobConfigured()) {
    log({ status: 'failed', reason: 'BLOB_READ_WRITE_TOKEN がありません' });
    return Response.json({ ok: false, error: 'BLOB_READ_WRITE_TOKEN がありません' }, { status: 500 });
  }
  const url = new URL(req.url);
  const slot = url.searchParams.get('slot') === 'backup' ? 'backup' : 'main';
  const dryRun = url.searchParams.get('dry') === '1';

  setGames(gamesData.games);
  const store = new BlobStore();
  const today = jstDate();
  // その日に公開できなかった回数だけ、お題を先へずらす（読めなければ、ずらさないだけ。投稿は止めない）
  const offset = await store.failedRunsToday(today).catch(() => 0);
  const result = await runDailyPost({ store, today, offset, dryRun, log: (msg: string) => log({ slot, msg }) });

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

  const { article, ...rest } = result as typeof result & { article?: unknown };
  log({ slot, ...rest, check });
  if (!dryRun) await recordRun(vercelBlobOps(), slot, result, check);

  // 案は、書いて検査するだけの回（dry）だけ応答に出す（ほかの回は Blob の実行の記録に残す）
  return Response.json(
    { ok: result.status !== 'failed' && (check?.ok ?? true), slot, ...rest, check, ...(dryRun ? { article } : {}) },
    { status: result.status === 'failed' ? 500 : 200 },
  );
}
