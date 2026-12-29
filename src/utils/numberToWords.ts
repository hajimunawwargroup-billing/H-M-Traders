const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];

const TENS = [
  '',
  '',
  'Twenty',
  'Thirty',
  'Forty',
  'Fifty',
  'Sixty',
  'Seventy',
  'Eighty',
  'Ninety',
];

const SCALES = ['', 'Thousand', 'Million', 'Billion', 'Trillion'];

function convertBelowThousand(num: number): string {
  const parts: string[] = [];
  const hundreds = Math.floor(num / 100);
  const remainder = num % 100;

  if (hundreds > 0) {
    parts.push(`${ONES[hundreds]} Hundred`);
  }

  if (remainder > 0) {
    if (remainder < 20) {
      parts.push(ONES[remainder]);
    } else {
      const ten = Math.floor(remainder / 10);
      const one = remainder % 10;
      parts.push(one > 0 ? `${TENS[ten]}-${ONES[one]}` : TENS[ten]);
    }
  }

  return parts.join(' ');
}

export function numberToWords(value: number): string {
  if (!Number.isFinite(value)) {
    return 'Zero Rupees Only.';
  }

  const isNegative = value < 0;
  const rounded = Math.round(Math.abs(value) * 100) / 100;
  const whole = Math.floor(rounded);
  const decimalPart = Math.round((rounded - whole) * 100);

  if (whole === 0 && decimalPart === 0) {
    return 'Zero Rupees Only.';
  }

  const chunks: string[] = [];
  let remaining = whole;
  let scaleIndex = 0;

  while (remaining > 0 && scaleIndex < SCALES.length) {
    const chunk = remaining % 1000;
    if (chunk > 0) {
      const words = convertBelowThousand(chunk);
      const scale = SCALES[scaleIndex];
      chunks.unshift(scale ? `${words} ${scale}` : words);
    }
    remaining = Math.floor(remaining / 1000);
    scaleIndex += 1;
  }

  const wholeWords = chunks.length > 0 ? chunks.join(' ') : 'Zero';
  const prefix = isNegative ? 'Minus ' : '';

  if (whole > 0 && decimalPart > 0) {
    const rupeeUnit = whole === 1 ? 'Rupee' : 'Rupees';
    return `${prefix}${wholeWords} ${rupeeUnit} and ${convertBelowThousand(decimalPart)} Paisa Only.`;
  }

  if (whole === 0 && decimalPart > 0) {
    return `${prefix}${convertBelowThousand(decimalPart)} Paisa Only.`;
  }

  const rupeeUnit = whole === 1 ? 'Rupee' : 'Rupees';
  return `${prefix}${wholeWords} ${rupeeUnit} Only.`;
}
