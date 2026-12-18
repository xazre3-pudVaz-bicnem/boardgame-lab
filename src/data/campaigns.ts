/**
 * 店舗のキャンペーン。
 *
 * 出典は店舗のLINE（2026-12-17、2026-12-18）と、店舗が作ったチラシのPDF「「ピタッコカルタキャンペーン」常設版」（2ページ）。
 * 書いてよいのは、そのどちらかに書かれていることだけ。書かれていないことは足さない。
 * 「完全クリア」の条件は、店舗のLINE（2026-12-18）「5分以内に46枚すべて使用して裏向きにできたら」。チラシの画像は data/source/news/img に置いてある（元のPDFは assets-src/campaign）。
 *
 * チラシでは成功の特典を「無料チケット」と書いているが、店舗のLINEでは「参加者全員の当日のプレイ料金が無料」と
 * 具体的に説明しているので、サイトの文はLINEの説明に合わせる（画像はチラシのまま）。
 * 参加賞をサイトで「1時間無料券」と呼ぶことは、店舗に確認済み（2026-12-18）。
 */

export type Campaign = {
  /** /campaign/<slug> */
  slug: string;
  name: string;
  /** 対象のゲーム（/games/<slug> と同じ） */
  game: { slug: string; name: string };
  /** 一言で */
  catch: string;
  /** 見出しで、この区切りの途中では改行しない（Safari は word-break: auto-phrase に対応していないため） */
  catchPhrases: string[];
  lead: string;
  /** 期間についての説明 */
  history: string;
  rewards: { when: string; what: string; note?: string }[];
  rules: string[];
  /** どんなゲームか（チラシの2ページ目） */
  howTo: string[];
  howToNote: string;
  images: { flyer: string; flyerAlt: string; howTo: string; howToAlt: string; banner: string; bannerAlt: string };
  /** 告知のお知らせ（news.ts の slug） */
  news: string;
  source: string;
};

export const PITAKKO_KARUTA: Campaign = {
  slug: 'pitakko-karuta',
  name: 'ピタッコカルタキャンペーン',
  game: { slug: 'pitakko-karuta', name: 'ピタッコカルタ' },
  catch: 'みんなで協力して完全クリアできたら、その日のプレイ料金が全員無料。',
  catchPhrases: ['みんなで協力して', '完全クリアできたら、', 'その日の', 'プレイ料金が', '全員無料。'],
  lead: '「ピタッコカルタ」は、みんなで協力してクリアを目指すゲームです。完全クリアすると、参加者全員の当日のプレイ料金が無料になります。クリアできなくても、ご参加いただいた方には、次回以降に使える「1時間無料券」をお渡しします。',
  history: '当初は1か月限定の予定でしたが、ご好評につき、いつでも挑戦できる常設キャンペーンになりました。',
  rewards: [
    {
      when: '完全クリアすると',
      what: '参加者全員の、当日のプレイ料金が無料',
      note: '5分以内に、46枚の文字タイルをすべて使って裏向きにできたら、完全クリアです。',
    },
    {
      when: 'クリアできなくても',
      what: 'ご参加いただいた方に「1時間無料券」',
      note: '次回以降、2時間以上ご利用のときに使えます。',
    },
  ],
  rules: [
    'チャレンジは1日1回まで',
    'スタッフ立ち会いのチャレンジのみ有効',
    '事前に練習してからのチャレンジもOK',
    'チャレンジ中に、スマホなどで調べるのはNG',
  ],
  howTo: [
    'みんなで言葉を作る協力ゲームです。お題に当てはまる言葉を考えます。',
    '思いついた言葉を口に出すのは禁止。文字にタッチして、ヒントを伝えます。',
    'タッチしたら、その手は離せません。みんなの手で言葉を完成させます。',
    '使った文字はひっくり返します。何枚ひっくり返せるかな？',
  ],
  howToNote: '文字タイルは46枚、制限時間は5分です。',
  images: {
    flyer: 'pitakko-karuta-campaign',
    flyerAlt:
      'ピタッコカルタキャンペーンのチラシ。BODOlab.で使える無料チケットをGETしよう。成功すると無料チケット、失敗しても1時間無料チケット。チャレンジのルールは、1日1回まで、スタッフ立ち会いのチャレンジのみ有効、事前に練習してのチャレンジOK、チャレンジ中にスマホ等で調べることはNG',
    howTo: 'pitakko-karuta-howto',
    howToAlt:
      'ピタッコカルタの遊び方の説明。1、みんなで言葉を作る協力ゲーム。お題に当てはまる言葉を考えよう。2、思いついた言葉を言うのは禁止、文字にタッチしてヒントを伝えよう。3、タッチしたら手は離せない、みんなの手で言葉を完成させよう。4、使った文字はひっくり返そう。文字タイルは46枚、制限時間は5分',
    banner: 'pitakko-karuta-banner',
    bannerAlt: '協力ワードゲーム ピタッコカルタ キャンペーン。BODOlab.で使える無料チケットをGETしよう！',
  },
  news: 'ピタッコカルタキャンペーンが常設に',
  source: 'store LINE 2026-12-17, 2026-12-18 / 店舗のチラシPDF（常設版）',
};

/** ゲームの slug から、そのゲームのキャンペーンを探す（ゲームのページに案内を出すため） */
export const campaignForGame = (gameSlug: string) => (PITAKKO_KARUTA.game.slug === gameSlug ? PITAKKO_KARUTA : null);

export const campaignHref = (c: Campaign) => `/campaign/${c.slug}`;
