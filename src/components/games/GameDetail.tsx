import type { Metadata } from 'next';
import Link from 'next/link';
import GameImage from '@/components/GameImage';
import { GameGrid } from '@/components/GameCard';
import PlayHere, { buyHrefFor, ORDER_NOTE, stockCheckedText } from '@/components/games/PlayHere';
import NewsImage from '@/components/NewsImage';
import { campaignForGame, campaignHref } from '@/data/campaigns';
import { Breadcrumbs, Button, Chip, Container } from '@/components/ui';
import { abs, shop, SITE_URL } from '@/data/shop';
import { ageText, CONTENT_TYPE_LABEL, type Game, getGame, RELATED_LABEL, relatedGroups, STAFF_KIND_LABEL, staffKindsOf } from '@/lib/games';
import { STAFF_KIND_HREF } from '@/components/games/StaffPicks';
import { breadcrumbSchema, buildMetadata, faqSchema, JsonLd } from '@/lib/seo';

/* ----------------------------------------------------------------- metadata */

/** 店内で遊べる前提で案内してよいか（店内に無いと記録したもの・単体で遊べない拡張は除く） */
const playable = (game: Game) => game.stock !== 'unavailable' && !game.requiresBaseGame;

/** 概要の文を、文の切れ目で max 字以内に収める（1文目だけで超えるときは切って…を付ける） */
function clip(text: string, max: number) {
  let out = '';
  for (const s of text.split(/(?<=。)/)) {
    if ((out + s).length > max) break;
    out += s;
  }
  if (out) return out;
  return `${text.slice(0, Math.max(0, max - 1))}…`;
}

/**
 * ゲーム名で検索した人に、検索結果の時点で「大阪で遊べる」ことが伝わるようにする。
 * ゲーム名は必ず先頭に置き、人数・時間は残す（いま検索から来ている人の多くが見ている情報のため）。
 * description は120字前後に収める。
 */
export function gameMetadata(game: Game): Metadata {
  const facts = [game.playersLabel, game.timeLabel].filter(Boolean).join('・');
  const kind = CONTENT_TYPE_LABEL[game.contentType];
  const name = `${game.nameJa}${kind ? `（${kind}）` : ''}`;
  const where = playable(game) ? '大阪・梅田中津で遊べる' : '大阪・梅田中津';

  const head = `${name}${facts ? `（${facts}）` : ''}の${game.howToPlay && !game.rulesUnknown ? '遊び方と' : ''}紹介。`;
  const tail =
    game.stock === 'unavailable'
      ? '現在は店内にありませんが、お取り寄せのご相談は承ります。'
      : `大阪・中津のBODOlab.なら、スタッフのルール説明つきで遊べます（1時間${shop.pricing.unit.value.normal}円）。`;
  const body = clip(game.overview, Math.max(20, 120 - head.length - tail.length));

  return buildMetadata({
    title: `${name}｜${facts ? `${facts}の` : ''}ボードゲーム｜${where} BODOlab.`,
    description: `${head}${body}${tail}`,
    path: `/games/${game.slug}`,
    // 単体で遊べない拡張、ルールや人数が確認できていないページは、品質確認まで検索に載せない
    noindex: !game.indexable,
  });
}

/* ----------------------------------------------------------------- FAQ */

/**
 * このゲームについての質問と答え。数字は取得した事実（ボドゲーマの登録情報）だけを使い、
 * 店舗の情報は shop.ts の確認済みのものだけを使う。画面とFAQPageの構造化データで同じものを出す。
 */
export function gameFaq(game: Game): { q: string; a: string }[] {
  const n = game.nameJa;
  const u = shop.pricing.unit.value;
  const items: { q: string; a: string }[] = [];

  if (game.playersLabel) {
    // 3人以上が要るゲームは、人数が足りないときの相席の案内を足す（店内で遊べる前提のときだけ）
    const share =
      game.players && game.players.min >= 3 && game.stock !== 'unavailable'
        ? `${game.players.min}人そろわないときは、BODOlab.の受付で「相席可」を選ぶと、ほかのお客様と同じ卓で遊べます（相席は1時間${u.share}円）。`
        : '';
    items.push({
      q: `${n}は何人で遊べますか？`,
      a: `${game.playersLabel}で遊べます${game.timeLabel ? `。プレイ時間は${game.timeLabel}です` : ''}（ボドゲーマの登録情報）。${share}`,
    });
  }
  const age = ageText(game);
  if (age) {
    items.push({
      q: `${n}は何歳から遊べますか？`,
      a: `対象年齢は${age.replace('〜', '以上')}です（ボドゲーマの登録情報）。BODOlab.では、中学生以下のお子様のご利用に成人の保護者の同伴が必要です。`,
    });
  }
  if (game.stock !== 'unavailable') {
    const where =
      game.stock === 'available'
        ? `大阪・中津のボードゲームプレイスペースBODOlab.の店内にあります${stockCheckedText(game)}。`
        : '大阪・中津のボードゲームプレイスペースBODOlab.で遊べます。取り扱いは入れ替わることがあるので、確実に遊びたい日は事前にお問い合わせください。';
    items.push({
      q: `${n}はどこで遊べますか？`,
      a: `${where}BODOlab.は中津駅から徒歩${shop.access[0].minutes}分、阪急大阪梅田駅から徒歩${shop.access[1].minutes}分です。料金は1時間${u.normal}円（相席可は${u.share}円）です。`,
    });
    items.push({
      q: `${n}のルールを知らなくても遊べますか？`,
      a: 'はい。BODOlab.の店内では、スタッフがルールを説明します。事前の準備はいりません。',
    });
  }
  items.push({
    q: `${n}は買えますか？`,
    a: `BODOlab.はボードゲームの販売もしています。在庫は、お問い合わせフォーム・公式LINE・店頭でお問い合わせください。${ORDER_NOTE}取り置きは最大1週間です。`,
  });
  return items;
}

/* ----------------------------------------------------------------- schema */

/** 在庫・価格・評価は出さない（店舗が保証・集計しているものではないため）。 */
function gameSchema(game: Game) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Game',
    name: game.nameJa,
    ...(game.nameEn ? { alternateName: game.nameEn } : {}),
    url: abs(`/games/${game.slug}`),
    inLanguage: 'ja',
    ...(game.players
      ? { numberOfPlayers: { '@type': 'QuantitativeValue', minValue: game.players.min, maxValue: game.players.max } }
      : {}),
    ...(game.minAge != null ? { typicalAgeRange: `${game.minAge}-` } : {}),
    ...(game.designers.length ? { author: game.designers.map((d) => ({ '@type': 'Person', name: d })) } : {}),
    ...(game.year ? { datePublished: String(game.year) } : {}),
    isPartOf: { '@id': `${SITE_URL}/#localbusiness` },
  };
}

/* ----------------------------------------------------------------- page */

export default function GameDetail({ game }: { game: Game }) {
  const crumbs = [
    { name: 'ホーム', href: '/' },
    { name: 'ボードゲーム一覧', href: '/games' },
    { name: game.nameJa },
  ];
  const base = game.baseGameSlug ? getGame(game.baseGameSlug) : null;
  const kind = CONTENT_TYPE_LABEL[game.contentType];
  const groups = relatedGroups(game);
  const staffNotes = Object.entries(game.staff.comments).filter(([, v]) => v);
  const staffKinds = staffKindsOf(game);
  const faq = gameFaq(game);
  const campaign = campaignForGame(game.slug);

  const facts: [string, string | null][] = [
    ['人数', game.playersLabel],
    ['プレイ時間', game.timeLabel],
    ['対象年齢', ageText(game)],
    ['発売年', game.year ? `${game.year}年` : null],
    ['デザイナー', game.designers.length ? game.designers.join('／') : null],
    ['ジャンル', game.genreLabel],
  ];

  return (
    <>
      <JsonLd data={breadcrumbSchema(crumbs)} />
      <JsonLd data={gameSchema(game)} />
      <JsonLd data={faqSchema(faq)} />

      <article className="bg-paper pt-24 pb-16 sm:pt-28 sm:pb-24">
        <Container size="narrow">
          <Breadcrumbs items={crumbs} />

          <header className="mt-6 flex items-start gap-5">
            <div className="w-24 shrink-0 overflow-hidden rounded-lg sm:w-32">
              <GameImage slug={game.slug} name={game.nameJa} nameEn={game.nameEn} genre={game.genre} large priority />
            </div>
            <div className="min-w-0">
              {kind ? (
                <span
                  className={`inline-block rounded px-2 py-0.5 text-[0.72rem] font-semibold ${
                    game.requiresBaseGame ? 'bg-amber-wash text-amber-ink' : 'bg-paper-2 text-ink-soft'
                  }`}
                >
                  {kind}
                </span>
              ) : null}
              <h1 className="mt-1.5 text-[clamp(1.4rem,4.2vw,2rem)] leading-[1.35] font-bold text-ink">{game.nameJa}</h1>
              {game.nameEn && game.nameEn !== game.nameJa ? (
                <p className="mt-1 text-[0.82rem] text-ink-faint">{game.nameEn}</p>
              ) : null}
              {game.staff.reviewed ? (
                <p className="mt-2 inline-block rounded bg-cocoa px-2 py-0.5 text-[0.72rem] font-semibold text-white">
                  BODOlab.スタッフ監修
                </p>
              ) : null}
              {/* スタッフが選んだ場面（data/staff-picks.json の lists）。説明文の監修とは別 */}
              {staffKinds.length ? (
                <p className="mt-3 text-[0.88rem] leading-relaxed text-ink-soft">
                  BODOlab.スタッフのおすすめ：
                  {staffKinds.map((k, i) => (
                    <span key={k}>
                      {i > 0 ? '・' : ''}
                      <Link href={STAFF_KIND_HREF[k]} className="prose-link">
                        {STAFF_KIND_LABEL[k]}
                      </Link>
                    </span>
                  ))}
                </p>
              ) : null}
            </div>
          </header>

          {/* 遊べる場所・料金と、予約・購入の相談のボタン（タイトルのすぐ下） */}
          <PlayHere game={game} />

          {/* このゲームが店舗のキャンペーンの対象なら、その案内（ピタッコカルタ。店舗の依頼、2026-12-17） */}
          {campaign ? (
            <Link
              href={campaignHref(campaign)}
              data-cv-pos="game-campaign"
              className="mt-4 grid grid-cols-[7.5rem_1fr] items-center gap-4 rounded-xl border border-amber/50 bg-amber-wash p-3 transition-colors hover:border-amber sm:grid-cols-[10rem_1fr] sm:p-4"
            >
              <span className="overflow-hidden rounded-md">
                <NewsImage name={campaign.images.banner} alt="" sizes="10rem" className="h-auto w-full" />
              </span>
              <span className="text-[0.85rem] leading-[1.7] text-ink">
                <span className="block font-bold">{campaign.name}（常設）</span>
                {campaign.rewards.map((r) => `${r.when}、${r.what}`).join('。')}。
                <span className="prose-link mt-1 inline-block">詳しく見る</span>
              </span>
            </Link>
          ) : null}

          {game.requiresBaseGame ? (
            <p className="mt-6 rounded-lg border border-amber/50 bg-amber-wash px-4 py-3 text-[0.88rem] leading-relaxed text-amber-ink">
              これは拡張セットです。この箱だけでは遊べません。
              {base ? (
                <>
                  基本セット
                  <Link href={`/games/${base.slug}`} className="mx-1 underline">
                    {base.nameJa}
                  </Link>
                  と組み合わせて遊びます。
                </>
              ) : (
                '基本セットと組み合わせて遊びます。'
              )}
            </p>
          ) : game.contentType === 'standalone-expansion' && base ? (
            <p className="mt-6 text-[0.85rem] leading-relaxed text-ink-soft">
              <Link href={`/games/${base.slug}`} className="prose-link">
                {base.nameJa}
              </Link>
              と同じシリーズですが、この箱だけで遊べます。
            </p>
          ) : null}

          {/* 事実データ */}
          <dl className="mt-8 grid grid-cols-2 gap-x-6 border-y border-line sm:grid-cols-3">
            {facts
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <div key={k} className="border-b border-line py-3 last:border-0 sm:[&:nth-last-child(-n+3)]:border-0">
                  <dt className="text-[0.72rem] text-ink-faint">{k}</dt>
                  <dd className="mt-0.5 text-[0.9rem] text-ink">{v}</dd>
                </div>
              ))}
          </dl>

          {/* ボドゲーマに登録されている、ゲームのしくみ（メカニクス） */}
          {game.mechanics.length ? (
            <div className="mt-5">
              <h2 className="text-[0.78rem] font-semibold text-ink-faint">ゲームのしくみ</h2>
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {game.mechanics.map((m) => (
                  <li key={m}>
                    <Chip>{m}</Chip>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {staffNotes.length ? (
            <section className="mt-10 rounded-lg bg-cocoa-deep p-5 text-white">
              <h2 className="text-[0.95rem] font-semibold">BODOlab.スタッフより</h2>
              {staffNotes.map(([k, v]) => (
                <p key={k} className="mt-2 text-[0.88rem] leading-[1.9] text-white/85">
                  {v}
                </p>
              ))}
            </section>
          ) : null}

          <section className="mt-10">
            <h2 className="text-[1.1rem] font-bold text-ink">どんなゲームか</h2>
            <p className="mt-3 text-[0.95rem] leading-[2] text-ink-soft">{game.overview}</p>
          </section>

          {game.howToPlay && !game.rulesUnknown ? (
            <section className="mt-8">
              <h2 className="text-[1.1rem] font-bold text-ink">遊び方の概要</h2>
              <p className="mt-3 text-[0.95rem] leading-[2] text-ink-soft">{game.howToPlay}</p>
            </section>
          ) : (
            <p className="mt-8 text-[0.9rem] leading-[1.9] text-ink-soft">ルールの詳細は、店頭でスタッフにお尋ねください。</p>
          )}

          {/* このゲームについての質問と答え（FAQPage の構造化データと同じ内容） */}
          <section className="mt-10">
            <h2 className="text-[1.1rem] font-bold text-ink">{game.nameJa}についてよくある質問</h2>
            <dl className="mt-3 divide-y divide-line border-y border-line">
              {faq.map((f) => (
                <div key={f.q} className="py-4">
                  <dt className="text-[0.92rem] font-semibold text-ink">{f.q}</dt>
                  <dd className="mt-1.5 text-[0.88rem] leading-[1.9] text-ink-soft">{f.a}</dd>
                </div>
              ))}
            </dl>
          </section>

          <p className="mt-8 text-[0.75rem] leading-relaxed text-ink-faint">
            人数・時間・対象年齢・デザイナー・ゲームのしくみは
            <a href={game.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="underline">
              ボドゲーマの登録情報
            </a>
            によります。
            {game.staff.reviewed
              ? '説明文はBODOlab.スタッフが確認しています。'
              : '説明文は公開されている情報をもとに当サイトが作成したもので、スタッフの確認前です。誤りがあればお知らせください。'}
          </p>

          {/* 読み終えた人向けに、もう一度ボタンを置く（在庫の案内はタイトルの下の箱にある） */}
          <section data-cv-pos="game-bottom" className="mt-10 border-t border-line pt-6 text-[0.88rem] leading-[1.9] text-ink-soft">
            {playable(game) ? (
              <p>
                {game.nameJa}は、BODOlab.で遊べます。プレイ料金は1時間{shop.pricing.unit.value.normal}円（相席可は
                {shop.pricing.unit.value.share}円）、ルールはスタッフが説明します。
              </p>
            ) : null}
            {/* 販売中かどうか（在庫）は預かっていないので、問い合わせてもらう（/shop の検索から来た人向け） */}
            <p className="mt-1">
              このゲームを買いたい方は、在庫をお問い合わせください。{ORDER_NOTE}
              <Link href="/shop" className="prose-link ml-1">
                ボードゲームの販売について
              </Link>
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              {game.stock !== 'unavailable' ? (
                <Button href={shop.reservationUrl} variant="solid" external>
                  ご来店予約
                </Button>
              ) : null}
              <span data-cv-pos="game-bottom-buy" className="contents">
                <Button href={buyHrefFor(game)} variant="outline">
                  購入・取り寄せについて問い合わせる
                </Button>
              </span>
            </div>
          </section>
        </Container>
      </article>

      {groups.length ? (
        <section className="cv-auto border-t border-line bg-surface py-14 sm:py-20">
          <Container>
            {groups.map((g) => (
              <div key={g.type} className="mb-12 last:mb-0">
                <h2 className="mb-4 text-[1rem] font-bold text-ink">{RELATED_LABEL[g.type]}</h2>
                <GameGrid games={g.games} />
              </div>
            ))}
          </Container>
        </section>
      ) : null}
    </>
  );
}
