'use client';

import { track } from '@vercel/analytics';
import { useEffect } from 'react';
import { shop } from '@/data/shop';

/**
 * 予約・問い合わせにつながるリンクが押された回数を、Vercel Web Analytics のカスタムイベントで数える。
 * 「検索からは来ているのに、予約や問い合わせにつながっていない」（店舗、2026-12-16）を、
 * どのページから押されているかで確かめるため。
 *
 * ボタンごとに処理を書かず、ページ全体のクリックを1か所で見て、リンク先で種類を決める。
 *   reserve_click  … ご来店予約フォーム（外部の予約サイト）
 *   line_click     … 公式LINE
 *   tel_click      … 電話
 *   mail_click     … メール（mailto:。2026-12-17 から）
 *   contact_click  … お問い合わせフォーム（/contact）へ移るリンク
 * 送信の完了は ContactForm.tsx が contact_submit で数える。
 *
 * 送るのは、押したページのパスと、ボタンの置き場所（data-cv-pos）だけ。個人を特定する情報は送らない。
 * Vercel の Pro プランのカスタムイベントで、プロパティは2つまでにしている。
 */

const RESERVE_PREFIX = shop.reservationUrl.split('?')[0];

function kindOf(a: HTMLAnchorElement): string | null {
  const href = a.getAttribute('href') ?? '';
  if (href.startsWith('tel:')) return 'tel_click';
  if (href.startsWith('mailto:')) return 'mail_click';
  if (href.startsWith(RESERVE_PREFIX)) return 'reserve_click';
  if (shop.links.line && href.startsWith(shop.links.line)) return 'line_click';
  if (href === '/contact' || href.startsWith('/contact?') || href.startsWith('/contact#')) return 'contact_click';
  return null;
}

export default function CvTracker() {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a');
      if (!a) return;
      const kind = kindOf(a);
      if (!kind) return;
      let page = window.location.pathname;
      try {
        page = decodeURIComponent(page);
      } catch {
        // 読めないパスはそのまま
      }
      const pos = a.closest<HTMLElement>('[data-cv-pos]')?.dataset.cvPos ?? 'other';
      track(kind, { page: page.slice(0, 200), pos });
    };
    document.addEventListener('click', onClick, { capture: true });
    return () => document.removeEventListener('click', onClick, { capture: true });
  }, []);
  return null;
}
