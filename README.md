# BODOlab. 公式サイト

大阪市北区豊崎（大阪メトロ中津駅 徒歩3分）のボードゲームプレイスペース＆ショップ
**BODOlab.（ボードゲームラボ／ボドラボ）** の公式サイトです。

- 本番ドメイン: https://www.boardgame-lab.com/
- 構成: Next.js 15（App Router）＋ TypeScript ＋ Tailwind CSS v4
- ホスティング: Vercel（全ページを静的生成。読みものの一覧・記事・sitemap.xml だけは自動投稿のため ISR）

---

## 開発

```bash
npm install
npm run dev          # http://localhost:3000

npm run check        # ゲームデータ・店舗情報・型の検証
npm run build        # 本番ビルド（全661ページを静的生成）
npm start            # ビルド結果を確認する
```

### 環境変数

| 変数 | 必須 | 役割 |
| --- | --- | --- |
| `NEXT_PUBLIC_SITE_URL` | **本番のみ必須** | `https://www.boardgame-lab.com`。未設定だと canonical・OG・sitemap を出さず、robots.txt が全ページ拒否になる（プレビューURLの誤インデックス防止） |
| `RESEND_API_KEY` | フォームを使うなら必須 | お問い合わせフォームの送信（Resend）に使う。下の2つと揃うまではフォームを表示せず、電話・公式LINE・Instagramへの導線だけを出す |
| `CONTACT_TO_EMAIL` | フォームを使うなら必須 | 問い合わせの受信先。店舗の指定アドレス（2026-11-12 のLINE）を入れる。リポジトリが公開なのでコードには書かない |
| `CONTACT_FROM_EMAIL` | フォームを使うなら必須 | 送信元。Resend で認証した boardgame-lab.com のアドレス。送るためだけの名前なので、受信箱は作らなくてよい |
| `ANTHROPIC_API_KEY` | 自動投稿に必須 | 読みもの（/blog）の自動生成（Claude API）。2026-12-07 から Vercel の環境変数（Production。チームの共有の環境変数を、このプロジェクトに紐づけている）。GitHub の方式（使っていない）では Actions の Secret |
| `CRON_SECRET` | 自動投稿に必須 | Vercel Cron が `Authorization: Bearer` で送る値（Sensitive）。無いと `/api/cron/daily-post` は 401 で何もしない |
| `BLOB_READ_WRITE_TOKEN` | 自動投稿に必須 | 自動投稿の記事を置く Vercel Blob（非公開のストア）。ストアをプロジェクトにつないだときに Vercel が入れた |
| `CLAUDE_MODEL` | 任意 | 自動生成（記事・お題の補充）のモデル。省略時 `claude-sonnet-5-5`（2026-12-07 夜から。それまでは Haiku 4.5） |
| `CLAUDE_EFFORT` | 任意 | 考える深さ（effort）。省略時 `high`。effort を受け付けるモデルだけに送る |

---

## 店舗情報を変更する

営業時間・料金・定休日などは **`src/data/shop.ts` の1か所** にまとまっています。
ここを直せばサイト全体（トップ・ご利用案内・アクセス・構造化データ・フッター）が同時に変わります。

```ts
hours: {
  weekday: v({ open: '18:30', close: '23:30' }, 'official / poster / chalk'),
  ...
}
```

- `v(値, 出典)` … 裏が取れている情報。画面に出ます。
- `unverified(値, 出典, メモ)` … 出典どうしが食い違っている情報。**画面には出ません。**
  確認が取れたら `v(...)` に書き換えてください。

料金や営業時間を変えたら、読みものの自動生成が使う値ともズレないように確認します。

```bash
npm run check:shop
```

ズレていたら `scripts/generate-blog.mjs` の `SHOP_FACTS` / `ALLOWED_PRICES` /
`ALLOWED_HOURS` も同じ値に直してください（ズレたままだとCIが止まります）。

---

## お知らせ（/news）を追加する

`src/data/news.ts` の `NEWS` 配列に1件足します。

```ts
{
  slug: '年末年始の営業について',   // そのままURLになります（日本語のままでOK）
  title: '年末年始の営業について',
  date: '2026-12-20',
  category: '営業案内',
  summary: '一覧と検索結果に出る要約。',
  body: ['本文を段落ごとに', '配列で書きます。'],
  image: 'nenmatsu',               // public/news/nenmatsu-{480,960}.webp
  imageAlt: '画像の内容を説明する文',
  superseded: false,               // 過去の告知になったら true
}
```

画像を使う場合は `data/source/news/img/` に元画像を置いて、次を実行します。

```bash
node scripts/build-news-images.mjs
```

画像だけのお知らせにはせず、**画像に書いてある内容を `body` にも文字で書いてください。**
検索エンジンと読み上げソフトは画像の中の文字を読めません。

---

## ボードゲームのデータを更新する

608タイトルのデータは2つに分かれています。

| 置き場所 | 中身 | 誰が書くか |
| --- | --- | --- |
| `data/source/games-raw.json`, `games-detail.json` | 人数・時間・対象年齢・メカニクス（ボドゲーマから取得した事実） | 取得スクリプト |
| `content/games/batch-*.json` | キャッチ・概要・遊び方・魅力・おすすめ（当店で書いた文章） | 人 |

タイトルを足す・文章を直したときは、必ずこの順で実行します。

```bash
node scripts/build-games.mjs     # src/data/games.json と public/games-index.json を作り直す
npm run check:games              # 件数・重複・数値の矛盾・リンク切れを検証
```

`check:games` は次を見ています。1つでも落ちるとビルドを止めます。

- 取得元の件数と登録件数が一致しているか
- slug の重複、URLとして使えない文字
- 本文の空欄・短すぎ・ダミー文言
- 別のゲームに同じ説明文を使い回していないか（完全一致と3-gram類似）
- 本文に書いた人数・時間・年齢が、取得できた数値と矛盾していないか
- 関連ゲームのリンク先が存在するか、自分自身を指していないか
- コレクション／ジャンルのページに載るゲームが1件以上あるか
- コレクションのURLとゲームのslugが衝突していないか

店舗写真の一覧と使用箇所は [docs/images.md](docs/images.md) にまとめています。

### ゲームの画像について

ボドゲーマのパッケージ画像は、同サイトの利用規約（第5条）で運営の事前同意なく転載できないため、**公開を停止しています**。
今はすべてゲーム名から作った表示（`GameTile`）です。店舗で撮影した写真や、権利者から許諾を得た画像ができたら
`public/games/<slug>-{320,480}.webp` に置いて `src/data/game-images.json` に登録してください。写真の監査表は [docs/images.md](docs/images.md)。

---

## おすすめを登録する（スタッフ用）

このサイトは、人数や時間のデータから自動で「おすすめ」を付けません。
「2人向け」「デート向け」「初めての人向け」「大人数向け」のおすすめは、
**`data/staff-picks.json` の `lists` に書いたゲームだけ**が表示されます（2026-10-29 にお店から届いた一覧を登録済み）。

```json
"lists": {
  "two": ["geister", "gobblet-gobblers", { "name": "cat and cucumber" }],
  "couples": ["spots", "azato-karuta"],
  "beginners": ["strike"],
  "groups": ["dixit", "hitster"]
}
```

- 値はゲームの slug。お店から届いた順に並べ、画面にもこの順で出します（順位ではないので番号は付けません）。
- このサイトにまだページが無いゲームは `{ "name": "ゲーム名" }` と書くと、名前だけ表示します（今は cat and cucumber・おばけパレード・ラクガキカルタ）。
- 表示される場所：トップ「スタッフが選んだ、こんな日に遊ぶゲーム」、/games（検索の下）、/games/for-two、/games/for-groups、
  /scene/indoor-date・/scene/first-time・/scene/group、各ゲームの詳細ページ（「BODOlab.スタッフのおすすめ：2人向け」など）。
- おすすめの理由（コメント）は、届いたら `games` の `comments` に書くと一覧に出ます。理由をこちらで作文しないでください。
- `staffReviewed: true` にすると、そのゲームの説明文に「BODOlab.スタッフ監修」と表示されます（説明文をスタッフが確認したものだけ。おすすめに選ばれただけでは付けない）。
- 単体で遊べない拡張は推薦できません（ビルドが止まります）。存在しない slug もビルドが止まります。

書き換えたら `node scripts/build-games.mjs` → `npm run check:games`。

## 毎月の営業カレンダーを差し替える

店舗は毎月、定休日とイベント（ボドゲ会など）を書いたカレンダー画像を作っています。
サイトでは、その画像と、同じ内容を文字にしたものを /schedule とトップの「イベント」に出します。

1. 届いた画像を `assets-src/` に置き、`scripts/build-photos.mjs` の `CALENDARS` に1行足して `node scripts/build-photos.mjs`
2. `src/data/calendar.ts` の `CALENDAR`（month・image・closed・events）を、画像の文字どおりに書き換える
   （内容・参加費・申し込み方法はカレンダーに書かれていないので、書き足さない）

月が終わったカレンダーは自動で表示しなくなります（日本時間で判定）。
トップと /schedule は1時間ごとに作り直す設定（ISR、`revalidate = 3600`）なので、再デプロイしなくても、月が変わってから1時間以内に切り替わります。
差し替えが遅れても古い月の予定が出続けることはなく、トップのイベント欄はテストプレイ会の案内に戻ります。

## 販売の紹介

店舗の希望（2026-11-11）で、サイトでの紹介は「スペース利用7割・販売3割」ほどにしています。
販売はトップの「販売」セクションと /shop で紹介し、ヘッダー・フッターから /shop へ行けます。
書いているのは店舗から聞いた事実だけです（`src/data/shop.ts` の shopConcept・shopService・shopDiscount）。
値段・在庫・取り扱いタイトルは書きません。

/shop の「ゲームを探す」（店舗の依頼で追加、2026-11-12）は、/games と同じ検索（`GameSearch` の `variant="shop"`）です。
販売中の一覧（在庫）は預かっていないので、検索の対象は**店内で遊べるゲーム**で、買えるかどうかは店頭・公式LINEで聞いてもらいます。
何も入力していないうちは一覧を出しません（全タイトルを並べると、全部売っているように見えるため）。
販売中のタイトルを別に出す場合は、店舗から一覧をもらってから作ります。

## 相席カウンター

店舗が予約フォームと同じ Netlify のサイトで公開している「相席中の人数／空席あり・なし」のページ（`shop.links.shareCounter`）を、
iframe で埋め込んでいます（店舗の依頼、2026-11-12）。表示は自動で更新されます（人数をどこから取っているかは店舗側の仕組みで、こちらでは確かめていないので、サイトにも書きません）。

- 置き場所：トップ（ヒーローのすぐ下）、料金・ご利用案内（相席可の料金の横）、1人で来る場合（/scene/solo）。中身は `src/components/ShareNow.tsx`
- 埋め込み先のページは、幅が700px以上になると約3倍の大きさに切り替わるので、iframe の幅は 352px までにしています。高さは 236px で固定（中身のパネルが約206px）
- 外部のページなので、ページの読み込みが終わってから差し込みます（こちらの表示を遅らせないため）
- 営業時間外も表示は出たままで、閉店中でも「空席あり」と出ることがあります。そのため、横に営業時間・22時の早仕舞い・公式X（営業の変更のお知らせ）を必ず並べています
- 店舗がページのURLやデザインを変えたら、`shop.links.shareCounter` と高さ（`ShareCounter.tsx` の `HEIGHT`）を見直します

## お問い合わせフォーム

2026-12-03 から本番で使っています。送信は Resend のAPIで、店舗のアドレス宛てに届きます。
届いたメールに返信すると、お客様のアドレス宛てに返ります（reply_to）。

**環境変数が3つとも揃わないときは、フォームを表示しません**（動かないフォームを置かないため）。
そのときのお問い合わせページは「フォームは準備中」とだけ書き、電話・公式LINE・InstagramのDMを案内します。
フォームを出すかどうかはビルド時に決まるので、環境変数を変えたら再デプロイします。

いまの設定（2026-12-03）

- Resend：ドメイン boardgame-lab.com を認証済み（リージョンは Tokyo）。APIキーは Sending access で、このドメインだけに絞っている
- Wix の DNS に、店舗が次の3つを足した。**消すと、フォームのメールが届かなくなる**
  - TXT `resend._domainkey`：DKIM の公開鍵（値は Resend の画面に出ている）
  - CNAME `rsend` → `rsend-apne1.forge.rmta.net`
  - CNAME `send` → `send.forge.rmta.net`
- DMARC（`_dmarc` の TXT）は入れていない。Resend では任意で、入れると店舗の Google のメールにも効くので、入れるなら店舗と相談する
- Vercel：`RESEND_API_KEY`・`CONTACT_TO_EMAIL`・`CONTACT_FROM_EMAIL` を Production にだけ入れている（Sensitive なので、値は画面で読み返せない）

FAQ・イベント・目的別のページに「お問い合わせフォームからご相談ください」という案内があります。フォームを止めるときは、その案内も見直します。

Resend のテスト用の送信元 `onboarding@resend.dev` は、Resend のアカウントに登録したアドレス宛てにしか送れないテスト専用のものなので、本番の受付には使いません（動作確認で使うときだけ、`CONTACT_FROM_EMAIL` に明示して入れる）。

送信に失敗したときは、画面に電話・公式LINE・InstagramのDMを案内し、Vercel のログに Resend の応答のステータスとエラーの種類（例：validation_error）だけを残します。応答の本文やお客様の入力内容はログに出しません。

続けての送信は、同じ送信元から10分に5通、全体で10分に20通までに止めています（サーバーのメモリで数えるだけなので、効き目はベストエフォート）。
スパムが増えたら、Vercel Firewall のレート制限か Cloudflare Turnstile を足します（キーは環境変数に入れる）。

ほかのページのボタンから来たときは、入力の手間を減らしておきます（`ContactForm.tsx`）。

- `/contact?about=ゲーム名` … ゲームの詳細ページの「問い合わせる」。本文の書き出しにゲーム名が入る
- `/contact?type=group` … 貸切・団体の相談ボタン。種類が「貸切・団体利用のご相談」になり、本文に「ご希望の日時：」「人数：」が入る（ほかの種類は `shared.ts` の `CATEGORY_PRESETS`）

## 予約・問い合わせのボタンが押された数（Vercel Web Analytics）

2026-12-16 から、Vercel Web Analytics（`@vercel/analytics`）でページの閲覧数と、次のボタンが押された数を数えています。
個人を特定する情報やフォームの入力内容は送りません。

| イベント名 | 数えるもの |
| --- | --- |
| `reserve_click` | ご来店予約フォームへのリンク |
| `contact_click` | お問い合わせページへのリンク |
| `line_click` | 公式LINEへのリンク |
| `tel_click` | 電話番号のリンク |
| `contact_submit` | お問い合わせフォームの送信の完了 |

クリックには、押されたページ（`page`）と、ページのどこのボタンか（`pos`）が付きます。
`pos` は、リンクを囲む要素の `data-cv-pos`（ヘッダーは `header`、ゲームの詳細ページのタイトル下の欄は `game-top`、ページ下は `game-bottom`）で、無ければ `other` です。
仕組みは `src/components/CvTracker.tsx`（ページ全体のクリックを1か所で見ている）。結果は Vercel のプロジェクトの Analytics → Events で見ます。

## ゲームの種類（拡張）

`data/content-types.json` に、拡張・独立拡張・別版を登録しています。ここに無いものは単体で遊べる基本ゲームとして扱います。
単体で遊べない拡張は、カードに「拡張」と表示し、条件の一覧に入れず、詳細ページは検索に載せません（noindex）。

## 在庫の状況を記録する

ボドゲーマの登録数（608）と店内の実態は一致しません。
タイトル数は日々増えるので、**サイトの画面・title・description にはタイトル数を書きません**（店舗の指示、2026-10-02）。
ボードゲーム一覧の件数も、絞り込んだときだけ表示します。
店舗で確認した「いま店内にあるか」は `data/stock.json` に書きます。

```json
{
  "updatedAt": "2026-10-01",
  "games": {
    "die-siedler-von-catan": "available",
    "some-old-title": "unavailable"
  }
}
```

詳細ページのタイトルのすぐ下には、遊べる場所・料金と「ご来店予約」「問い合わせる」のボタンの欄があります（`src/components/games/PlayHere.tsx`。店舗の依頼、2026-12-16）。
欄の見出しは在庫の記録で変わります。

- `available` … 「このゲームは、BODOlab.の店内で遊べます（2026/10/01時点）」
- `unavailable` … 「現在このタイトルは店内にありません」と、お取り寄せの相談ボタン（ページは残ります）
- 書いていないタイトル … 「このゲームは、BODOlab.で遊べます」と、入れ替わりがあるので確実に遊びたい日は事前に問い合わせてほしい旨の注記

「問い合わせる」は `/contact?about=ゲーム名` を開き、フォームの本文にゲーム名を入れておきます。
ゲームごとのよくある質問（人数・対象年齢・遊べる場所・ルール説明・購入）も、同じ欄の内容から自動で作ります（`gameFaq`）。

書き換えたら `node scripts/build-games.mjs` を実行してください。存在しない slug は警告が出ます。

### ボドゲーマ側の登録が変わっていないか調べる

```bash
npm run games:sync
```

ボドゲーマの店舗ページを取り直して、手元の608件との差分を報告します。**報告するだけで、自動では追加も削除もしません。**
店舗が持っていないゲームが、外部の登録変更だけでサイトに増えないようにするためです。
追加が必要なときは、表示された slug の本文を `content/games/` に書いてから `npm run images:fetch` と `npm run check:games` を実行します。

### 検索の別名（通称・略称）

「ごきポ」「6ニムト」のように正式名と違う呼び方で探されるゲームは、本文JSONに `aliases` を足します。

```json
"kakerlakenpoker": { "catch": "...", "aliases": ["ごきポ", "ゴキブリポーカー"] }
```

検索欄はひらがな・カタカナ・全角半角の違いを吸収するので、読みの揺れまで書く必要はありません。

---

## 読みもの（/blog）

`content/blog/*.md` に置いた Markdown がそのまま記事になります。
`source: manual` は人が書いたもの、`source: auto` は自動生成されたものです。

### 自動生成（2026-12-07 から Vercel の中で完結）

GitHub のアカウントの制限（2026-12-05 夕方から）で Actions と Vercel への push の通知が止まったため、
**毎日の自動生成は Vercel Cron が行い、記事は Vercel Blob（非公開のストア）に置く**（依頼者の方針）。
GitHub への push も再デプロイも要らない。中身（店舗情報の整合の確認 → お題選び → 生成 → 品質ゲート）は GitHub Actions の方式と同じ。

**季節の見張り（2026-12-08）**：お題は使われるまで30〜60日ほど寝かせるため、季節の言葉（梅雨・夏・冬の乾燥など）を含む題材は、その季節に合う日にだけ選ぶ。`scripts/lib/season-guard.mjs`（全サイト共通の型）が題名と検索語から季節を読み、選ぶ日の14日前から選べる。合わない日は飛ばすだけで、使い切りにも失敗にもしない（元の順のまま、季節が来たら選ばれる）。実行の記録に `seasonDeferred`（飛ばした本数）と題名（5本まで）を残す。お題の補充の「未使用」の数は、今日選べるものだけを数える。補充のプロンプトには「いつ記事になるか」の一文が入り、記事になりそうな月に合わない候補は機械で落とす。このサイトの地名・店名で誤判定したものは `scripts/lib/site-season.mjs` の `extraNeutral` に足す。試験は `npm run season:test`。

```
Vercel Cron（vercel.json の crons。本番のデプロイだけで動く）
  毎日 9:20（日本時間）   /api/cron/daily-post?slot=topics（お題の補充。下の「お題が尽きない仕組み」）
  毎日 10:40             /api/cron/daily-post
  予備 15:40             /api/cron/daily-post?slot=backup（同じ path は1つしか登録されないので、クエリで分ける）
  → src/app/api/cron/daily-post/route.ts（Authorization: Bearer CRON_SECRET を確かめる。maxDuration 800 秒）
  → scripts/lib/blog-cron.mjs の runDailyPost
      1. その日（日本時間）の自動投稿が Vercel Blob（blog/posts/<日付>/）か content/blog（前付けに source: auto と date）にあれば、何もしない
      2. その日の鍵 blog/locks/<日付>.json を「無いときだけ作る」（同時に2つ動かさない。Vercel Cron は同じ回を2回呼ぶことがある）
      3. 店舗情報の二重管理を確かめる（scripts/check-shop-facts.mjs。ずれていれば書かない）
      4. 既存の記事（content/blog ＋ Blob）を読み、scripts/generate-blog.mjs の generateOne で1本書いて品質ゲートにかける。
         落ちたら、落ちた理由と直し方を添えて同じお題を最大2回まで書き直させる
         （お題は日付で決まる。その日に試して落ちたお題は、その日はもう選ばない）
      5. 通れば blog/posts/<日付>/<日付>-<slug>.md を置く＝そのまま公開（content/blog と同じ形・同じファイル名。上書きしない）。
         書き直しても落ちたお題は公開しない・下書きにもしない。同じ回の中で別のお題を試す
         （最大3本。次のお題を始めるのは「経過＋1.3×それまでで一番長かった1本＋60秒＜600秒」のときだけ）。
         選べるお題が無ければ、その場でお題を1回だけ補充してから書く。どの場合も鍵を消す
  → 公開したら：一覧（/blog）・記事（/blog/<slug>）・sitemap.xml を描き直す（ISR。応答を返したあとに効く。届かなくても1時間ごとに描き直す）
  → 実行の記録：blog/runs/<日付>/<時刻>-<回>-<結果>-<お題の id>.json（結果は published・skipped・failed。
    attempts に、試したお題ごとの結果・書き直しの経過・使った量（usage）・費用（US$）、落ちたお題は案と理由も残す。
    2026-12-07 朝の2回だけは、当時の名前の draft）
  → 予備の回：その日の記事があれば、本番の /blog/<slug> が 200・h1 が題名と同じかを公開のドメインで確かめる。
    出ていなければ描き直しをもう一度指示し、ログ（"blog.verify"）に残す
```

サイトの読み出し（`src/lib/blog.ts` の `getAllPosts`）は、content/blog（手書きの記事）と Blob の記事を合わせる。
同じ slug・同じ intent は content/blog を優先する。Blob の記事は content/blog と同じ形なので、そのまま `content/blog/` に移してコミットできる。

次のどれかに引っかかった案は**公開しない**（2026-12-07 夜から下書きも作らない。依頼者の指示「下書きせずにそのまま反映させて」）。
理由を添えて同じお題を2回まで書き直させ、それでも落ちれば同じ回の中で別のお題を試す。落ちた案と理由は実行の記録にだけ残る。
ゲート（下の一覧・類似度）は緩めていない。

- 本文の長さ・見出しの数が基準から外れている
- `src/data/shop.ts` にない金額・時刻・徒歩分数を書いた
- 在庫やイベント開催を断定した／飲食提供があるように書いた／所在地を梅田と書いた／特定のゲームを「おすすめ」と書いた
- 挙げたゲームが実在しない、または本文中の人数がデータと食い違う
- 内部リンクの行き先が存在しない、リンクが2本未満
- すでにある記事と内容が近すぎる（2-gram類似が45%超）

#### 書き手のモデル（2026-12-07 夜から Sonnet 5.5）

モデルは `claude-sonnet-5-5`・effort `high`（環境変数 `CLAUDE_MODEL`・`CLAUDE_EFFORT` で変えられる）。
依頼者の指示（2026-12-07「それもやって」。1回およそ US$0.2 まで了承）。それまでの Haiku 4.5 は、本番の2回とも品質ゲートに落ちた
（本文に名前の無いゲームを games に挙げる・表記の揺れ〔ウィングスパン／ウイングスパン〕・一覧にない slug を作る・「おすすめです」と書く・description が短い）。
あわせてプロンプトを直した（ゲートはそのまま）：お題に近いゲームの一覧（名前｜slug｜人数｜時間｜ジャンル｜重さ｜仕組み。単体で遊べない拡張と、名前が2つある登録は除く）を渡し、
「本文に名前を書いたゲームの slug を一覧から写して games に全部入れる・一覧にない名前と slug は書かない」「おすすめ／オススメ／一押し／イチオシはどの形でも書かない」
「内部リンクの行き先の意味」をはっきり書く。応答の形は JSON Schema（structured outputs）で固定し、ストリーミングで受け取る（考える分も max_tokens 32000 に数える）。
安全の判定で断られたときは、同じ呼び出しの中で Sonnet 5 に回す（server-side fallback。ボードゲームの記事ではまず起きない）。
費用は usage から計算して実行の記録（attempts の costUsd）に残す。

#### お題が尽きない仕組み（2026-12-07 夜から。依頼者の指示「補充しなくても全てのページ完全自動で投稿されるようにして」）

お題は、人が書いた `scripts/generate-blog.mjs` の `TOPICS`（20本。2026-12-07 の時点で手書きの記事が4本を使い、残り16本）を先に使い、
使い切ったら、自動で足したお題（Vercel Blob の `blog/state/topics-auto.json`）を古い順に使う。どちらも同じ書き方・同じ品質ゲートを通る。
公開済みの `intent` は二度と選ばれない。人がお題を足す必要はない（足すなら `TOPICS` に追記してよい。先に使われる）。

- 毎日 9:20 の `?slot=topics`：未使用のお題が30本未満なら、Claude（書き手と同じモデル・effort）に候補を12〜20本出させ、機械で確かめて足す（1回の実行で最大2回呼ぶ）。
  30本以上なら API を呼ばずに skipped。投稿の回でお題が1つも選べないときも、その場で1回だけ足す
- 候補に渡すもの：使ってよい事実（店舗の事実 `SHOP_FACTS` と、ゲームの一覧〔ボドゲーマの登録〕から作った仕組み・ジャンル・重さ・人数。それぞれに id）、
  すでにあるお題・公開済みの記事・最近うまく書けなかったお題、ほかのページが受け持つ検索意図（トップ・料金・アクセス・FAQ・販売・カレンダー・求人・ゲーム一覧・
  人数／時間／協力の一覧・ジャンル・場面・エリア。route.ts の `ownedPages`）、今日の日付と季節
- 機械で落とすもの（理由は実行の記録に残る）：形（項目・長さ・カテゴリ）／前に使った id／記事の品質ゲートの禁止表現／勧める・順位をつける言葉（おすすめ・人気・ランキング・◯選・定番・名作 など。
  店としての「おすすめ」はスタッフが選んだものだけ）／イベント・季節行事・時期・新作／料金・営業案内・予約・求人／口コミ・評価／「◯人」以外の数字／ゲームの名前（仕組みの言葉の一部、たとえばセットコレクションの「セット」は数えない）／
  使ってよい事実にない `factsUsed`／同じ検索意図（語の集まりが同じか片方に含まれる、または語をつなげた文字列が片方に含まれる）／
  題名の近さ（2-gram の Dice 係数。しきい値は人が書いたお題の題名どうしの最大値＋0.05、0.5 を超えない。2026-12-07 の測定で最大 0.387 → **0.437**）／
  ほかのページが受け持つ検索意図（検索語、または「ボードゲーム」の語を除いた題名の近さ）
- 書き込みは足すだけ（消さない）。お題の鍵 `blog/locks/topics.json`（無いときだけ作る・15分より古い鍵は ETag で引き継ぐ・どの結果でも消す）を持っている間だけ書く
- 実行の記録：`blog/runs/<日付>/<時刻>-topics-<added|skipped|failed>.json`（件数・採った題名・捨てた候補と理由・使った量・費用・秒）

#### 確かめる・手で動かす・止める

- 結果：Vercel のダッシュボード → boardgame-lab → Storage → Blob のストア → Browse の `blog/runs/<日付>/`（記事は `blog/posts/<日付>/`）。
  Logs で `blog.daily` を検索しても見られる（本文は出さない）
- 手で動かす（本番の Cron と同じ呼び出し）：リンク済みのフォルダで `vercel crons run /api/cron/daily-post`。その日の記事があれば公開の確認だけ。
  お題の補充は `MSYS_NO_PATHCONV=1 vercel crons run "/api/cron/daily-post?slot=topics"`（Git Bash では `MSYS_NO_PATHCONV=1` が要る）
- 書いて検査するだけ：`CRON_SECRET` を付けて `/api/cron/daily-post?dry=1`（保存しない。案を応答に出す）
- 止める：`vercel.json` の `crons` を外して公開し直す（ダッシュボードの Settings → Cron Jobs で止めることもできる）
- 公開した記事を取り下げる：Blob の `blog/posts/<日付>/<日付>-<slug>.md` を消す（Blob の一覧のキャッシュとページの描き直しがそれぞれ1時間ごとなので、一覧・記事・sitemap.xml から消えるまで最長2時間ほど）。
  その日のうちに予備の回が新しい記事を書かないようにするなら、Cron を止めてから

```bash
npm run blog:test                                   # 偽の Claude API とメモリーの Blob で、自動投稿とお題の補充の流れを確かめる（外部に何も送らない）
DRY_RUN_FIXTURE=path/to.json npm run blog:generate  # APIを使わずに検証だけする（content/blog に書く）
```

#### （使っていない）GitHub Actions の方式（〜2026-12-05）

`.github/workflows/blog.yml` が毎日 10:40 JST に `npm run blog:generate`（content/blog に1本書く）→ `npm run build` → main に push していた。
2026-12-07 に schedule を外した。手で動かすときは入力の `legacy` に `yes` と入れる（Vercel Cron を止めたときだけ。2つの方式を同時に動かさない）。

---

## 公開前の確認

```bash
npm run build
node scripts/audit-site.mjs      # 出力HTMLを読んで、リンク切れ・title/description重複・alt抜けを見る
npx next start -p 4321 &
node scripts/audit-render.mjs    # 実際にブラウザで開いて、横スクロール・画像抜け・h1の数を見る
```

`audit-site.mjs` は旧サイトのURL（`/system` `/access` `/contact` `/schedule` `/news`
`/part-timejob` と日本語スラッグのお知らせ7本）がすべて生きていることも確認します。
**URLを変える改修をするときは、必ずこの検査を通してください。**

---

## 本番公開（ドメインの切り替え）

2026-11-30 に公開しました（店舗が Wix の DNS を書き換えた）。ここは、そのときの手順と、元に戻すときの値です。
**DNS の変更と旧サイトの公開停止は、指示があるまで行いません。**

切り替える前の状態（2026-11-27 に、公開されている DNS を確認）

- boardgame-lab.com の DNS は Wix が管理している（ネームサーバー ns10/ns11.wixdns.net）。レコードは Wix の管理画面で編集する
- 旧サイトは Wix。元に戻すときは、次の値に戻す（Wix のヘルプ「A レコードと CNAME レコードをデフォルト値に戻す」の手順でもよい）
  - `@`（boardgame-lab.com）の A：185.230.63.186 / 185.230.63.171 / 185.230.63.107
  - `www` の CNAME：cdn3.wixdns.net
- 店舗のメールは Google Workspace（MX が aspmx.l.google.com ほか）。TXT に Google の SPF と google-site-verification がある。
  **MX と既存の TXT は消さない・変えない**（消すと店舗のメールが止まる）
- AAAA・CAA のレコードは無い（IPv6 で旧サイトが残る心配も、証明書の発行が止められる心配も無い）

手順

1. 未反映の変更を本番に出し、Vercel の Production に `NEXT_PUBLIC_SITE_URL=https://www.boardgame-lab.com` を入れて再デプロイする。
   入れ忘れると、robots.txt が全ページ拒否のまま・サイトマップが空のままになる
2. Vercel の Settings → Domains に `www.boardgame-lab.com` と `boardgame-lab.com` を足し、`boardgame-lab.com` は www へリダイレクトにする
3. Wix の DNS で、`@` の A と `www` の CNAME だけを、Vercel の画面に出る値に書き換える。
   Wix のアカウントは店舗のものなので、1・2 が済んでから店舗にお願いする（店舗の閉店中に）。
   Wix の画面では「ドメイン」→ ドメインの横の「ドメイン設定」→「DNS レコードを管理」。
   A は、ホスト名がドメインのレコードを「編集」して値を書き換え、同じホスト名の A が残っていれば「その他のアクション」→「削除」で消す（残すと旧サイトと混ざる）。
   CNAME は、ホスト名が www のレコードを「編集」して値を書き換える
4. お問い合わせフォームは、切り替えが済んでから設定する（2026-12-03 に設定した。Wix の DNS にサブドメインのレコードを足せた。→「お問い合わせフォーム」）
5. 反映を待って確かめる（Wix の案内では最大48時間。証明書は Vercel が自動で発行する）
   - `https://www.boardgame-lab.com/` が新サイトで開き、`boardgame-lab.com` が www に移る
   - 本番ドメインには X-Robots-Tag が付かず、robots.txt がクロールを許可し、sitemap.xml に www のURLが並ぶ
   - 旧サイトのURL（上の検査と `src/lib/redirects.ts`）がつながる
   - 店舗のメールがこれまでどおり届く。フォームを使うなら、テスト送信が届く
6. 公開後は Google Search Console でサイトマップを送り、旧URLの 404 が出ていないか数週間見る（所有権の確認に TXT を足すときは、既存の TXT を残したまま追加する）。
   旧 Wix サイトは、落ち着くまで消さない。Wix でドメインや Google Workspace を契約している場合、それは解約しない

---

## ディレクトリ

```
src/
  app/            ページ（App Router）
  components/     UI部品
  data/           店舗情報・お知らせ・シーン・エリア・FAQ・求人・ゲームデータ
  lib/            SEO・ゲーム・ブログ・リダイレクト
content/
  games/          608タイトルの本文（slug をキーにしたJSON）
  blog/           読みものの記事（Markdown）
data/source/      取得した元データ（サイトには出ない）
scripts/          データ生成と検証
public/           画像・games-index.json
```

## デザインの方針（2026-10 に変更）

店舗から「会社のホームページのように見える。のんびりできる、おしゃれなカフェのような雰囲気に」という要望があり、見た目を作り直しました。

- **配色**：紺と水色をやめ、生成りの地にココア色・キャラメル色を合わせています（`src/app/globals.css` の `@theme`）。ロゴの水色とオレンジは差し色としてだけ使います。
- **書体**：見出しは丸ゴシック（Zen Maru Gothic、`next/font`）。本文はシステムフォントのままです。
- **形**：写真やカードの角を大きく丸め、料金は「品名 …… 値段」のメニュー表の書き方にしています（`.menu-row`）。
- **ロゴ**：ヘッダーとフッターの「BODOlab.」は文字を組まず、店舗の料金ポスターから切り出した図版（`public/logo-wordmark.png`、黒文字に水色の差し色）を使います。黒い文字なので、ヘッダーの背景は常に明るい色です。
- **書かないこと**：飲食の販売はないので、title・H1・本文で「カフェ」とは名乗りません。雰囲気は色・書体・余白で出します。
