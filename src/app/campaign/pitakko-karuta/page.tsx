import type { Metadata } from 'next';
import Link from 'next/link';
import NewsImage from '@/components/NewsImage';
import { Breadcrumbs, Button, Container } from '@/components/ui';
import { campaignHref, PITAKKO_KARUTA as c } from '@/data/campaigns';
import { shop } from '@/data/shop';
import { breadcrumbSchema, buildMetadata, JsonLd } from '@/lib/seo';
import { getGame } from '@/lib/games';

/*
 * 店舗の常設キャンペーン「ピタッコカルタキャンペーン」（店舗の依頼、2026-12-17）。
 * 「当店ならではの取り組みとして、初めてサイトをご覧になる方にも魅力が伝わるように」。
 * 文面は src/data/campaigns.ts（店舗のLINEとチラシに書かれていることだけ）。画像は店舗が作ったチラシ。
 */

export const metadata: Metadata = buildMetadata({
  title: 'ピタッコカルタキャンペーン｜協力して完全クリアでプレイ料金が無料｜大阪・梅田中津 BODOlab.',
  description:
    '協力ワードゲーム「ピタッコカルタ」に挑戦する、BODOlab.の常設キャンペーン。5分以内に46枚すべて使えたら完全クリアで、参加者全員の当日のプレイ料金が無料。クリアできなくても次回使える「1時間無料券」をお渡しします。',
  path: campaignHref(c),
  keywords: ['ピタッコカルタ', 'ピタッコカルタ 大阪', 'ボードゲーム キャンペーン 大阪', 'ボードゲーム 梅田 無料'],
});

const crumbs = [{ name: 'ホーム', href: '/' }, { name: c.name }];

const H2 = 'text-[clamp(1.25rem,3vw,1.6rem)] leading-[1.45] font-bold text-ink';

export default function PitakkoKarutaCampaignPage() {
  const game = getGame(c.game.slug);
  const u = shop.pricing.unit.value;

  return (
    <>
      <JsonLd data={breadcrumbSchema(crumbs)} />

      <div className="bg-paper pt-24 pb-14 sm:pt-28 sm:pb-20">
        <Container size="narrow">
          <Breadcrumbs items={crumbs} />
          <p className="mt-6 inline-flex rounded-full bg-accent-wash px-3 py-1 text-[0.78rem] font-bold text-accent-ink">
            常設キャンペーン　いつでも挑戦できます
          </p>
          <h1 className="mt-3 text-[clamp(1.6rem,4.6vw,2.4rem)] leading-[1.35] font-bold text-ink">{c.name}</h1>
          <p className="mt-3 text-[clamp(1.05rem,2.6vw,1.25rem)] leading-[1.7] font-bold text-ink-soft">
            {c.catchPhrases.map((p) => (
              <span key={p} className="inline-block">
                {p}
              </span>
            ))}
          </p>

          <figure className="mt-8 overflow-hidden rounded-lg">
            <NewsImage
              name={c.images.banner}
              alt={c.images.bannerAlt}
              priority
              sizes="(max-width:768px) 92vw, 42rem"
              className="h-auto w-full"
            />
          </figure>

          <p className="mt-8 text-[1rem] leading-[2] text-ink-soft">{c.lead}</p>
          <p className="mt-4 text-[1rem] leading-[2] text-ink-soft">{c.history}</p>

          {/* 特典 */}
          <section aria-labelledby="rewards" className="mt-12">
            <h2 id="rewards" className={H2}>
              挑戦すると、もらえるもの
            </h2>
            <ul className="mt-6 grid gap-4 sm:grid-cols-2">
              {c.rewards.map((r, i) => (
                <li
                  key={r.when}
                  className={`rounded-xl border p-5 sm:p-6 ${i === 0 ? 'border-amber/50 bg-amber-wash' : 'border-line bg-white'}`}
                >
                  <p className="text-[0.85rem] font-bold text-ink-soft">{r.when}</p>
                  <p className="mt-2 text-[1.1rem] leading-[1.6] font-bold text-ink">{r.what}</p>
                  {r.note ? <p className="mt-2 text-[0.85rem] leading-[1.8] text-ink-soft">{r.note}</p> : null}
                </li>
              ))}
            </ul>
          </section>

          {/* チャレンジのルール */}
          <section aria-labelledby="rules" className="mt-12">
            <h2 id="rules" className={H2}>
              チャレンジのルール
            </h2>
            <ul className="mt-5 divide-y divide-line border-y border-line">
              {c.rules.map((r) => (
                <li key={r} className="py-3.5 text-[0.98rem] leading-[1.8] text-ink">
                  {r}
                </li>
              ))}
            </ul>
          </section>

          {/* どんなゲームか */}
          <section aria-labelledby="howto" className="mt-12">
            <h2 id="howto" className={H2}>
              ピタッコカルタって、どんなゲーム？
            </h2>
            <ol className="mt-5 space-y-3">
              {c.howTo.map((t, i) => (
                <li key={t} className="grid grid-cols-[2rem_1fr] gap-3 text-[0.98rem] leading-[1.9] text-ink-soft">
                  <span
                    aria-hidden="true"
                    className="mt-0.5 flex h-7 w-7 items-center justify-center rounded-full bg-cocoa text-[0.85rem] font-bold text-white"
                  >
                    {i + 1}
                  </span>
                  <span>{t}</span>
                </li>
              ))}
            </ol>
            <p className="mt-4 text-[0.95rem] leading-[1.9] text-ink">{c.howToNote}</p>
            {game ? (
              <p className="mt-3 text-[0.9rem] leading-[1.9] text-ink-soft">
                人数や対象年齢は、
                <Link href={`/games/${game.slug}`} className="prose-link">
                  ピタッコカルタのゲーム紹介
                </Link>
                をご覧ください。
              </p>
            ) : null}
          </section>

          {/* 店舗が作ったチラシ（2ページ） */}
          <section aria-labelledby="flyer" className="mt-12">
            <h2 id="flyer" className={H2}>
              キャンペーンのチラシ
            </h2>
            <div className="mt-6 grid gap-5 sm:grid-cols-2">
              <figure className="overflow-hidden rounded-lg border border-line">
                <NewsImage
                  name={c.images.flyer}
                  alt={c.images.flyerAlt}
                  sizes="(max-width:640px) 92vw, 21rem"
                  className="h-auto w-full"
                />
              </figure>
              <figure className="overflow-hidden rounded-lg border border-line">
                <NewsImage
                  name={c.images.howTo}
                  alt={c.images.howToAlt}
                  sizes="(max-width:640px) 92vw, 21rem"
                  className="h-auto w-full"
                />
              </figure>
            </div>
          </section>

          {/* 来店の案内 */}
          <section data-cv-pos="campaign" className="mt-12 rounded-xl border border-line bg-surface p-6 sm:p-8">
            <h2 className="text-[1.1rem] font-bold text-ink">挑戦しに来てください</h2>
            <p className="mt-3 text-[0.92rem] leading-[1.9] text-ink-soft">
              チャレンジは、スタッフの立ち会いのもとで行います。プレイ料金は1時間{u.normal}円（相席可は{u.share}
              円）です。
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Button href={shop.reservationUrl} variant="solid" external>
                ご来店予約
              </Button>
              <Button href={`/contact?type=other&about=${encodeURIComponent(c.name)}`} variant="outline">
                キャンペーンについて問い合わせる
              </Button>
            </div>
            <p className="mt-4 text-[0.82rem] leading-[1.8] text-ink-faint">
              <Link href="/system" className="prose-link">
                料金・ご利用案内
              </Link>
              ／
              <Link href="/access" className="prose-link">
                アクセス
              </Link>
            </p>
          </section>
        </Container>
      </div>
    </>
  );
}
