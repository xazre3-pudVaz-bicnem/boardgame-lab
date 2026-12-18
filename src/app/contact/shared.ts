/**
 * お問い合わせフォームの、画面（ContactForm.tsx）と送信処理（actions.ts）で共用するもの。
 * 'use server' のファイルからは async 関数しか書き出せないので、定数と型はここに置く。
 */

/** お問い合わせの種類。並びはフォームの選択肢の順。 */
export const CATEGORIES = [
  '在庫確認・お取り置き・お取り寄せ',
  '貸切・団体利用のご相談',
  'メディア関連',
  'その他のご質問',
] as const;

/**
 * ほかのページのボタンから来たときに、最初から選んでおく種類（/contact?type=group など）。
 * 書き出しを入れておく種類は、本文の欄にその見出しを入れる（入れ忘れを減らすため）。
 * aboutMessage … ?about=（ゲーム名など）があるときの本文の書き出し。無ければ「「○○」について、」。
 */
export const CATEGORY_PRESETS = new Map<
  string,
  { category: (typeof CATEGORIES)[number]; message?: string; aboutMessage?: (about: string) => string }
>([
  ['stock', { category: CATEGORIES[0] }],
  // ゲームの詳細ページの「購入・取り寄せについて問い合わせる」（店舗の依頼、2026-12-17）
  ['buy', { category: CATEGORIES[0], aboutMessage: (about) => `「${about}」の購入・取り寄せについて、` }],
  ['group', { category: CATEGORIES[1], message: 'ご希望の日時：\n人数：\n' }],
  ['media', { category: CATEGORIES[2] }],
  ['other', { category: CATEGORIES[3] }],
]);

export type ContactField = 'name' | 'email' | 'tel' | 'category' | 'message';

export type ContactState = {
  ok: boolean;
  /** フォーム全体のメッセージ */
  message?: string;
  /** 項目ごとのエラー */
  errors?: Partial<Record<ContactField, string>>;
  /**
   * 入力値の控え。React 19 の form action は送信のたびに入力を初期化するので、
   * defaultValue に戻すためにここへ持ち帰る。
   */
  values?: Partial<Record<ContactField, string>>;
  /** 再描画を強制するためのカウンタ（key に使う） */
  attempt: number;
};

export const emptyContactState: ContactState = { ok: false, attempt: 0 };
