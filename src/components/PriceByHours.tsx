import { shop } from '@/data/shop';

/**
 * 利用時間ごとの料金（1人あたり）。
 * 「2〜3時間ならいくらか」で店を比べている人向け（2026-12 のキーワード調査）。
 * 数字は shop.ts の確認済みの料金（1時間ごとの料金と1日の上限）から計算するだけで、新しい料金は作らない。
 * 料金は1時間単位なので、ちょうどその時間を使った場合の金額を出す。
 */

const yen = (n: number) => `${n.toLocaleString()}円`;

export function priceRows() {
  const u = shop.pricing.unit.value;
  const c = shop.pricing.caps.value;
  const combos = [
    { unit: u.normal, weekday: c.weekday.normal, weekend: c.weekend.normal },
    { unit: u.share, weekday: c.weekday.share, weekend: c.weekend.share },
  ];
  // 4つの上限（通常・相席可 × 平日・土日祝）が、すべてかかり始める時間
  const lastHour = Math.max(...combos.flatMap((k) => [Math.ceil(k.weekday / k.unit), Math.ceil(k.weekend / k.unit)]));

  const cell = (k: (typeof combos)[number], h: number) => {
    const wd = Math.min(h * k.unit, k.weekday);
    const we = Math.min(h * k.unit, k.weekend);
    return wd === we ? yen(wd) : `平日${yen(wd)}／土日祝${yen(we)}`;
  };

  return Array.from({ length: lastHour }, (_, i) => i + 1).map((h) => ({
    label: h === lastHour ? `${h}時間以上` : `${h}時間`,
    normal: cell(combos[0], h),
    share: cell(combos[1], h),
  }));
}

export default function PriceByHours({ className = '', heading = '利用時間ごとの料金（1人あたり）' }: { className?: string; heading?: string }) {
  const rows = priceRows();
  return (
    <div className={className}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[20rem] border-y border-line text-left text-[0.92rem]">
          <caption className="mb-3 text-left text-[0.95rem] font-bold text-ink">{heading}</caption>
          <thead className="text-[0.78rem] text-ink-faint">
            <tr className="border-b border-line">
              <th scope="col" className="py-2.5 pr-4 font-medium">
                利用時間
              </th>
              <th scope="col" className="py-2.5 pr-4 text-right font-medium">
                通常
              </th>
              <th scope="col" className="py-2.5 text-right font-medium">
                相席可
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className="border-b border-line last:border-0">
                <th scope="row" className="py-2.5 pr-4 font-semibold whitespace-nowrap text-ink">
                  {r.label}
                </th>
                <td className="py-2.5 pr-4 text-right text-ink tabular-nums">{r.normal}</td>
                <td className="py-2.5 text-right text-ink tabular-nums">{r.share}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[0.78rem] leading-relaxed text-ink-faint">
        料金は1時間単位で、1日の上限を超えてかかることはありません。{shop.pricing.guaranteedHoursNote}
      </p>
    </div>
  );
}
