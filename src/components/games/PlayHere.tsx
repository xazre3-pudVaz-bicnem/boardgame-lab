import Link from 'next/link';
import { shop } from '@/data/shop';
import type { Game } from '@/lib/games';

/**
 * ゲーム詳細の、タイトルのすぐ下に置く「BODOlab.で遊べます」の案内と、予約・問い合わせのボタン。
 *
 * 検索から来た人の多くはゲーム名で探しているので、ページを開いてすぐに
 * 「ここで遊べる・いくら・どこ」と、予約・問い合わせのボタンが目に入るようにする
 * （店舗の依頼、2026-12-16：「問い合わせ等のボタンをタイトルの下に」）。
 *
 * 在庫は data/stock.json の記録だけを根拠にする。記録が無いゲームは、店舗がボドゲーマに「遊べるゲーム」として
 * 登録しているタイトルとして「遊べます」と書き、入れ替わりがあることと、事前に問い合わせる方法を添える。
 * 店内にある（在庫あり）とは言い切らない。
 *
 * 3人以上で遊ぶゲームには、1人や少人数で来ても相席で遊べることを添える
 * （人数が要るゲームを探している人向け。2026-12 のキーワード調査）。
 */

const BTN =
  'inline-flex min-h-12 items-center justify-center rounded-full px-4 text-center text-[0.88rem] font-semibold leading-tight transition-colors sm:px-7';
const BTN_SOLID = `${BTN} bg-cocoa text-white hover:bg-cocoa-deep`;
const BTN_OUTLINE = `${BTN} border border-cocoa/30 bg-white text-cocoa hover:border-cocoa`;

/** お問い合わせフォームへ。フォームの本文に、ゲーム名を入れた状態で開く（ContactForm.tsx） */
export const contactHrefFor = (game: Game) => `/contact?about=${encodeURIComponent(game.nameJa)}`;

export const stockCheckedText = (game: Game) =>
  game.stockCheckedAt ? `（${game.stockCheckedAt.replace(/-/g, '/')}時点）` : '';

export default function PlayHere({ game }: { game: Game }) {
  const u = shop.pricing.unit.value;
  const nakatsu = shop.access[0];
  const umeda = shop.access[1];

  if (game.stock === 'unavailable') {
    return (
      <section aria-labelledby="play-here" data-cv-pos="game-top" className="mt-6 rounded-xl border border-line bg-surface p-5 sm:p-6">
        <h2 id="play-here" className="text-[0.98rem] font-bold text-ink">
          現在このタイトルは店内にありません{stockCheckedText(game)}
        </h2>
        <p className="mt-2 text-[0.85rem] leading-[1.8] text-ink-soft">
          お取り寄せのご相談は承ります。店内で遊べるほかのゲームは、ボードゲーム一覧から探せます。
        </p>
        <div className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:gap-3">
          <Link href={contactHrefFor(game)} className={BTN_SOLID}>
            お取り寄せを相談
          </Link>
          <Link href="/games" className={BTN_OUTLINE}>
            ほかのゲームを探す
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section aria-labelledby="play-here" data-cv-pos="game-top" className="mt-6 rounded-xl border border-line bg-surface p-5 sm:p-6">
      <h2 id="play-here" className="text-[0.98rem] font-bold text-ink">
        {game.stock === 'available'
          ? `このゲームは、BODOlab.の店内で遊べます${stockCheckedText(game)}`
          : 'このゲームは、BODOlab.で遊べます'}
      </h2>
      <ul className="mt-2.5 space-y-1 text-[0.85rem] leading-[1.7] text-ink-soft">
        <li>
          料金は1時間{u.normal}円（相席可は{u.share}円）。ルールはスタッフが説明します。
        </li>
        <li>
          {nakatsu.station.replace('大阪メトロ御堂筋線 ', '')}から徒歩{nakatsu.minutes}分・{umeda.station.replace('阪急 ', '')}から徒歩
          {umeda.minutes}分
        </li>
        {game.players && game.players.min >= 3 ? (
          <li>
            {game.players.min}人から遊ぶゲームです。人数が足りなければ、受付で「相席可」を選ぶと、ほかのお客様と同じ卓で遊べます（
            <Link href="/scene/solo" className="prose-link">
              相席について
            </Link>
            ）。
          </li>
        ) : null}
      </ul>
      <div className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:gap-3">
        <a href={shop.reservationUrl} target="_blank" rel="noopener noreferrer" className={BTN_SOLID}>
          ご来店予約
        </a>
        <Link href={contactHrefFor(game)} className={BTN_OUTLINE} aria-label={`${game.nameJa}について問い合わせる`}>
          問い合わせる
        </Link>
      </div>
      <p className="mt-3 text-[0.78rem] leading-[1.7] text-ink-faint">
        {game.stock === 'available'
          ? '取り扱いは入れ替わることがあります。'
          : '取り扱いは入れ替わることがあるので、確実に遊びたい日は事前にお問い合わせください。'}
        {shop.links.line ? (
          <>
            <a href={shop.links.line} target="_blank" rel="noopener noreferrer" className="prose-link mx-0.5">
              公式LINE
            </a>
            でも聞けます。
          </>
        ) : null}
      </p>
    </section>
  );
}
