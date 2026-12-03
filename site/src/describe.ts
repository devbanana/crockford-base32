import { Explanation } from './explain';

export type ExplainedSymbol = Explanation['symbols'][number];
export type DataSymbol = Extract<ExplainedSymbol, { kind: 'data' }>;
export type BitPart = DataSymbol['parts'][number];
export type ExplainedByte = Explanation['bytes'][number];

// Characters that would be invisible or confusing if shown as themselves.
const CHARACTER_NAMES: Record<string, string> = {
  ' ': 'space',
  '\n': 'line break',
  '\r': 'carriage return',
  '\t': 'tab',
  [String.fromCharCode(0xa0)]: 'no-break space',
  [String.fromCharCode(0xfeff)]: 'byte order mark',
};

export function hexOf(value: number): string {
  return `0x${value.toString(16).toUpperCase().padStart(2, '0')}`;
}

function characterName(text: string): string {
  return CHARACTER_NAMES[text] ?? text;
}

/** The character a byte belongs to, for the label over the byte. */
export function byteCaption(byte: ExplainedByte): string | null {
  if (byte.char === null) return null;
  const name = characterName(byte.char.text);
  return byte.char.count === 1
    ? name
    : `${name} ${byte.char.index + 1}/${byte.char.count}`;
}

function byteReference(bytes: ExplainedByte[], index: number): string {
  const byte = bytes[index];
  let character = '';
  if (byte.char !== null) {
    const name = characterName(byte.char.text);
    character =
      byte.char.count === 1
        ? `, ${name}`
        : `, part ${byte.char.index + 1} of ${byte.char.count} of ${name}`;
  }
  return `byte ${index + 1} (${hexOf(byte.value)}${character})`;
}

/** Names a run of bits by where it sits: "the last 3 bits", "bits 4 to 8". */
function run(start: number, length: number, total: number): string {
  if (length === total) return `all ${total} bits`;
  if (start === 0) {
    return length === 1 ? 'the first bit' : `the first ${length} bits`;
  }
  if (start + length === total) {
    return length === 1 ? 'the last bit' : `the last ${length} bits`;
  }
  return length === 1
    ? `bit ${start + 1}`
    : `bits ${start + 1} to ${start + length}`;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function asTyped(symbol: ExplainedSymbol): string {
  return symbol.typed === symbol.symbol
    ? symbol.typed
    : `${symbol.typed}, read as ${symbol.symbol}`;
}

function describeEncodedData(symbol: DataSymbol, bytes: ExplainedByte[]) {
  const sources = symbol.parts.map((part, i) => {
    const count = part.bits.length;
    if (part.kind === 'padding') {
      const zeros = count === 1 ? '1 zero bit' : `${count} zero bits`;
      return `${zeros} of padding at the ${i === 0 ? 'front' : 'end'}`;
    }
    return `${part.bits}, ${run(part.start, count, 8)} of ${byteReference(
      bytes,
      part.index,
    )}`;
  });
  const total =
    symbol.parts.length === 1
      ? `Those bits are the number ${symbol.value}`
      : `Together they make ${symbol.bits}, the number ${symbol.value}`;
  return [
    `It takes ${sources.join(', and ')}.`,
    `${total}.`,
    `The alphabet writes ${symbol.value} as ${symbol.symbol}.`,
  ];
}

function describeDecodedData(symbol: DataSymbol, bytes: ExplainedByte[]) {
  const sentences = [
    `The alphabet gives it the value ${symbol.value}, which is ${symbol.bits} in bits.`,
  ];
  let offset = 0;
  for (const part of symbol.parts) {
    const count = part.bits.length;
    const one = count === 1;
    const which = `${capitalize(run(offset, count, 5))}, ${part.bits},`;
    sentences.push(
      part.kind === 'padding'
        ? `${which} ${one ? 'is' : 'are'} padding and ${
            one ? 'is' : 'are'
          } dropped.`
        : `${which} ${one ? 'becomes' : 'become'} ${run(
            part.start,
            count,
            8,
          )} of ${byteReference(bytes, part.index)}.`,
    );
    offset += count;
  }
  return sentences;
}

function describeCheck(
  symbol: Extract<ExplainedSymbol, { kind: 'check' }>,
  byteCount: number,
  mode: 'encode' | 'decode',
): string[] {
  const one = byteCount === 1;
  const sentences =
    mode === 'encode'
      ? [
          `Read ${
            one ? 'the byte' : `all ${byteCount} bytes`
          } as one number and divide it by 37.`,
          `The remainder is ${symbol.value}, and the check alphabet writes ${symbol.value} as ${symbol.symbol}.`,
        ]
      : [
          `Its value is ${symbol.value}.`,
          `${
            one ? 'The decoded byte' : `The ${byteCount} decoded bytes`
          }, read as one number and divided by 37, ${
            one ? 'leaves' : 'leave'
          } the remainder ${symbol.value}, so the check passes.`,
        ];
  if (symbol.value >= 32) {
    sentences.push('Remainders 32 to 36 use the extra symbols * ~ $ = U.');
  }
  return sentences;
}

/** One paragraph saying everything the diagram for this symbol shows. */
export function describeSymbol(
  explanation: Explanation,
  index: number,
  mode: 'encode' | 'decode',
): string {
  const symbol = explanation.symbols[index];
  const place = `Symbol ${index + 1} of ${explanation.symbols.length}`;
  if (symbol.kind === 'check') {
    return [
      `${place} is the check symbol, ${asTyped(symbol)}.`,
      ...describeCheck(symbol, explanation.bytes.length, mode),
    ].join(' ');
  }
  return [
    `${place} is ${asTyped(symbol)}.`,
    ...(mode === 'encode'
      ? describeEncodedData(symbol, explanation.bytes)
      : describeDecodedData(symbol, explanation.bytes)),
  ].join(' ');
}
