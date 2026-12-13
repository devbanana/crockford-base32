import { Buffer } from 'buffer';
import { CrockfordBase32 } from '../../src/index';
import { PlaygroundState, run } from './playground';

export const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const CHECK_ALPHABET = `${ALPHABET}*~$=U`;

export type ExplainedPart =
  | { kind: 'byte'; index: number; start: number; bits: string }
  | { kind: 'padding'; bits: string };

export type Explanation = {
  bytes: {
    value: number;
    /** The character a byte of text belongs to, and which of its bytes it is. */
    char: { text: string; index: number; count: number } | null;
  }[];
  symbols: (
    | {
        kind: 'data';
        typed: string;
        symbol: string;
        position: number;
        value: number;
        bits: string;
        parts: ExplainedPart[];
      }
    | {
        kind: 'check';
        typed: string;
        symbol: string;
        position: number;
        value: number;
      }
  )[];
};

type Bytes = Explanation['bytes'];

export function labelBytes(bytes: Buffer, text: string | null): Bytes {
  const labels: Bytes = Array.from(bytes, value => ({ value, char: null }));
  if (text === null) return labels;
  let offset = 0;
  for (const text_ of text) {
    const count = Buffer.byteLength(text_);
    for (let index = 0; index < count; index++) {
      labels[offset + index].char = { text: text_, index, count };
    }
    offset += count;
  }
  return labels;
}

/**
 * Splits the bits of the data symbols into runs that sit together in one byte
 * (or in padding). Crockford fills symbols from the left and pads the end;
 * ULID lines the bytes up with the right edge and pads the front.
 */
function partsOf(
  symbolIndex: number,
  byteCount: number,
  symbolCount: number,
  ulid: boolean,
): ExplainedPart[] {
  const shift = ulid ? 8 * byteCount - 5 * symbolCount : 0;
  const parts: ExplainedPart[] = [];
  for (let bit = symbolIndex * 5; bit < symbolIndex * 5 + 5; bit++) {
    const position = bit + shift;
    const index = Math.floor(position / 8);
    const last = parts[parts.length - 1];
    if (position < 0 || index >= byteCount) {
      if (last?.kind === 'padding') {
        last.bits += '0';
      } else {
        parts.push({ kind: 'padding', bits: '0' });
      }
    } else if (last?.kind === 'byte' && last.index === index) {
      last.bits += '?';
    } else {
      parts.push({ kind: 'byte', index, start: position % 8, bits: '?' });
    }
  }
  return parts;
}

function build(
  bytes: Bytes,
  typedSymbols: { typed: string; position: number }[],
  ulid: boolean,
  checksum: boolean,
): Explanation {
  const dataCount = typedSymbols.length - (checksum ? 1 : 0);
  const symbols = typedSymbols.map(({ typed, position }, i) => {
    const symbol = typed.toUpperCase().replace(/[IL]/, '1').replace('O', '0');
    if (i >= dataCount) {
      return {
        kind: 'check' as const,
        typed,
        symbol,
        position,
        value: CHECK_ALPHABET.indexOf(symbol),
      };
    }
    const value = ALPHABET.indexOf(symbol);
    const parts = partsOf(i, bytes.length, dataCount, ulid).map(part => {
      if (part.kind === 'padding') return part;
      const byteBits = bytes[part.index].value.toString(2).padStart(8, '0');
      return {
        ...part,
        bits: byteBits.slice(part.start, part.start + part.bits.length),
      };
    });
    return {
      kind: 'data' as const,
      typed,
      symbol,
      position,
      value,
      bits: value.toString(2).padStart(5, '0'),
      parts,
    };
  });
  return { bytes, symbols };
}

/**
 * Shows how each symbol relates to the bits of the bytes, or returns null
 * while there is nothing to explain.
 */
export function explain(state: PlaygroundState): Explanation | null {
  const result = run(state);
  if (result === null || !result.ok) return null;

  const ulid = state.variant === 'ulid';
  const checksum = state.checksum && !ulid;

  if (result.mode === 'encode') {
    const data = checksum ? result.output.slice(0, -1) : result.output;
    const bytes = ulid
      ? CrockfordBase32.decode(data, { variant: 'ulid' })
      : CrockfordBase32.decode(data);
    const labelled = labelBytes(
      bytes,
      state.format === 'text' ? state.input : null,
    );
    const typedSymbols = Array.from(result.output, (typed, position) => ({
      typed,
      position,
    }));
    return build(labelled, typedSymbols, ulid, checksum);
  }

  const typedSymbols: { typed: string; position: number }[] = [];
  for (let position = 0; position < state.input.length; position++) {
    const typed = state.input.charAt(position);
    if (typed !== '-') typedSymbols.push({ typed, position });
  }
  return build(
    labelBytes(Buffer.from(result.hex, 'hex'), result.text),
    typedSymbols,
    ulid,
    checksum,
  );
}
