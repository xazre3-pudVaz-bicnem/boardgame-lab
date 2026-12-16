import type { Metadata } from 'next';
import Link from 'next/link';
import Photo from '@/components/Photo';
import { ClosedDays, MonthEventList } from '@/components/events/MonthEvents';
import { Breadcrumbs, Button, Container } from '@/components/ui';
import { currentCalendar, type MonthCalendar, monthLabel, upcomingEvents } from '@/data/calendar';
import { newsByDate } from '@/data/news';
import { abs, shop } from '@/data/shop';
import { breadcrumbSchema, buildMetadata, eventSchema, JsonLd } from '@/lib/seo';

/*
 * その月の営業カレンダー（src/data/calendar.ts）を出しているので、1時間ごとに作り直す（ISR）。
 * 月が終わったカレンダーは currentCalendar が null を返すので、月が変わってから1時間以内に表示が切り替わる。
 */
export const revalidate = 3600;

export const metadata: Metadata = buildMetadata({
  title: 'ボドゲ会・イベント・営業カレンダー｜テストプレイ会・貸切｜大阪・梅田中津 BODOlab.',
  description:
    'BODOlab.のイベントと営業カレンダー。月ごとのボドゲ会の予定と定休日、自作ボードゲームのテストプレイ会「ボドラボテスプ塾」（参加費500円・TwiPlaで申し込み）、貸切のご相談について。',
  path: '/schedule',
});

const crumbs = [{ name: 'ホーム', href: '/' }, { name: 'イベント・営業カレンダー' }];
const ev = shop.testPlayEvent.value;

/** カレンダーのこれからのイベント。テストプレイ会だけは内容と参加費が分かっているので、それも付ける */
function eventsSchema(cal: MonthCalendar) {
  return upcomingEvents(cal).map((e) =>
    e.href === '/schedule#test-play'
      ? eventSchema({ name: ev.name, startDate: e.startDate, url: abs(e.href), description: ev.notes[0], price: ev.fee })
      : eventSchema({
          name: e.title,
          startDate: e.startDate,
          url: abs('/schedule#calendar'),
          // カレンダーに書かれた補足（「この日は予約不可」など）はそのまま伝える
          ...(e.note ? { description: `${e.title}（${e.note}）` } : {}),
        }),
  );
}

export default function SchedulePage() {
  const pastEvents = newsByDate().filter((n) => n.category === 'イベント');
  const cal = currentCalendar();
  const events = cal ? eventsSchema(cal) : [];

  return (
    <>
      <JsonLd data={breadcrumbSchema(crumbs)} />
      {events.length ? <JsonLd data={events} /> : null}

      <div className="bg-paper-2 pt-24 pb-16 sm:pt-28 sm:pb-24">
        <Container>
          <Breadcrumbs items={crumbs} />
          <h1 className="mt-6 text-[clamp(1.5rem,4.4vw,2.2rem)] font-bold text-ink">イベント・営業カレンダー</h1>

          {/* その月のカレンダー（店舗が毎月作っている画像）。月が終わったら出さない（src/data/calendar.ts） */}
          {cal ? (
            <section id="calendar" className="mt-10 scroll-mt-24">
              <h2 className="text-[1.35rem] font-bold text-ink">{monthLabel(cal.month)}のカレンダー</h2>
              <div className="mt-6 grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-14">
                <figure>
                  <div className="relative mx-auto aspect-[4/5] max-w-[30rem] overflow-hidden rounded-lg bg-surface">
                    <Photo name={cal.image} fill priority sizes="(max-width:1024px) 92vw, 30rem" quality={85} className="object-contain" />
                  </div>
                  <figcaption className="mt-2 text-center text-[0.78rem] text-ink-faint">店舗が作っている{monthLabel(cal.month, false)}のカレンダー。</figcaption>
                </figure>
                <div>
                  <MonthEventList cal={cal} />
                  <ClosedDays cal={cal} className="mt-4" />
                  <ul className="mt-4 list-disc space-y-1 pl-5 text-[0.88rem] leading-[1.9] text-ink-soft marker:text-ink-faint">
                    {cal.notes.map((n) => (
                      <li key={n}>{n}</li>
                    ))}
                  </ul>
                  <p className="mt-4 text-[0.85rem] leading-relaxed text-ink-faint">
                    会の内容や参加方法は、お店のInstagram・公式LINEでご確認いただくか、店舗へお問い合わせください。予定は変わることがあります。
                  </p>
                </div>
              </div>
            </section>
          ) : null}

          {/*
            テスプ塾の開催風景の写真はまだ無いので、写真は置かない（通常のプレイ写真で埋めると開催風景と誤解されるため）。
            開催時の写真（顔が写らないもの）が届いたら、ここに足す。
          */}
          <div className="mt-14 max-w-3xl">
            <section id="test-play" className="scroll-mt-24">
              <h2 className="text-[1.35rem] font-bold text-ink">{ev.name}</h2>
              <p className="mt-4 text-[0.98rem] leading-[2] text-ink-soft">
                ボードゲーム製作者を応援する、テストプレイ会兼交流会です。自作のゲームを持ち込む人、これから作りたい人、
                まだ世に出ていないゲームを遊んでみたい人など、経験を問わず参加できます。
              </p>

              <dl className="mt-6 border-t border-line text-[0.95rem]">
                {[
                  ['開催', ev.schedule],
                  ['時間', ev.hours],
                  ['参加費', `${ev.fee}円（${ev.feeNote}）`],
                  ['申し込み', `${ev.entry}（各回の告知ページから）`],
                ].map(([k, v]) => (
                  <div key={k} className="grid grid-cols-[5.5rem_1fr] gap-3 border-b border-line py-3.5">
                    <dt className="text-ink-faint">{k}</dt>
                    <dd className="text-ink">{v}</dd>
                  </div>
                ))}
              </dl>

              <h3 className="mt-8 text-[1rem] font-bold text-ink">参加する前に</h3>
              <ul className="mt-3 list-disc space-y-2 pl-5 text-[0.92rem] leading-[1.9] text-ink-soft">
                {ev.notes.slice(1).map((n) => (
                  <li key={n}>{n}</li>
                ))}
                <li>自作ゲームを持ち込む場合は、どんなゲームか（必要人数・プレイ時間）を告知ページのコメントで知らせてください。</li>
              </ul>
              <p className="mt-5 text-[0.82rem] leading-relaxed text-ink-faint">
                {ev.scheduleNote}。開催日は変わることがあるので、必ずTwiPlaの告知をご確認ください。
              </p>
              <div className="mt-6">
                <Button href={shop.links.twipla} variant="solid" external>
                  TwiPlaで開催予定を見る
                </Button>
              </div>
            </section>
          </div>
        </Container>
      </div>

      <div className="bg-surface py-14 sm:py-20">
        <Container>
          <div className="grid gap-12 lg:grid-cols-2 lg:gap-16">
            <section>
              <h2 className="text-[1.15rem] font-bold text-ink">貸切</h2>
              <p className="mt-3 text-[0.95rem] leading-[1.95] text-ink-soft">{shop.pricing.privateHire.value}</p>
              <p className="mt-2 text-[0.95rem] leading-[1.95] text-ink-soft">ご希望の日時と人数を添えて、お問い合わせフォームからご相談ください。</p>
              <div className="mt-5 flex flex-wrap gap-3">
                <Button href="/contact?type=group" variant="outline">
                  貸切について相談する
                </Button>
                <Button href="/scene/group" variant="ghost">
                  友達・グループで来る場合
                </Button>
              </div>
            </section>

            <section>
              <h2 className="text-[1.15rem] font-bold text-ink">過去のイベント告知</h2>
              <p className="mt-2 text-[0.82rem] text-ink-faint">過去に実施したものです。現在も行っているかは店舗へお問い合わせください。</p>
              <ul className="mt-4 divide-y divide-line border-y border-line">
                {pastEvents.map((n) => (
                  <li key={n.slug}>
                    <Link href={`/news/${encodeURIComponent(n.slug)}`} className="flex gap-4 py-3 text-[0.9rem] hover:text-accent-ink">
                      <time dateTime={n.date} className="shrink-0 text-ink-faint tabular-nums">
                        {n.date.replace(/-/g, '.')}
                      </time>
                      {n.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          </div>
          <div className="mt-14">
            <Breadcrumbs items={crumbs} />
          </div>
        </Container>
      </div>
    </>
  );
}
