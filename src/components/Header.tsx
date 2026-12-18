'use client';

import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { shop } from '@/data/shop';
import { ClockIcon, FormIcon, MailIcon, PhoneIcon, PinIcon } from '@/components/icons';

const nav = [
  { href: '/games', label: 'ゲーム', en: 'Games' },
  { href: '/shop', label: '販売', en: 'Shop' },
  { href: '/system', label: '料金・利用案内', en: 'System' },
  { href: '/scene', label: '目的別', en: 'Scene' },
  { href: '/schedule', label: 'イベント', en: 'Event' },
  { href: '/news', label: 'お知らせ', en: 'News' },
  { href: '/access', label: 'アクセス', en: 'Access' },
  // 店舗の依頼（2026-11-12）：三本線のメニューからもお問い合わせページへ。2026-12-17 からはPCの上部にも出す
  { href: '/contact', label: 'お問い合わせ', en: 'Contact' },
];

/**
 * スマホの画面の下にいつも出しておく案内（lg 未満）。
 * 店舗の依頼（2026-12-17）：「スマホでは三本線のメニューに案内がまとまっていて見つけにくい。
 * メニューを開かずに、料金・営業時間や連絡先（電話・メール・お問い合わせフォーム）にたどり着けるように」。
 * 席の予約は、上のヘッダーの「予約」ボタン。
 */
const bar = [
  { href: '/system', label: '料金・時間', Icon: ClockIcon },
  { href: '/access', label: 'アクセス', Icon: PinIcon },
  { href: `tel:${shop.tel.value.replace(/-/g, '')}`, label: '電話', Icon: PhoneIcon },
  { href: `mailto:${shop.email.value}`, label: 'メール', Icon: MailIcon },
  { href: '/contact', label: 'お問い合わせ', Icon: FormIcon },
];

export default function Header() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    document.body.style.overflow = open ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [open]);

  return (
    <>
    <header
      /*
        backdrop-filter を持つ要素の中では position:fixed が効かなくなるため、
        ドロワーはこのヘッダーの外（下の <div>）に absolute で出す。
      */
      /*
        ロゴは黒い文字なので、ヘッダーの背景は常に明るい色にする（写真の上で透明にしない）。
        スクロールしたら下に細い影を足すだけ。
      */
      className={`site-header fixed inset-x-0 top-0 z-50 bg-paper/92 backdrop-blur-lg transition-shadow duration-500 ease-[var(--ease-out-expo)] ${
        scrolled || open ? 'shadow-[0_1px_0_rgba(75,56,45,0.1)]' : ''
      }`}
    >
      <div className="relative mx-auto flex h-16 w-full max-w-[92rem] items-center justify-between px-4 sm:h-20 sm:px-6 lg:px-10">
        <Link href="/" className="flex shrink-0 items-center gap-2.5" aria-label="BODOlab. ホームへ">
          <Image src="/logo-mark.png" alt="" width={40} height={40} className="h-9 w-9 sm:h-10 sm:w-10" priority />
          {/* 文字は組まずに、店舗のロゴ図版（黒文字・水色の差し色）をそのまま使う */}
          <Image
            src="/logo-wordmark.png"
            alt="BODOlab."
            width={143}
            height={26}
            className="h-[22px] w-auto sm:h-[26px]"
            priority
          />
        </Link>

        <nav aria-label="メインナビゲーション" className="hidden lg:block">
          <ul className="flex items-center gap-7">
            {nav.map((n) => {
              const active = pathname === n.href || pathname.startsWith(`${n.href}/`);
              return (
                <li key={n.href}>
                  <Link
                    href={n.href}
                    className={`group flex flex-col items-center gap-0.5 text-[0.82rem] font-medium transition-colors ${
                      active ? 'text-accent-ink' : 'text-ink hover:text-accent-ink'
                    }`}
                  >
                    {n.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="flex items-center gap-2" data-cv-pos="header">
          {/*
            スマホでも常に見えるようにする（検索から来る人の多くがスマホのため）。
            幅の狭い画面では「予約」だけにして、ロゴとメニューのボタンと並べても収まるようにする。
          */}
          <a
            href={shop.reservationUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="ご来店予約（予約フォームが新しいタブで開きます）"
            className="inline-flex min-h-10 items-center rounded-full bg-cocoa px-3.5 py-2 text-[0.78rem] font-semibold whitespace-nowrap text-white transition-all duration-300 hover:-translate-y-0.5 hover:bg-cocoa-deep sm:px-5 sm:py-2.5 sm:text-[0.82rem]"
          >
            <span className="hidden min-[380px]:inline">ご来店</span>予約
          </a>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-controls="mobile-nav"
            aria-label={open ? 'メニューを閉じる' : 'メニューを開く'}
            className="flex h-11 w-11 items-center justify-center rounded-full text-ink transition-colors hover:bg-ink/5 lg:hidden"
          >
            <span className="relative block h-3.5 w-5" aria-hidden="true">
              <span
                className={`absolute left-0 block h-[1.5px] w-5 bg-current transition-all duration-300 ${open ? 'top-1.5 rotate-45' : 'top-0'}`}
              />
              <span
                className={`absolute top-1.5 left-0 block h-[1.5px] w-5 bg-current transition-opacity duration-200 ${open ? 'opacity-0' : ''}`}
              />
              <span
                className={`absolute left-0 block h-[1.5px] w-5 bg-current transition-all duration-300 ${open ? 'top-1.5 -rotate-45' : 'top-3'}`}
              />
            </span>
          </button>
        </div>
      </div>

      {/* モバイルドロワー：親が backdrop-blur を持つので fixed ではなく absolute + top-full で出す */}
      <div
        id="mobile-nav"
        hidden={!open}
        className="absolute inset-x-0 top-full max-h-[calc(100dvh-4rem)] overflow-y-auto border-t border-line bg-paper lg:hidden"
      >
        <nav aria-label="モバイルナビゲーション" className="px-5 py-6">
          <ul className="divide-y divide-line">
            {nav.map((n) => (
              <li key={n.href}>
                <Link href={n.href} className="flex items-baseline gap-3 py-4 text-[1rem] font-medium text-ink">
                  {n.label}
                </Link>
              </li>
            ))}
            <li>
              <Link href="/scene/first-time" className="flex items-baseline gap-3 py-4 text-[1rem] text-ink">
                はじめての方へ
              </Link>
            </li>
            <li>
              <Link href="/blog" className="flex items-baseline gap-3 py-4 text-[1rem] text-ink">
                コラム
              </Link>
            </li>
          </ul>
          <div className="mt-6 grid gap-3">
            <a
              href={shop.reservationUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-12 items-center justify-center rounded-full bg-cocoa px-6 text-[0.9rem] font-semibold text-white"
            >
              ご来店予約フォーム
            </a>
            <a
              href={`tel:${shop.tel.value.replace(/-/g, '')}`}
              className="flex min-h-12 items-center justify-center rounded-full border border-cocoa/25 px-6 text-[0.9rem] font-semibold text-cocoa"
            >
              電話で問い合わせる（{shop.tel.value}）
            </a>
          </div>
          <ul aria-label="公式SNS" className="mt-5 flex flex-wrap justify-center gap-x-2 text-[0.88rem]">
            {[
              shop.links.line ? { href: shop.links.line, label: '公式LINE' } : null,
              { href: shop.links.instagram, label: 'Instagram' },
              { href: shop.links.x, label: 'X（旧Twitter）' },
            ]
              .filter((l) => l !== null)
              .map((l) => (
                <li key={l.href}>
                  <a
                    href={l.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center px-3 text-ink-soft underline decoration-line underline-offset-4"
                  >
                    {l.label}
                  </a>
                </li>
              ))}
          </ul>
        </nav>
      </div>
    </header>

    {/*
      画面の下の案内。ヘッダー（backdrop-filter あり）の中に置くと position:fixed が効かないので、外に出す。
      三本線のメニューを開いているあいだは隠す（メニューの下の端に重ならないように）。
      body の下の余白（layout.tsx）は、このバーの高さに合わせてある。
    */}
    <nav
      aria-label="料金・アクセス・連絡先"
      data-cv-pos="bottom-bar"
      hidden={open}
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-paper/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-lg lg:hidden"
    >
      <ul className="mx-auto grid max-w-xl grid-cols-5">
        {bar.map(({ href, label, Icon }) => {
          const current = href.startsWith('/') && (pathname === href || pathname.startsWith(`${href}/`));
          const cls = `flex min-h-14 flex-col items-center justify-center gap-1 px-0.5 text-[0.68rem] leading-none font-medium whitespace-nowrap ${
            current ? 'text-accent-ink' : 'text-ink'
          }`;
          const inner = (
            <>
              <Icon className={`h-[1.3rem] w-[1.3rem] ${current ? 'text-accent-ink' : 'text-cocoa'}`} />
              {label}
            </>
          );
          return (
            <li key={href}>
              {href.startsWith('/') ? (
                <Link href={href} aria-current={current ? 'page' : undefined} className={cls}>
                  {inner}
                </Link>
              ) : (
                <a href={href} className={cls}>
                  {inner}
                </a>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
    </>
  );
}
