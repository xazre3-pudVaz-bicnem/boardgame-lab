import Link from 'next/link';
import { activeSpecialHours, specialHoursLine } from '@/data/shop';

/**
 * 年末年始など、いつもと違う営業時間のお知らせ（shop.hours.special）。期間が終わったら何も出さない。
 * 日付で出し分けるので、これを置くページは revalidate（1時間ごとの作り直し）を入れておく。
 */
export default function SpecialHoursNote({ className = '' }: { className?: string }) {
  const list = activeSpecialHours();
  if (!list.length) return null;
  return (
    <div className={`space-y-3 ${className}`}>
      {list.map((s) => (
        <div key={s.from} className="rounded-lg border border-amber/50 bg-amber-wash px-4 py-3.5 text-[0.88rem] leading-[1.8] text-amber-ink">
          <p className="font-bold">{s.label}の営業時間</p>
          <p className="mt-1">
            {specialHoursLine(s)}
            {s.weekendPricing ? '期間中は土日祝日の料金です。' : ''}
            {s.note ?? ''}
          </p>
          {s.news ? (
            <p className="mt-1">
              <Link href={`/news/${encodeURIComponent(s.news)}`} className="font-semibold underline underline-offset-2">
                お知らせを見る
              </Link>
            </p>
          ) : null}
        </div>
      ))}
    </div>
  );
}
