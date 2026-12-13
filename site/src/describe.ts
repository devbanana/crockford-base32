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

export function characterName(text: string): string {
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
  let label = hexOf(byte.value);
  if (byte.char !== null) {
    const name = characterName(byte.char.text);
    label =
      byte.char.count === 1
        ? name
        : `${name}, part ${byte.char.index + 1} of ${byte.char.count}`;
  }
  return `byte ${index + 1} (${label})`;
}

/** Names a run of bits by where it sits: "last 3 bits", "bits 4 to 8". */
function run(start: number, length: number, total: number): string {
  if (length === total) return `all ${total} bits`;
  if (start === 0) {
    return length === 1 ? 'first bit' : `first ${length} bits`;
  }
  if (start + length === total) {
    return length === 1 ? 'last bit' : `last ${length} bits`;
  }
  return length === 1
    ? `bit ${start + 1}`
    : `bits ${start + 1} to ${start + length}`;
}

/** "first 2 bits" reads as "the first 2 bits" after "to"; "bits 3 to 7" does not. */
function withArticle(phrase: string): string {
  return /^(first|last) /.test(phrase) ? `the ${phrase}` : phrase;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Bits are spaced so a screen reader speaks them digit by digit. */
function spaced(bits: string): string {
  return bits.split('').join(' ');
}

function bitCount(count: number, noun: string): string {
  return `${count} ${noun} bit${count === 1 ? '' : 's'}`;
}

/** "o reads as 0." for the characters that are read as another symbol. */
function readAs(symbol: ExplainedSymbol): string[] {
  return symbol.typed.toUpperCase() === symbol.symbol
    ? []
    : [`${symbol.typed} reads as ${symbol.symbol}.`];
}

function describeEncodedData(symbol: DataSymbol, bytes: ExplainedByte[]) {
  const sources = symbol.parts.map(part =>
    part.kind === 'padding'
      ? `${bitCount(part.bits.length, 'padding')}: ${spaced(part.bits)}`
      : `${run(part.start, part.bits.length, 8)} of ${byteReference(
          bytes,
          part.index,
        )}: ${spaced(part.bits)}`,
  );
  const sentences = [`${capitalize(sources.join(', then '))}.`];
  if (symbol.parts.length > 1) {
    sentences.push(`Together ${spaced(symbol.bits)}.`);
  }
  sentences.push(`Value ${symbol.value}.`);
  return sentences;
}

function describeDecodedData(symbol: DataSymbol, bytes: ExplainedByte[]) {
  const destinations = symbol.parts.map(part => {
    const where =
      part.kind === 'padding'
        ? 'dropped as padding'
        : `to ${withArticle(
            run(part.start, part.bits.length, 8),
          )} of ${byteReference(bytes, part.index)}`;
    return symbol.parts.length === 1
      ? `All ${where}`
      : `${spaced(part.bits)} ${where}`;
  });
  return [
    `Value ${symbol.value}, bits ${spaced(symbol.bits)}.`,
    `${destinations.join(', then ')}.`,
  ];
}

function describeCheck(
  symbol: Extract<ExplainedSymbol, { kind: 'check' }>,
  byteCount: number,
  mode: 'encode' | 'decode',
): string[] {
  const one = byteCount === 1;
  const subject = one ? 'The byte' : `The ${byteCount} bytes as one number`;
  return mode === 'encode'
    ? [`${subject}, mod 37, ${one ? 'gives' : 'give'} ${symbol.value}.`]
    : [
        `Value ${symbol.value}.`,
        `${subject}, mod 37, ${one ? 'matches' : 'match'} it.`,
      ];
}

/** What the diagram for this symbol shows, in a form to be read aloud. */
export function describeSymbol(
  explanation: Explanation,
  index: number,
  mode: 'encode' | 'decode',
): string {
  const symbol = explanation.symbols[index];
  const sentences =
    symbol.kind === 'check'
      ? describeCheck(symbol, explanation.bytes.length, mode)
      : mode === 'encode'
      ? describeEncodedData(symbol, explanation.bytes)
      : describeDecodedData(symbol, explanation.bytes);
  return [...(mode === 'decode' ? readAs(symbol) : []), ...sentences].join(' ');
}
