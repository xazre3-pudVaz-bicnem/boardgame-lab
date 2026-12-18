/**
 * お問い合わせフォームの送信設定。サーバー側（contact/page.tsx と contact/actions.ts）だけで読む。
 *
 * 環境変数（Vercel の Environment Variables に入れる。キーと受信・送信の設定はリポジトリには書かない）
 *   RESEND_API_KEY     … Resend のAPIキー
 *   CONTACT_TO_EMAIL   … 問い合わせを受け取るアドレス。店舗の指定は 2026-11-12 のLINE
 *                        （画面に出すお客様向けのアドレスは shop.ts の email。2026-12-17 の依頼で載せた。
 *                         いまは同じアドレスだが、受信先だけを変えられるように分けている）
 *   CONTACT_FROM_EMAIL … 送信元。Resend で認証したドメインのアドレス（`表示名 <アドレス>` の形でもよい）
 *
 * 3つが揃うまでは、フォームを画面に出さない（動かないフォームを置かない）。
 *
 * 送信元のドメインは、本番ドメインが決まってから Resend で認証する（DNS にレコードを足す作業が要る）。
 * Resend のテスト用の送信元 onboarding@resend.dev は、Resend のアカウントに登録したアドレス宛てにしか送れない
 * テスト専用のものなので、既定値にはしない（動作確認で使うときだけ、CONTACT_FROM_EMAIL に明示して入れる）。
 */

export type ContactConfig = { apiKey: string; to: string; from: string };

export function contactConfig(): ContactConfig | null {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const to = process.env.CONTACT_TO_EMAIL?.trim();
  const from = process.env.CONTACT_FROM_EMAIL?.trim();
  if (!apiKey || !to || !from) return null;
  return { apiKey, to, from };
}
