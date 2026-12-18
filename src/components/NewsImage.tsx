import Image from 'next/image';
import imageSizes from '@/data/news-images.json';

/**
 * お知らせ記事の告知画像。
 * 店舗が作った告知画像（福袋・キャンペーンのチラシなど）。元の画像は data/source/news/img にあり、
 * scripts/build-news-images.mjs が public/news に 480・960px の webp を書き出す。
 * 画像内の文字は本文としても書き起こしてあるので、altは内容の要約にとどめる。
 */
export default function NewsImage({
  name,
  alt,
  className = '',
  priority = false,
  sizes = '(max-width:768px) 92vw, 44rem',
}: {
  name: string;
  alt: string;
  className?: string;
  priority?: boolean;
  /** 表示される幅（next/image の sizes）。縦長のチラシを細く出すときなどに変える */
  sizes?: string;
}) {
  const meta = (imageSizes as Record<string, { width: number; height: number }>)[name];
  if (!meta) return null;

  return (
    <Image
      src={`/news/${name}-960.webp`}
      alt={alt}
      width={meta.width}
      height={meta.height}
      sizes={sizes}
      priority={priority}
      className={className}
    />
  );
}

export const newsImageKeys = Object.keys(imageSizes);
