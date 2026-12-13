import {
  bitTable,
  BitTable,
  Cursor,
  label,
  move,
  rowOrder,
  startCursor,
} from './explorer';
import { defaultState, PlaygroundState } from './playground';

// The explorer lines up three rows over one shared line of bits:
// - symbols: one item per Base32 symbol, plus "fill" items over bits that
//   belong to a byte but came from no symbol, plus a check symbol (no bits).
// - bits: one item per bit.
// - bytes: one item per byte, plus "padding" items over bits that belong to a
//   symbol but to no byte.
// A cursor is a row and a bit position, so Up and Down stay on the same bit.
//
// Labels name other items by content ("into symbols 1, M and G", "from H and
// i"), never by position: heard aloud, positions mix with symbol values.

function table(overrides: Partial<PlaygroundState>): BitTable {
  const result = bitTable({ ...defaultState, ...overrides });
  if (result === null) throw new Error('Expected a table');
  return result;
}

/** Each bit as d (data: in a symbol and a byte), p (padding), or f (fill). */
function kinds(t: BitTable): string {
  return t.bits.map(bit => bit.kind.charAt(0)).join('');
}

function bitValues(t: BitTable): string {
  return t.bits.map(bit => String(bit.value)).join('');
}

function spans(items: { kind: string; start: number; length: number }[]) {
  return items.map(item => [item.kind, item.start, item.length]);
}

const encodeHi = { input: 'Hi' };
const decodeHi = { mode: 'decode' as const, input: '91MG' };

describe('bitTable', () => {
  it('returns null when there is nothing to show', () => {
    const empty = { ...defaultState, input: '' };
    expect(bitTable(empty)).toBeNull();
    expect(bitTable({ ...empty, mode: 'decode' })).toBeNull();
    expect(bitTable({ ...defaultState, format: 'hex', input: 'xyz' })).toBe(
      null,
    );
    expect(bitTable({ ...defaultState, mode: 'decode', input: '9U' })).toBe(
      null,
    );
    // Hyphens alone decode, but to nothing.
    expect(bitTable({ ...defaultState, mode: 'decode', input: '--' })).toBe(
      null,
    );
  });

  it('lays out a Crockford encoding with padding at the end', () => {
    // H = 01001000, i = 01101001, then 4 bits of padding
    const t = table(encodeHi);
    expect(t.mode).toBe('encode');
    expect(bitValues(t)).toBe('01001000011010010000');
    expect(kinds(t)).toBe('ddddddddddddddddpppp');
    expect(spans(t.symbols)).toEqual([
      ['symbol', 0, 5],
      ['symbol', 5, 5],
      ['symbol', 10, 5],
      ['symbol', 15, 5],
    ]);
    expect(spans(t.bytes)).toEqual([
      ['byte', 0, 8],
      ['byte', 8, 8],
      ['padding', 16, 4],
    ]);
  });

  it('puts the check symbol last, after all the bits', () => {
    const t = table({ ...encodeHi, checksum: true });
    expect(spans(t.symbols).slice(-1)).toEqual([['check', 20, 0]]);
    expect(t.bits).toHaveLength(20);
  });

  it('puts ULID padding at the front', () => {
    const t = table({ format: 'hex', input: '48', variant: 'ulid' });
    expect(bitValues(t)).toBe('0001001000');
    expect(kinds(t)).toBe('ppdddddddd');
    expect(spans(t.bytes)).toEqual([
      ['padding', 0, 2],
      ['byte', 2, 8],
    ]);
  });

  it('drops leftover zero bits as padding when decoding', () => {
    const t = table(decodeHi);
    expect(t.mode).toBe('decode');
    expect(kinds(t)).toBe('ddddddddddddddddpppp');
    expect(spans(t.bytes).slice(-1)).toEqual([['padding', 16, 4]]);
  });

  describe('fill: bits a byte has but no symbol gave it', () => {
    it('fills the last byte at the end for Crockford', () => {
      // Z = 11111, kept as a whole byte 0xF8
      const t = table({ mode: 'decode', input: 'Z' });
      expect(bitValues(t)).toBe('11111000');
      expect(kinds(t)).toBe('dddddfff');
      expect(spans(t.symbols)).toEqual([
        ['symbol', 0, 5],
        ['fill', 5, 3],
      ]);
      expect(spans(t.bytes)).toEqual([['byte', 0, 8]]);
    });

    it('keeps a leftover bit that is not zero, and fills its byte', () => {
      // 25 bits: three whole bytes, then a 1 that becomes 0x80
      const t = table({ mode: 'decode', input: '91MGZ' });
      expect(kinds(t)).toBe(`${'d'.repeat(25)}fffffff`);
      expect(spans(t.symbols).slice(-2)).toEqual([
        ['symbol', 20, 5],
        ['fill', 25, 7],
      ]);
      expect(spans(t.bytes).slice(-1)).toEqual([['byte', 24, 8]]);
    });

    it('fills the first byte at the front for ULID', () => {
      const t = table({ mode: 'decode', input: 'Z', variant: 'ulid' });
      expect(bitValues(t)).toBe('00011111');
      expect(kinds(t)).toBe('fffddddd');
      expect(spans(t.symbols)).toEqual([
        ['fill', 0, 3],
        ['symbol', 3, 5],
      ]);
    });

    it('can fill several bits at the front for ULID', () => {
      // 91MG as ULID is 0x048690: 4 bits of fill, then the 20 symbol bits
      const t = table({ ...decodeHi, variant: 'ulid' });
      expect(kinds(t)).toBe(`ffff${'d'.repeat(20)}`);
      expect(spans(t.symbols)[0]).toEqual(['fill', 0, 4]);
      expect(spans(t.bytes)).toEqual([
        ['byte', 0, 8],
        ['byte', 8, 8],
        ['byte', 16, 8],
      ]);
    });

    it('drops a leading zero bit as padding for ULID', () => {
      // 91MGZ as ULID is 25 bits whose first is 0, so 3 bytes
      const t = table({ mode: 'decode', input: '91MGZ', variant: 'ulid' });
      expect(kinds(t)).toBe(`p${'d'.repeat(24)}`);
      expect(spans(t.bytes)[0]).toEqual(['padding', 0, 1]);
    });
  });

  it('marks symbols typed after a hyphen', () => {
    const t = table({ mode: 'decode', input: '-91-MG' });
    expect(
      t.symbols.map(s => (s.kind === 'symbol' ? s.hyphenBefore : null)),
    ).toEqual([true, false, true, false]);
  });
});

describe('label', () => {
  const at = (row: Cursor['row'], bit: number): Cursor => ({ row, bit });

  describe('encoding', () => {
    const t = table(encodeHi);

    it('describes symbols by their bits and the bytes they come from, named by content', () => {
      expect(label(t, at('symbols', 0))).toBe('9, 0 1 0 0 1, value 9, from H');
      expect(label(t, at('symbols', 7))).toBe(
        '1, 0 0 0 0 1, value 1, from H and i',
      );
      expect(label(t, at('symbols', 15))).toBe(
        'G, 1 0 0 0 0, value 16, from i and padding',
      );
    });

    it('describes bytes by their bits and the symbols they go into', () => {
      expect(label(t, at('bytes', 3))).toBe(
        'H, 0x48, 0 1 0 0 1 0 0 0, into symbols 9 and 1',
      );
      expect(label(t, at('bytes', 8))).toBe(
        'i, 0x69, 0 1 1 0 1 0 0 1, into symbols 1, M and G',
      );
      expect(label(t, at('bytes', 18))).toBe(
        'padding, 0 0 0 0, added to complete symbol G',
      );
    });

    it('places each bit in its symbol and byte', () => {
      expect(label(t, at('bits', 5))).toBe(
        '0, bit 1 of 5 in symbol 1, bit 6 of 8 in byte H',
      );
      expect(label(t, at('bits', 17))).toBe(
        '0, bit 3 of 5 in symbol G, padding',
      );
    });

    it('names file bytes by hex, as for hex input', () => {
      const fromFile = table({
        format: 'file',
        file: { name: 'a.txt', bytes: Uint8Array.from([0x48]) },
        variant: 'ulid',
      });
      const fromHex = table({ format: 'hex', input: '48', variant: 'ulid' });
      expect(label(fromFile, at('bytes', 2))).toBe(
        label(fromHex, at('bytes', 2)),
      );
      expect(label(fromFile, at('symbols', 0))).toBe(
        label(fromHex, at('symbols', 0)),
      );
    });

    it('shows a decoded file as its symbols, trimmed', () => {
      const fromFile = table({
        mode: 'decode',
        source: 'file',
        input: 'ZZ',
        file: {
          name: 'a.b32.txt',
          bytes: Uint8Array.from(Buffer.from('﻿91JP-RV3F\r\n')),
        },
      });
      expect(fromFile).toEqual(table({ mode: 'decode', input: '91JP-RV3F' }));
    });

    it('names bytes by hex when there is no text', () => {
      const ulid = table({ format: 'hex', input: '48', variant: 'ulid' });
      expect(label(ulid, at('symbols', 0))).toBe(
        '2, 0 0 0 1 0, value 2, from padding and 0x48',
      );
      expect(label(ulid, at('bytes', 2))).toBe(
        '0x48, 0 1 0 0 1 0 0 0, into symbols 2 and 8',
      );
      expect(label(ulid, at('bytes', 0))).toBe(
        'padding, 0 0, added to complete symbol 2',
      );
    });

    it('names multi-byte and invisible characters', () => {
      expect(label(table({ input: 'é' }), at('bytes', 0))).toBe(
        'é part 1 of 2, 0xC3, 1 1 0 0 0 0 1 1, into symbols R and E',
      );
      expect(label(table({ input: 'é' }), at('symbols', 0))).toBe(
        'R, 1 1 0 0 0, value 24, from é part 1 of 2',
      );
      expect(label(table({ input: ' ' }), at('bytes', 0))).toBe(
        'space, 0x20, 0 0 1 0 0 0 0 0, into symbols 4 and 0',
      );
    });

    it('describes the check symbol', () => {
      const checked = table({ ...encodeHi, checksum: true });
      expect(label(checked, at('symbols', 20))).toBe(
        'check symbol 0, value 0, the 2 bytes as one number mod 37',
      );
      const oneByte = table({ format: 'hex', input: '05', checksum: true });
      expect(label(oneByte, at('symbols', 10))).toBe(
        'check symbol 5, value 5, the byte mod 37',
      );
    });
  });

  describe('decoding', () => {
    it('describes symbols by the bytes they go into', () => {
      const t = table(decodeHi);
      expect(label(t, at('symbols', 0))).toBe('9, 0 1 0 0 1, value 9, into H');
      expect(label(t, at('symbols', 15))).toBe(
        'G, 1 0 0 0 0, value 16, into i and padding',
      );
      expect(label(t, at('bytes', 8))).toBe(
        'i, 0x69, 0 1 1 0 1 0 0 1, from symbols 1, M and G',
      );
      expect(label(t, at('bytes', 16))).toBe(
        'padding, 0 0 0 0, dropped from symbol G',
      );
    });

    it('refers to symbols as typed, and says what I, L, and O read as', () => {
      expect(
        label(table({ mode: 'decode', input: '91mg' }), at('bytes', 8)),
      ).toBe('i, 0x69, 0 1 1 0 1 0 0 1, from symbols 1, m and g');
      expect(
        label(table({ mode: 'decode', input: '9LMG' }), at('symbols', 5)),
      ).toBe('L, reads as 1, 0 0 0 0 1, value 1, into H and i');
    });

    it('describes fill and the bytes that hold it', () => {
      const z = table({ mode: 'decode', input: 'Z' });
      expect(label(z, at('symbols', 0))).toBe(
        'Z, 1 1 1 1 1, value 31, into 0xF8',
      );
      expect(label(z, at('symbols', 6))).toBe(
        'fill, 0 0 0, added to complete byte 0xF8',
      );
      expect(label(z, at('bytes', 0))).toBe(
        '0xF8, 1 1 1 1 1 0 0 0, from symbol Z and fill',
      );
      expect(label(z, at('bits', 6))).toBe('0, fill, bit 7 of 8 in byte 0xF8');

      const ulid = table({ mode: 'decode', input: 'Z', variant: 'ulid' });
      expect(label(ulid, at('bytes', 0))).toBe(
        '0x1F, 0 0 0 1 1 1 1 1, from fill and symbol Z',
      );

      const kept = table({ mode: 'decode', input: '91MGZ' });
      expect(label(kept, at('symbols', 20))).toBe(
        'Z, 1 1 1 1 1, value 31, into 0x0F and 0x80',
      );
    });

    it('describes ULID padding dropped from the front', () => {
      const t = table({ mode: 'decode', input: '91MGZ', variant: 'ulid' });
      expect(label(t, at('bytes', 0))).toBe(
        'padding, 0, dropped from symbol 9',
      );
    });

    it('describes the check symbol', () => {
      const t = table({ mode: 'decode', input: '91MG0', checksum: true });
      expect(label(t, at('symbols', 20))).toBe(
        'check symbol 0, value 0, the 2 bytes as one number mod 37',
      );
    });
  });
});

describe('rowOrder and startCursor', () => {
  it('puts the input row on top and starts there', () => {
    expect(rowOrder('encode')).toEqual(['bytes', 'bits', 'symbols']);
    expect(rowOrder('decode')).toEqual(['symbols', 'bits', 'bytes']);
    expect(startCursor(table(encodeHi))).toEqual({ row: 'bytes', bit: 0 });
    expect(startCursor(table(decodeHi))).toEqual({ row: 'symbols', bit: 0 });
  });
});

describe('move', () => {
  const t = table(encodeHi);

  it('moves along the bits row, naming each symbol and byte it enters', () => {
    expect(move(t, { row: 'bits', bit: 0 }, 'ArrowRight')).toEqual({
      cursor: { row: 'bits', bit: 1 },
      label: '1',
    });
    expect(move(t, { row: 'bits', bit: 4 }, 'ArrowRight')).toEqual({
      cursor: { row: 'bits', bit: 5 },
      label: 'symbol 1, 0',
    });
    expect(move(t, { row: 'bits', bit: 7 }, 'ArrowRight')).toEqual({
      cursor: { row: 'bits', bit: 8 },
      label: 'byte i, 0',
    });
    expect(move(t, { row: 'bits', bit: 15 }, 'ArrowRight')).toEqual({
      cursor: { row: 'bits', bit: 16 },
      label: 'padding, 0',
    });
    expect(move(t, { row: 'bits', bit: 5 }, 'ArrowLeft')).toEqual({
      cursor: { row: 'bits', bit: 4 },
      label: 'symbol 9, 1',
    });
  });

  it('names both when it enters a symbol and a byte at once', () => {
    // Bit 40 starts symbol 9 and byte 6 (0x69 = 01101001, so symbol D)
    const long = table({ format: 'hex', input: '48694869486948' });
    expect(move(long, { row: 'bits', bit: 39 }, 'ArrowRight')).toEqual({
      cursor: { row: 'bits', bit: 40 },
      label: 'symbol D, byte 0x69, 0',
    });
  });

  it('says when a bit is fill', () => {
    const z = table({ mode: 'decode', input: 'Z' });
    expect(move(z, { row: 'bits', bit: 4 }, 'ArrowRight')).toEqual({
      cursor: { row: 'bits', bit: 5 },
      label: 'fill, 0',
    });
  });

  it('moves item by item along the symbol and byte rows', () => {
    expect(move(t, { row: 'bytes', bit: 3 }, 'ArrowRight')).toEqual({
      cursor: { row: 'bytes', bit: 8 },
      label: label(t, { row: 'bytes', bit: 8 }),
    });
    expect(move(t, { row: 'bytes', bit: 8 }, 'ArrowRight')).toEqual({
      cursor: { row: 'bytes', bit: 16 },
      label: label(t, { row: 'bytes', bit: 16 }),
    });
    expect(move(t, { row: 'symbols', bit: 12 }, 'ArrowLeft')).toEqual({
      cursor: { row: 'symbols', bit: 5 },
      label: label(t, { row: 'symbols', bit: 5 }),
    });
  });

  it('keeps the bit when changing rows, and says where in the item it is', () => {
    // Encode order, top to bottom: bytes, bits, symbols
    expect(move(t, { row: 'bits', bit: 6 }, 'ArrowDown')).toEqual({
      cursor: { row: 'symbols', bit: 6 },
      label: '1, 0 0 0 0 1, value 1, from H and i. At its bit 2 of 5.',
    });
    expect(move(t, { row: 'symbols', bit: 6 }, 'ArrowUp')).toEqual({
      cursor: { row: 'bits', bit: 6 },
      label: label(t, { row: 'bits', bit: 6 }),
    });
    expect(move(t, { row: 'bits', bit: 6 }, 'ArrowUp')).toEqual({
      cursor: { row: 'bytes', bit: 6 },
      label:
        'H, 0x48, 0 1 0 0 1 0 0 0, into symbols 9 and 1. At its bit 7 of 8.',
    });
  });

  it('goes to the ends of a row with Home and End', () => {
    expect(move(t, { row: 'bits', bit: 12 }, 'Home')).toEqual({
      cursor: { row: 'bits', bit: 0 },
      label: label(t, { row: 'bits', bit: 0 }),
    });
    expect(move(t, { row: 'bits', bit: 12 }, 'End')).toEqual({
      cursor: { row: 'bits', bit: 19 },
      label: label(t, { row: 'bits', bit: 19 }),
    });
    expect(move(t, { row: 'symbols', bit: 0 }, 'End')).toEqual({
      cursor: { row: 'symbols', bit: 15 },
      label: label(t, { row: 'symbols', bit: 15 }),
    });
  });

  it('treats Home and End at the end they go to as an edge', () => {
    expect(move(t, { row: 'bits', bit: 0 }, 'Home')).toEqual({
      cursor: { row: 'bits', bit: 0 },
      edge: 'Start of the bits row.',
    });
    expect(move(t, { row: 'bytes', bit: 16 }, 'End')).toEqual({
      cursor: { row: 'bytes', bit: 16 },
      edge: 'End of the bytes row.',
    });
  });

  describe('with Command, as on a Mac', () => {
    const meta = { meta: true };

    it('goes to the ends of a row with Left and Right', () => {
      expect(move(t, { row: 'bits', bit: 12 }, 'ArrowLeft', meta)).toEqual(
        move(t, { row: 'bits', bit: 12 }, 'Home'),
      );
      expect(move(t, { row: 'bits', bit: 12 }, 'ArrowRight', meta)).toEqual(
        move(t, { row: 'bits', bit: 12 }, 'End'),
      );
      expect(move(t, { row: 'bits', bit: 19 }, 'ArrowRight', meta)).toEqual({
        cursor: { row: 'bits', bit: 19 },
        edge: 'End of the bits row.',
      });
    });

    it('goes to the top and bottom rows with Up and Down, on the same bit', () => {
      // Encode order, top to bottom: bytes, bits, symbols
      expect(move(t, { row: 'bytes', bit: 6 }, 'ArrowDown', meta)).toEqual(
        move(t, { row: 'bits', bit: 6 }, 'ArrowDown'),
      );
      expect(move(t, { row: 'symbols', bit: 6 }, 'ArrowUp', meta)).toEqual(
        move(t, { row: 'bits', bit: 6 }, 'ArrowUp'),
      );
      // From the middle row it is one step, as without Command.
      expect(move(t, { row: 'bits', bit: 6 }, 'ArrowUp', meta)).toEqual(
        move(t, { row: 'bits', bit: 6 }, 'ArrowUp'),
      );
    });

    it('stays put on the top or bottom row and says why', () => {
      expect(move(t, { row: 'bytes', bit: 3 }, 'ArrowUp', meta)).toEqual({
        cursor: { row: 'bytes', bit: 3 },
        edge: 'Bytes is the top row.',
      });
      expect(move(t, { row: 'symbols', bit: 3 }, 'ArrowDown', meta)).toEqual({
        cursor: { row: 'symbols', bit: 3 },
        edge: 'Symbols is the bottom row.',
      });
    });

    it('does not move off the check symbol', () => {
      const checked = table({ ...encodeHi, checksum: true });
      const check: Cursor = { row: 'symbols', bit: 20 };
      expect(move(checked, check, 'ArrowUp', meta)).toEqual({
        cursor: check,
        edge: 'The check symbol has no bits.',
      });
    });
  });

  it('stays put at the edges and says why', () => {
    expect(move(t, { row: 'bits', bit: 0 }, 'ArrowLeft')).toEqual({
      cursor: { row: 'bits', bit: 0 },
      edge: 'Start of the bits row.',
    });
    expect(move(t, { row: 'symbols', bit: 15 }, 'ArrowRight')).toEqual({
      cursor: { row: 'symbols', bit: 15 },
      edge: 'End of the symbols row.',
    });
    expect(move(t, { row: 'bytes', bit: 3 }, 'ArrowUp')).toEqual({
      cursor: { row: 'bytes', bit: 3 },
      edge: 'Bytes is the top row.',
    });
    expect(move(t, { row: 'symbols', bit: 3 }, 'ArrowDown')).toEqual({
      cursor: { row: 'symbols', bit: 3 },
      edge: 'Symbols is the bottom row.',
    });
    const decoded = table(decodeHi);
    expect(move(decoded, { row: 'symbols', bit: 3 }, 'ArrowUp')).toEqual({
      cursor: { row: 'symbols', bit: 3 },
      edge: 'Symbols is the top row.',
    });
  });

  describe('the check symbol', () => {
    const checked = table({ ...encodeHi, checksum: true });
    const check: Cursor = { row: 'symbols', bit: 20 };

    it('is reached from the last symbol and left back to it', () => {
      expect(move(checked, { row: 'symbols', bit: 15 }, 'ArrowRight')).toEqual({
        cursor: check,
        label: label(checked, check),
      });
      expect(move(checked, check, 'ArrowLeft')).toEqual({
        cursor: { row: 'symbols', bit: 15 },
        label: label(checked, { row: 'symbols', bit: 15 }),
      });
      expect(move(checked, { row: 'symbols', bit: 0 }, 'End')).toEqual({
        cursor: check,
        label: label(checked, check),
      });
    });

    it('has no bits to move up or down to', () => {
      expect(move(checked, check, 'ArrowUp')).toEqual({
        cursor: check,
        edge: 'The check symbol has no bits.',
      });
      expect(move(checked, check, 'ArrowDown')).toEqual({
        cursor: check,
        edge: 'The check symbol has no bits.',
      });
      expect(move(checked, check, 'ArrowRight')).toEqual({
        cursor: check,
        edge: 'End of the symbols row.',
      });
    });

    it('is not on the bits row', () => {
      expect(move(checked, { row: 'bits', bit: 19 }, 'ArrowRight')).toEqual({
        cursor: { row: 'bits', bit: 19 },
        edge: 'End of the bits row.',
      });
    });
  });
});
