import type { NextConfig } from 'next';
import { redirects } from './src/lib/redirects';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // 親ディレクトリにも lockfile があるため、トレースの起点をこのプロジェクトに固定する
  outputFileTracingRoot: __dirname,
  /*
   * 読みもの（2026-12-07 から自動投稿は Vercel Blob）。一覧・記事・sitemap.xml は実行時にも描き直す（ISR）ので、
   * content/blog（手書きの記事）を関数に入れる。自動投稿の Cron は、店舗情報の整合の確認（scripts/check-shop-facts.mjs）で
   * shop.ts・faq.ts・generate-blog.mjs を文字として読むので、それも入れる。キーは「その文字を含むルート」に当たる（picomatch の contains）
   */
  outputFileTracingIncludes: {
    '/blog': ['./content/blog/**/*'],
    '/sitemap.xml': ['./content/blog/**/*'],
    '/api/cron/daily-post': [
      './content/blog/**/*',
      './src/data/shop.ts',
      './src/data/faq.ts',
      './scripts/generate-blog.mjs',
    ],
  },
  poweredByHeader: false,
  images: {
    formats: ['image/avif', 'image/webp'],
    deviceSizes: [360, 480, 640, 768, 1024, 1280, 1536, 1920],
    imageSizes: [96, 160, 240, 320, 420],
  },
  async redirects() {
    return redirects;
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
      /* 見出し用フォント。パスにバージョンが入っているので、長期キャッシュにしてよい。 */
      {
        source: '/fonts/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      /*
       * Vercel の *.vercel.app ではページを検索エンジンに載せない。
       * 本番ドメインと同じ内容が重複して登録されるのを、ホスト名で機械的に防ぐ。
       * NEXT_PUBLIC_SITE_URL の有無に関係なく効くので、環境変数の設定ミスにも耐える。
       * 本番ドメイン（www.boardgame-lab.com）にはこのヘッダーは付かない。
       */
      {
        source: '/:path*',
        has: [{ type: 'host', value: '(?<sub>.*)\.vercel\.app' }],
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }],
      },
    ];
  },
};

export default nextConfig;
