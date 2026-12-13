import { Buffer } from 'buffer';
import { CrockfordBase32 } from '../../src/index';
import { decodeInput, PlaygroundState, run } from './playground';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CHECK_ALPHABET = `${ALPHABET}*~$=U`;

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

type ByteChar = { text: string; index: number; count: number };
type LabelledByte = { value: number; char: ByteChar | null };

/** Each byte, with the character of the text it belongs to, if any. */
function labelBytes(bytes: Buffer, text: string | null): LabelledByte[] {
  const labels: LabelledByte[] = Array.from(bytes, value => ({
    value,
    char: null,
  }));
  if (text === null) return labels;
  let offset = 0;
  for (const character of text) {
    const count = Buffer.byteLength(character);
    for (let index = 0; index < count; index++) {
      labels[offset + index].char = { text: character, index, count };
    }
    offset += count;
  }
  return labels;
}

export type Row = 'symbols' | 'bits' | 'bytes';
export type Cursor = { row: Row; bit: number };
export type Key =
  | 'ArrowLeft'
  | 'ArrowRight'
  | 'ArrowUp'
  | 'ArrowDown'
  | 'Home'
  | 'End';
export type MoveResult =
  | { cursor: Cursor; label: string }
  | { cursor: Cursor; edge: string };

export type SymbolItem =
  | {
      kind: 'symbol';
      start: number;
      length: number;
      typed: string;
      value: number;
      hyphenBefore: boolean;
    }
  | { kind: 'fill'; start: number; length: number }
  | { kind: 'check'; start: number; length: 0; typed: string; value: number };

export type ByteItem =
  | {
      kind: 'byte';
      start: number;
      length: number;
      value: number;
      char: ByteChar | null;
    }
  | { kind: 'padding'; start: number; length: number };

type Item = SymbolItem | ByteItem;

export type BitTable = {
  mode: 'encode' | 'decode';
  /** data: in a symbol and a byte; padding: symbol only; fill: byte only. */
  bits: { value: 0 | 1; kind: 'data' | 'padding' | 'fill' }[];
  symbols: SymbolItem[];
  bytes: ByteItem[];
};

type TypedSymbol = { typed: string; hyphenBefore: boolean };

function normalize(typed: string): string {
  return typed.toUpperCase().replace(/[IL]/, '1').replace('O', '0');
}

/** Everything the playground shows, as one line of bits seen three ways. */
export function bitTable(state: PlaygroundState): BitTable | null {
  const result = run(state);
  if (result === null || !result.ok) return null;

  const ulid = state.variant === 'ulid';
  const checksum = state.checksum && !ulid;

  let typedSymbols: TypedSymbol[];
  let bytes: LabelledByte[];
  if (result.mode === 'encode') {
    typedSymbols = Array.from(result.output, typed => ({
      typed,
      hyphenBefore: false,
    }));
    const data = checksum ? result.output.slice(0, -1) : result.output;
    bytes = labelBytes(
      ulid
        ? CrockfordBase32.decode(data, { variant: 'ulid' })
        : CrockfordBase32.decode(data),
      state.format === 'text' ? state.input : null,
    );
  } else {
    typedSymbols = [];
    let hyphenBefore = false;
    for (const typed of decodeInput(state) as string) {
      if (typed === '-') {
        hyphenBefore = true;
      } else {
        typedSymbols.push({ typed, hyphenBefore });
        hyphenBefore = false;
      }
    }
    bytes = labelBytes(Buffer.from(result.hex, 'hex'), result.text);
  }

  const checkSymbol = checksum ? typedSymbols.pop() : undefined;
  const symbolBits = 5 * typedSymbols.length;
  const byteBits = 8 * bytes.length;
  const total = Math.max(symbolBits, byteBits);
  if (total === 0) return null;
  // ULID lines both up with the right edge, Crockford with the left.
  const symbolStart = ulid ? total - symbolBits : 0;
  const byteStart = ulid ? total - byteBits : 0;

  const symbols: SymbolItem[] = [];
  if (symbolStart > 0) {
    symbols.push({ kind: 'fill', start: 0, length: symbolStart });
  }
  const values = typedSymbols.map(({ typed }) =>
    ALPHABET.indexOf(normalize(typed)),
  );
  typedSymbols.forEach(({ typed, hyphenBefore }, i) => {
    symbols.push({
      kind: 'symbol',
      start: symbolStart + 5 * i,
      length: 5,
      typed,
      value: values[i],
      hyphenBefore,
    });
  });
  if (symbolStart + symbolBits < total) {
    symbols.push({
      kind: 'fill',
      start: symbolStart + symbolBits,
      length: total - symbolStart - symbolBits,
    });
  }
  if (checkSymbol !== undefined) {
    symbols.push({
      kind: 'check',
      start: total,
      length: 0,
      typed: checkSymbol.typed,
      value: CHECK_ALPHABET.indexOf(normalize(checkSymbol.typed)),
    });
  }

  const byteItems: ByteItem[] = [];
  if (byteStart > 0) {
    byteItems.push({ kind: 'padding', start: 0, length: byteStart });
  }
  bytes.forEach(({ value, char }, i) => {
    byteItems.push({
      kind: 'byte',
      start: byteStart + 8 * i,
      length: 8,
      value,
      char,
    });
  });
  if (byteStart + byteBits < total) {
    byteItems.push({
      kind: 'padding',
      start: byteStart + byteBits,
      length: total - byteStart - byteBits,
    });
  }

  const bits: BitTable['bits'] = [];
  for (let i = 0; i < total; i++) {
    const inSymbol = i >= symbolStart && i < symbolStart + symbolBits;
    const inByte = i >= byteStart && i < byteStart + byteBits;
    let value: number;
    if (inByte) {
      value =
        (bytes[(i - byteStart) >> 3].value >> (7 - ((i - byteStart) % 8))) & 1;
    } else {
      value =
        (values[((i - symbolStart) / 5) | 0] >> (4 - ((i - symbolStart) % 5))) &
        1;
    }
    bits.push({
      value: value as 0 | 1,
      kind: inSymbol && inByte ? 'data' : inSymbol ? 'padding' : 'fill',
    });
  }

  return { mode: result.mode, bits, symbols, bytes: byteItems };
}

function itemsOf(table: BitTable, row: Row): Item[] {
  if (row === 'symbols') return table.symbols;
  if (row === 'bytes') return table.bytes;
  return table.bits.map((_, start) => ({
    kind: 'padding' as const,
    start,
    length: 1,
  }));
}

/**
 * The item over a bit. Every bit has one in every row; the check symbol has
 * no bits and sits one past the last.
 */
function itemAt<T extends Item>(items: T[], bit: number): T {
  return items.find(
    item =>
      (bit >= item.start && bit < item.start + item.length) ||
      (item.length === 0 && item.start === bit),
  ) as T;
}

function overlapping<T extends Item>(items: T[], item: Item): T[] {
  return items.filter(
    other =>
      other.start < item.start + item.length &&
      other.start + other.length > item.start,
  );
}

function spaced(table: BitTable, item: Item): string {
  return table.bits
    .slice(item.start, item.start + item.length)
    .map(bit => bit.value)
    .join(' ');
}

function join(phrases: string[]): string {
  return phrases.length < 2
    ? phrases.join('')
    : `${phrases.slice(0, -1).join(', ')} and ${phrases[phrases.length - 1]}`;
}

function byteName(item: ByteItem & { kind: 'byte' }): string {
  if (item.char === null) return hexOf(item.value);
  const name = characterName(item.char.text);
  return item.char.count === 1
    ? name
    : `${name} part ${item.char.index + 1} of ${item.char.count}`;
}

/** "symbol 1" or "byte H": named by content, never position. Null for fill and padding. */
function reference(item: Extract<Item, { kind: 'symbol' | 'byte' }>): string;
function reference(item: Item): string | null;
function reference(item: Item): string | null {
  if (item.kind === 'symbol') return `symbol ${item.typed}`;
  if (item.kind === 'byte') return `byte ${byteName(item)}`;
  return null;
}

/**
 * "symbols 9 and 1", "byte i and padding", "fill and symbol Z". Without nouns,
 * just "H and i".
 */
function summarize(items: Item[], nouns = true): string {
  const segments: string[] = [];
  let group: string[] = [];
  let noun = '';
  const flush = () => {
    if (group.length > 0) {
      const names = join(group);
      segments.push(
        nouns ? `${noun}${group.length > 1 ? 's' : ''} ${names}` : names,
      );
      group = [];
    }
  };
  for (const item of items) {
    const ref = reference(item);
    if (ref === null) {
      flush();
      segments.push(item.kind);
    } else {
      const [word, ...rest] = ref.split(' ');
      noun = word;
      group.push(rest.join(' '));
    }
  }
  flush();
  return join(segments);
}

function describeSymbol(table: BitTable, item: SymbolItem): string {
  if (item.kind === 'fill') {
    return `fill, ${spaced(table, item)}, added to complete ${summarize(
      overlapping(table.bytes, item),
    )}`;
  }
  const reads =
    item.typed.toUpperCase() === normalize(item.typed)
      ? ''
      : `, reads as ${normalize(item.typed)}`;
  const heading = `${item.typed}${reads}, value ${item.value}`;
  if (item.kind === 'check') {
    const count = table.bytes.filter(b => b.kind === 'byte').length;
    const what = count === 1 ? 'the byte' : `the ${count} bytes as one number`;
    return `check symbol ${heading}, ${what} mod 37`;
  }
  const direction = table.mode === 'encode' ? 'from' : 'into';
  return `${item.typed}${reads}, ${spaced(table, item)}, value ${
    item.value
  }, ${direction} ${summarize(overlapping(table.bytes, item), false)}`;
}

function describeByte(table: BitTable, item: ByteItem): string {
  const symbols = summarize(overlapping(table.symbols, item));
  if (item.kind === 'padding') {
    const action =
      table.mode === 'encode' ? 'added to complete' : 'dropped from';
    return `padding, ${spaced(table, item)}, ${action} ${symbols}`;
  }
  const direction = table.mode === 'encode' ? 'into' : 'from';
  const heading =
    item.char === null
      ? hexOf(item.value)
      : `${byteName(item)}, ${hexOf(item.value)}`;
  return `${heading}, ${spaced(table, item)}, ${direction} ${symbols}`;
}

function describeBit(table: BitTable, bit: number): string {
  const symbol = itemAt(table.symbols, bit);
  const byte = itemAt(table.bytes, bit);
  const inSymbol =
    symbol.kind === 'symbol'
      ? `bit ${bit - symbol.start + 1} of 5 in ${reference(symbol)}`
      : 'fill';
  const inByte =
    byte.kind === 'byte'
      ? `bit ${bit - byte.start + 1} of 8 in ${reference(byte)}`
      : 'padding';
  return `${table.bits[bit].value}, ${inSymbol}, ${inByte}`;
}

/** What a screen reader says for the item over the cursor. */
export function label(table: BitTable, cursor: Cursor): string {
  if (cursor.row === 'bits') return describeBit(table, cursor.bit);
  if (cursor.row === 'symbols') {
    return describeSymbol(table, itemAt(table.symbols, cursor.bit));
  }
  return describeByte(table, itemAt(table.bytes, cursor.bit));
}

export function rowOrder(mode: 'encode' | 'decode'): Row[] {
  return mode === 'encode'
    ? ['bytes', 'bits', 'symbols']
    : ['symbols', 'bits', 'bytes'];
}

export function startCursor(table: BitTable): Cursor {
  return { row: rowOrder(table.mode)[0], bit: 0 };
}

/** Names the symbol and byte a bit step enters, then the bit itself. */
function entering(table: BitTable, from: number, to: number): string {
  const parts: string[] = [];
  const symbol = itemAt(table.symbols, to);
  if (symbol !== itemAt(table.symbols, from)) {
    parts.push(reference(symbol) ?? symbol.kind);
  }
  const byte = itemAt(table.bytes, to);
  if (byte !== itemAt(table.bytes, from)) {
    parts.push(reference(byte) ?? byte.kind);
  }
  parts.push(String(table.bits[to].value));
  return parts.join(', ');
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function move(
  table: BitTable,
  cursor: Cursor,
  key: Key,
  modifiers: { meta?: boolean } = {},
): MoveResult {
  const { row, bit } = cursor;
  if (modifiers.meta) {
    if (key === 'ArrowLeft') key = 'Home';
    else if (key === 'ArrowRight') key = 'End';
  }
  const stay = (edge: string): MoveResult => ({ cursor, edge });

  if (key === 'ArrowUp' || key === 'ArrowDown') {
    if (row === 'symbols' && itemAt(table.symbols, bit).kind === 'check') {
      return stay('The check symbol has no bits.');
    }
    const order = rowOrder(table.mode);
    const up = key === 'ArrowUp';
    const target = modifiers.meta
      ? order[up ? 0 : order.length - 1]
      : order[order.indexOf(row) + (up ? -1 : 1)];
    if (target === row) {
      return stay(`${capitalize(row)} is the ${up ? 'top' : 'bottom'} row.`);
    }
    if (target === undefined) {
      return stay(`${capitalize(row)} is the ${up ? 'top' : 'bottom'} row.`);
    }
    const next = { row: target, bit };
    let text = label(table, next);
    if (target !== 'bits') {
      const item = itemAt(itemsOf(table, target), bit);
      text += `. At its bit ${bit - item.start + 1} of ${item.length}.`;
    }
    return { cursor: next, label: text };
  }

  const items = itemsOf(table, row);
  const index = items.indexOf(itemAt(items, bit));
  let target: number;
  if (key === 'ArrowLeft') {
    if (index === 0) return stay(`Start of the ${row} row.`);
    target = index - 1;
  } else if (key === 'ArrowRight') {
    if (index === items.length - 1) return stay(`End of the ${row} row.`);
    target = index + 1;
  } else if (key === 'Home') {
    if (bit === items[0].start) return stay(`Start of the ${row} row.`);
    target = 0;
  } else {
    if (bit === items[items.length - 1].start) {
      return stay(`End of the ${row} row.`);
    }
    target = items.length - 1;
  }
  const next = { row, bit: items[target].start };
  const stepped = key === 'ArrowLeft' || key === 'ArrowRight';
  return {
    cursor: next,
    label:
      row === 'bits' && stepped
        ? entering(table, bit, next.bit)
        : label(table, next),
  };
}
