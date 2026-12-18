import Photo from '@/components/Photo';
import { Container } from '@/components/ui';
import { activeSpecialHours, dateLabel, shop } from '@/data/shop';

/**
 * ファーストビュー。大きな店内写真と、短いコピーだけ。
 *
 * - 店舗の要望（のんびりできる、おしゃれなカフェのような雰囲気）に合わせ、明るい地に写真を大きく置く。
 *   背景の円・傾けた写真・波線のような飾りは置かない（Codex との検討で外した）。
 * - 指示によりヒーロー内にCTAボタンは置かない。予約導線はヘッダーと下の各セクションにある。
 * - 飲食の販売はないので「カフェ」とは名乗らない。
 * - 人の顔が写っている写真は使わない。
 *
 * スマホでは「見出し → 写真 → 業態と説明」の順に積み、写真が画面の上から200px前後で始まるようにする。
 * PCでは左に業態・見出し・説明、右に写真。
 *
 * 営業時間と料金（文字だけ）：店舗の依頼（2026-12-17）「トップページを開いてすぐに、利用料金・営業時間を確認できるように」。
 * スマホでは写真のすぐ下（説明文より前）、PCでは説明文の下に出す。ボタンやリンクは置かない（ヒーローにCTAを置かない指示）。
 * 電話・メール・フォームは、このすぐ下の欄（Sections.tsx の ContactStrip）と、スマホの画面の下のバー（Header.tsx）にある。
 * 年末年始のような、いつもと違う営業時間の期間は、終わるまでここにも出す（shop.hours.special）。
 */
/** 業態。スマホでは写真の下、PCでは見出しの上に出す（同じ文を2か所に置き、画面幅でどちらか一方だけ表示） */
const KIND = '大阪・中津のボードゲームプレイスペース＆ショップ';

export default function Hero() {
  return (
    <section className="bg-paper pt-24 pb-14 sm:pt-28 sm:pb-20">
      <Container size="wide">
        <div className="grid gap-x-14 gap-y-5 [grid-template-areas:'title'_'photo'_'text'] lg:grid-cols-[minmax(0,5fr)_minmax(0,9fr)] lg:grid-rows-[1fr_auto] lg:[grid-template-areas:'title_photo'_'text_photo']">
          <div className="self-end [grid-area:title]">
            <p className="mb-4 hidden text-[0.85rem] font-medium tracking-[0.06em] text-ink-soft lg:block">{KIND}</p>
            <h1 className="text-[2rem] leading-[1.45] font-bold text-ink [word-break:auto-phrase] sm:text-[2.6rem] lg:text-[2.6rem] xl:text-[3rem]">
              今日は、ゆっくり
              <br />
              ボードゲーム。
            </h1>
          </div>

          <div className="[grid-area:photo]">
            <div className="relative aspect-[4/3] overflow-hidden rounded-lg">
              <Photo name="room-empty" fill priority sizes="(max-width:1024px) 92vw, 62vw" className="object-cover" />
            </div>
          </div>

          <div className="flex max-w-md flex-col self-start [grid-area:text] lg:mt-6">
            <p className="mb-2 text-[0.85rem] font-medium tracking-[0.06em] text-ink-soft lg:hidden">{KIND}</p>
            <HoursAndPrice className="order-1 lg:order-2 lg:mt-7" />
            <p className="order-2 mt-5 text-[1rem] leading-[2] text-ink-soft lg:order-1 lg:mt-0">
              棚から気になる箱を選んで、テーブルでのんびり。ルールはスタッフが説明するので、はじめての方も手ぶらでどうぞ。
              店内で遊べるゲームを中心に、ボードゲームの販売もしています。
            </p>
          </div>
        </div>
      </Container>
    </section>
  );
}

/** 営業時間と料金。スマホの幅でも最初の画面に収まるように、2列の短い表にする */
function HoursAndPrice({ className = '' }: { className?: string }) {
  const wd = shop.hours.weekday.value;
  const we = shop.hours.weekend.value;
  const u = shop.pricing.unit.value;
  const special = activeSpecialHours();
  const cell = 'border-t border-line pt-2.5';
  const label = 'text-[0.75rem] font-bold tracking-[0.06em] text-ink-soft';
  const value = 'mt-1 text-[0.86rem] leading-[1.75] text-ink tabular-nums';
  const sub = 'block text-[0.78rem] text-ink-faint';

  return (
    <div className={className}>
      <dl className="grid grid-cols-2 gap-x-5">
        <div className={cell}>
          <dt className={label}>営業時間</dt>
          <dd className={value}>
            平日 {wd.open}–{wd.close}
            <br />
            {shop.hours.weekendNote} {we.open}–{we.close}
            <span className={sub}>{shop.hours.closedDays.value.join('・')}定休（祝日は営業）</span>
          </dd>
        </div>
        <div className={cell}>
          <dt className={label}>料金（1時間）</dt>
          <dd className={value}>
            {u.normal}円
            <br />
            相席可は{u.share}円
            <span className={sub}>1日の料金に上限あり</span>
          </dd>
        </div>
      </dl>
      {special.map((s) => (
        <p key={s.from} className="mt-3 rounded-md bg-amber-wash px-3.5 py-2.5 text-[0.82rem] leading-[1.7] text-amber-ink">
          <span className="block">
            <span className="font-bold">{s.label}</span>　{dateLabel(s.from)}〜{dateLabel(s.to)}
          </span>
          <span className="block">
            <span className="whitespace-nowrap">{s.open}–{s.close}の営業</span>
            {s.weekendPricing ? <span className="whitespace-nowrap">（土日祝の料金）</span> : null}
          </span>
        </p>
      ))}
    </div>
  );
}
