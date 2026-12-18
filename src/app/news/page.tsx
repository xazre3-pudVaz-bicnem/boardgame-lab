import type { Metadata } from 'next';
import Link from 'next/link';
import NewsImage from '@/components/NewsImage';
import { Breadcrumbs, Button, Container, Chip, PageHeader } from '@/components/ui';
import { newsByDate } from '@/data/news';
import { shop } from '@/data/shop';
import { breadcrumbSchema, buildMetadata, itemListSchema, JsonLd } from '@/lib/seo';

export const metadata: Metadata = buildMetadata({
  title: 'お知らせ｜大阪・梅田中津のボードゲーム BODOlab.',
  description:
    'BODOlab.（ボードゲームラボ）からのお知らせ一覧です。年末年始の営業時間、常設のピタッコカルタキャンペーン、ボードゲーム福袋などをお知らせしています。',
  path: '/news',
  keywords: ['BODOlab お知らせ', 'ボードゲームラボ 営業時間', 'ボードゲームラボ 年末年始', 'ピタッコカルタ キャンペーン'],
});

const crumbs = [{ name: 'ホーム', href: '/' }, { name: 'お知らせ' }];

export default function NewsIndexPage() {
  const items = newsByDate();

  return (
    <>
      <JsonLd data={breadcrumbSchema(crumbs)} />
      <JsonLd
        data={itemListSchema(
          items.map((n) => ({ name: n.title, href: `/news/${encodeURIComponent(n.slug)}` })),
          'BODOlab. お知らせ一覧',
        )}
      />

      <PageHeader
        eyebrow="News"
        title="お知らせ"
        breadcrumbs={crumbs}
        lead="営業時間の変更やキャンペーン、販売についてのお知らせです。いつもの営業時間・料金は、ご利用案内のページをご覧ください。"
      />

      <section className="section-y bg-paper">
        <Container>
          <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((n, i) => (
              <li key={n.slug}>
                <Link
                  href={`/news/${encodeURIComponent(n.slug)}`}
                  className="group flex h-full flex-col overflow-hidden rounded-xl border border-line bg-white transition-all duration-300 hover:-translate-y-1 hover:border-cocoa/25 hover:shadow-[0_10px_30px_rgba(0,40,79,0.09)]"
                >
                  <div className="overflow-hidden bg-paper-2">
                    {n.cardImage || n.image ? (
                      <NewsImage
                        name={(n.cardImage ?? n.image)!}
                        // 一覧のカード用に切り出した画像は、すぐ下の見出しと同じ内容なので読み上げない
                        alt={n.cardImage ? '' : (n.imageAlt ?? '')}
                        priority={i < 3}
                        sizes="(max-width:640px) 92vw, (max-width:1024px) 46vw, 24rem"
                        className="h-44 w-full object-cover object-top transition-transform duration-700 ease-[var(--ease-out-expo)] group-hover:scale-[1.04]"
                      />
                    ) : (
                      // 店舗の告知画像が無いお知らせは、日付や時間を大きな文字で見せる（作った画像は使わない）
                      <div aria-hidden="true" className="flex h-44 flex-col items-center justify-center gap-1 bg-accent-wash text-accent-ink">
                        {(n.cardLines ?? [n.category]).map((l) => (
                          <span key={l} className="display text-[1.35rem] leading-tight font-bold tabular-nums">
                            {l}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-1 flex-col p-5">
                    <div className="flex items-center gap-3">
                      <time dateTime={n.date} className="display text-[0.72rem] text-ink-faint">
                        {n.date.replace(/-/g, '.')}
                      </time>
                      <Chip>{n.category}</Chip>
                    </div>
                    <h2 className="mt-2.5 line-clamp-2 text-[0.95rem] leading-snug font-semibold text-ink transition-colors group-hover:text-accent-ink">
                      {n.title}
                    </h2>
                    <p className="text-pretty mt-2.5 line-clamp-3 flex-1 text-[0.8rem] leading-[1.85] text-ink-soft">
                      {n.summary}
                    </p>
                    {n.superseded ? (
                      <p className="mt-3 text-[0.72rem] text-amber-ink">過去のお知らせ</p>
                    ) : null}
                  </div>
                </Link>
              </li>
            ))}
          </ul>

          <div className="mt-14 rounded-lg border border-line bg-white p-7 sm:p-9">
            <h2 className="display text-[1.1rem] text-ink">いまの営業情報をお探しですか？</h2>
            <p className="text-pretty mt-3 text-[0.88rem] leading-[1.95] text-ink-soft">
              現在の営業時間・定休日・料金は、ご利用案内のページにまとめています。
              臨時の営業変更は公式Xでお知らせしています。
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Button href="/system" variant="solid">
                料金・ご利用案内
              </Button>
              <Button href={shop.links.x} variant="outline" external>
                公式X
              </Button>
            </div>
          </div>

          <div className="mt-14">
            <Breadcrumbs items={crumbs} />
          </div>
        </Container>
      </section>
    </>
  );
}
