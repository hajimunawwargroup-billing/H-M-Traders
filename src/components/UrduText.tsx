import { containsUrdu } from '../utils/calculations';

interface UrduTextProps {
  text: string;
  className?: string;
}

export function UrduText({ text, className = '' }: UrduTextProps) {
  if (!text) return null;
  const isUrdu = containsUrdu(text);
  return (
    <span
      dir={isUrdu ? 'rtl' : 'auto'}
      lang={isUrdu ? 'ur' : undefined}
      className={`${isUrdu ? 'font-urdu inline-block' : ''} ${className}`.trim()}
    >
      {text}
    </span>
  );
}
