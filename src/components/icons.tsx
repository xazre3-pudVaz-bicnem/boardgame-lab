/**
 * 連絡先・案内のボタンに添える、線だけの小さなアイコン。
 * 文字の横に添える飾りなので、読み上げからは外す（aria-hidden）。意味はボタンの文字で伝える。
 */

type IconProps = { className?: string };

function Svg({ className = 'h-5 w-5', children }: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      {children}
    </svg>
  );
}

/** 時計（営業時間・料金） */
export const ClockIcon = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </Svg>
);

/** 地図のピン（アクセス） */
export const PinIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z" />
    <circle cx="12" cy="10" r="2.3" />
  </Svg>
);

/** 電話 */
export const PhoneIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M6.6 3.8 9 3.5l1.6 4-2 1.3a11 11 0 0 0 6.6 6.6l1.3-2 4 1.6-.3 2.4a2 2 0 0 1-2 1.7A16.5 16.5 0 0 1 4.9 5.8a2 2 0 0 1 1.7-2Z" />
  </Svg>
);

/** メール */
export const MailIcon = (p: IconProps) => (
  <Svg {...p}>
    <rect x="3.5" y="5.5" width="17" height="13" rx="2" />
    <path d="m4 7 8 6 8-6" />
  </Svg>
);

/** ふきだし（お問い合わせフォーム） */
export const FormIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M5 4.5h14a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5h-7l-4.5 3.5v-3.5H5A1.5 1.5 0 0 1 3.5 15V6A1.5 1.5 0 0 1 5 4.5Z" />
    <path d="M8 9h8M8 12h5" />
  </Svg>
);

/** LINE（文字の「LINE」を添えて使う。公式ロゴは使わない） */
export const ChatIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 4c4.7 0 8.5 3 8.5 6.8 0 3.7-3.8 6.7-8.5 6.7-.8 0-1.6-.1-2.3-.3L6 19.5l.6-3.4C4.6 14.9 3.5 13 3.5 10.8 3.5 7 7.3 4 12 4Z" />
  </Svg>
);
