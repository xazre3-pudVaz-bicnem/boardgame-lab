import type { Metadata } from 'next';
import Hero from '@/components/home/Hero';
import ShareNow from '@/components/ShareNow';
import { About, Access, Campaign, ContactStrip, Events, Games, HowAndPrice, SceneLinks, Shop } from '@/components/home/Sections';
import { buildMetadata } from '@/lib/seo';

/*
 * その月の営業カレンダー（src/data/calendar.ts）を出しているので、1時間ごとに作り直す（ISR）。
 * 月が終わったカレンダーは currentCalendar が null を返すので、月が変わってから1時間以内に表示が切り替わる。
 */
export const revalidate = 3600;

/**
 * BODOlab. は飲食販売のないプレイスペース＆ショップなので、title や H1 では「カフェ」と名乗らない。
 * 「ボードゲームカフェ」で探している人向けには、description で実態を説明する。
 * 来店につながる検索で一番多いのは「ボードゲーム（カフェ） 梅田」（2026-12 のキーワード調査）なので、title にも梅田を入れる。
 */
export const metadata: Metadata = buildMetadata({
  title: 'BODOlab.（ボードゲームラボ）｜大阪・梅田中津のボードゲームプレイスペース＆ショップ',
  description:
    '大阪・梅田でボードゲームカフェを探している方へ。中津駅から徒歩3分、阪急大阪梅田駅から徒歩10分のBODOlab.は、飲食販売のないボードゲームのプレイスペース＆ショップです。1時間600円、ルールはスタッフが説明します。',
  path: '/',
});

export default function HomePage() {
  return (
    <>
      <Hero />
      {/*
        店舗の依頼（2026-12-17）：開いてすぐに連絡先へ（ヒーローの中ではなく、すぐ下）、
        常設のピタッコカルタキャンペーンを目立つように。
      */}
      <ContactStrip />
      <Campaign />
      {/* 店舗の相席カウンター（2026-11-12 依頼） */}
      <ShareNow variant="band" />
      <About />
      <Games />
      <Shop />
      <HowAndPrice />
      <Events />
      <Access />
      <SceneLinks />
    </>
  );
}
