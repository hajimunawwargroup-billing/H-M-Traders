import { useEffect, useState } from 'react';
import { DEFAULT_LOGO_PATH } from '../store/seedData';

interface BrandLogoProps {
  logoDataUrl?: string | null;
  size?: 'sm' | 'md' | 'lg';
  inverted?: boolean;
}

export function BrandLogo({ logoDataUrl, size = 'md', inverted = false }: BrandLogoProps) {
  const effectiveSrc = logoDataUrl || DEFAULT_LOGO_PATH;
  const isDefaultLogo = effectiveSrc === DEFAULT_LOGO_PATH;
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [effectiveSrc]);

  const dimensions =
    size === 'sm' ? 'h-8 w-8' : size === 'lg' ? 'h-14 w-14' : 'h-10 w-10';

  if (effectiveSrc && !imgFailed) {
    return (
      <div
        className={`${dimensions} shrink-0 overflow-hidden rounded-md border flex items-center justify-center ${
          isDefaultLogo
            ? 'border-slate-800/80 bg-black dark:border-slate-700'
            : 'border-slate-200 bg-white dark:border-slate-700'
        }`}
      >
        <img
          src={effectiveSrc}
          alt="H.M TRADERS logo"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className={
            isDefaultLogo
              ? 'h-full w-full object-cover object-center'
              : 'h-full w-full object-contain p-0.5'
          }
        />
      </div>
    );
  }

  return (
    <div
      className={`${dimensions} shrink-0 rounded-md flex items-center justify-center ${
        inverted
          ? 'bg-white text-slate-900'
          : 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
      }`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 40 40" className="h-full w-full p-1.5" fill="none">
        <rect
          x="2"
          y="2"
          width="36"
          height="36"
          rx="5"
          stroke="currentColor"
          strokeWidth="2"
          strokeOpacity="0.3"
        />
        <path
          d="M9 11V29M17 11V29M9 20H17M22 29V11L27 21L32 11V29"
          stroke="currentColor"
          strokeWidth="2.6"
          strokeLinecap="square"
          strokeLinejoin="miter"
        />
      </svg>
    </div>
  );
}
