import { useEffect, useState } from 'react';

interface BrandLogoProps {
  logoDataUrl?: string | null;
  size?: 'sm' | 'md' | 'lg';
  inverted?: boolean;
}

export function BrandLogo({ logoDataUrl, size = 'md', inverted = false }: BrandLogoProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [logoDataUrl]);

  const dimensions =
    size === 'sm' ? 'h-8 w-8' : size === 'lg' ? 'h-14 w-14' : 'h-10 w-10';

  if (logoDataUrl && !imgFailed) {
    return (
      <div className={`${dimensions} shrink-0 overflow-hidden rounded-md border border-slate-200 bg-white flex items-center justify-center dark:border-slate-700`}>
        <img
          src={logoDataUrl}
          alt="H.M TRADERS logo"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-contain p-0.5"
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
