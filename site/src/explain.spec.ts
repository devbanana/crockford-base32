import { CrockfordBase32 } from '../../src/index';
import { explain, Explanation } from './explain';
import { defaultState, PlaygroundState, run } from './playground';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CHECK_ALPHABET = `${ALPHABET}*~$=U`;

function state(overrides: Partial<PlaygroundState>): PlaygroundState {
  return { ...defaultState, ...overrides };
}

function explained(overrides: Partial<PlaygroundState>): Explanation {
  const explanation = explain(state(overrides));
  if (explanation === null) {
    throw new Error('Expected an explanation');
  }
  return explanation;
}

function byteValues(explanation: Explanation): number[] {
  return explanation.bytes.map(byte => byte.value);
}

function symbolsOf(explanation: Explanation): string {
  return explanation.symbols.map(symbol => symbol.symbol).join('');
}

describe('explain', () => {
  describe('when there is nothing to explain', () => {
    it.each<[string, Partial<PlaygroundState>]>([
      ['empty text', { input: '' }],
      ['empty decode input', { mode: 'decode', input: '' }],
      ['invalid hex', { format: 'hex', input: 'xyz' }],
      ['an invalid number', { format: 'number', input: '-1' }],
      ['an invalid character', { mode: 'decode', input: '91JP!' }],
      [
        'a checksum mismatch',
        { mode: 'decode', input: '91JPRV3F0', checksum: true },
      ],
      ['a strict rejection', { mode: 'decode', input: '85', strict: true }],
    ])('returns null for %s', (_name, overrides) => {
      expect(explain(state(overrides))).toBeNull();
    });
  });

  describe('encoding with the Crockford variant', () => {
    it('explains every symbol of a one-byte input', () => {
      // A is 01000001: 01000 + 001, then two padding zeros.
      expect(explain(state({ input: 'A' }))).toEqual({
        bytes: [{ value: 0x41, char: { text: 'A', index: 0, count: 1 } }],
        symbols: [
          {
            kind: 'data',
            typed: '8',
            symbol: '8',
            position: 0,
            value: 8,
            bits: '01000',
            parts: [{ kind: 'byte', index: 0, start: 0, bits: '01000' }],
          },
          {
            kind: 'data',
            typed: '4',
            symbol: '4',
            position: 1,
            value: 4,
            bits: '00100',
            parts: [
              { kind: 'byte', index: 0, start: 5, bits: '001' },
              { kind: 'padding', bits: '00' },
            ],
          },
        ],
      });
    });

    it('draws one symbol from two neighbouring bytes', () => {
      // T is 01010100 and h is 01101000. The second symbol takes 100 + 01.
      const explanation = explained({ input: 'This is a string' });
      expect(explanation.symbols).toHaveLength(26);
      expect(explanation.symbols[1]).toEqual({
        kind: 'data',
        typed: 'H',
        symbol: 'H',
        position: 1,
        value: 17,
        bits: '10001',
        parts: [
          { kind: 'byte', index: 0, start: 5, bits: '100' },
          { kind: 'byte', index: 1, start: 0, bits: '01' },
        ],
      });
    });

    it('pads only the last symbol, at the end', () => {
      // 16 bytes are 128 bits: 25 full groups and a final group of 3.
      const { symbols } = explained({ input: 'This is a string' });
      const padded = symbols.filter(
        symbol =>
          symbol.kind === 'data' &&
          symbol.parts.some(part => part.kind === 'padding'),
      );
      expect(padded).toEqual([
        expect.objectContaining({
          position: 25,
          symbol: 'W',
          parts: [
            { kind: 'byte', index: 15, start: 5, bits: '111' },
            { kind: 'padding', bits: '00' },
          ],
        }),
      ]);
    });

    it('uses no padding when the bits divide evenly', () => {
      // 5 bytes are 40 bits: exactly 8 symbols.
      const { symbols } = explained({ input: 'Hello' });
      expect(symbols).toHaveLength(8);
      for (const symbol of symbols) {
        expect(symbol.kind === 'data' ? symbol.parts : []).not.toContainEqual(
          expect.objectContaining({ kind: 'padding' }),
        );
      }
    });

    it('labels each byte of text with the character it belongs to', () => {
      expect(explained({ input: 'aé😀' }).bytes).toEqual([
        { value: 0x61, char: { text: 'a', index: 0, count: 1 } },
        { value: 0xc3, char: { text: 'é', index: 0, count: 2 } },
        { value: 0xa9, char: { text: 'é', index: 1, count: 2 } },
        { value: 0xf0, char: { text: '😀', index: 0, count: 4 } },
        { value: 0x9f, char: { text: '😀', index: 1, count: 4 } },
        { value: 0x98, char: { text: '😀', index: 2, count: 4 } },
        { value: 0x80, char: { text: '😀', index: 3, count: 4 } },
      ]);
    });

    it('does not label hex bytes with characters', () => {
      expect(explained({ format: 'hex', input: '48 65' }).bytes).toEqual([
        { value: 0x48, char: null },
        { value: 0x65, char: null },
      ]);
    });

    it('explains an integer through its big-endian bytes', () => {
      const explanation = explained({
        format: 'number',
        input: '310939249775',
      });
      expect(explanation.bytes).toEqual(
        [0x48, 0x65, 0x6c, 0x6c, 0x6f].map(value => ({ value, char: null })),
      );
      expect(symbolsOf(explanation)).toBe('91JPRV3F');
    });

    it('explains zero as a single zero byte', () => {
      const explanation = explained({ format: 'number', input: '0' });
      expect(explanation.bytes).toEqual([{ value: 0, char: null }]);
      expect(symbolsOf(explanation)).toBe('00');
    });

    it('explains the check symbol as its own kind', () => {
      // 0x48656c6c6f mod 37 is 16, and symbol 16 is G.
      const { symbols } = explained({ input: 'Hello', checksum: true });
      expect(symbols).toHaveLength(9);
      expect(symbols.slice(0, 8).every(symbol => symbol.kind === 'data')).toBe(
        true,
      );
      expect(symbols[8]).toEqual({
        kind: 'check',
        typed: 'G',
        symbol: 'G',
        position: 8,
        value: 16,
      });
    });

    it('reports check values above 31 with the extra check symbols', () => {
      expect(explained({ input: ' ', checksum: true }).symbols[2]).toEqual({
        kind: 'check',
        typed: '*',
        symbol: '*',
        position: 2,
        value: 32,
      });
      expect(
        explained({ format: 'hex', input: '24', checksum: true }).symbols[2],
      ).toEqual({
        kind: 'check',
        typed: 'U',
        symbol: 'U',
        position: 2,
        value: 36,
      });
    });
  });

  describe('encoding with the ULID variant', () => {
    it('pads the first symbol, at the front', () => {
      // A is 01000001. Padded on the left to 10 bits: 00010 00001.
      expect(explained({ input: 'A', variant: 'ulid' }).symbols).toEqual([
        {
          kind: 'data',
          typed: '2',
          symbol: '2',
          position: 0,
          value: 2,
          bits: '00010',
          parts: [
            { kind: 'padding', bits: '00' },
            { kind: 'byte', index: 0, start: 0, bits: '010' },
          ],
        },
        {
          kind: 'data',
          typed: '1',
          symbol: '1',
          position: 1,
          value: 1,
          bits: '00001',
          parts: [{ kind: 'byte', index: 0, start: 3, bits: '00001' }],
        },
      ]);
    });

    it('has no check symbol even when checksum is switched on', () => {
      const { symbols } = explained({
        input: 'Hello',
        variant: 'ulid',
        checksum: true,
      });
      expect(symbols).toHaveLength(8);
      expect(symbols.every(symbol => symbol.kind === 'data')).toBe(true);
    });
  });

  describe('decoding with the Crockford variant', () => {
    it('shows where the bits of each symbol land', () => {
      const explanation = explained({ mode: 'decode', input: '91JPRV3F' });
      expect(explanation.bytes).toEqual([
        { value: 0x48, char: { text: 'H', index: 0, count: 1 } },
        { value: 0x65, char: { text: 'e', index: 0, count: 1 } },
        { value: 0x6c, char: { text: 'l', index: 0, count: 1 } },
        { value: 0x6c, char: { text: 'l', index: 0, count: 1 } },
        { value: 0x6f, char: { text: 'o', index: 0, count: 1 } },
      ]);
      // 1 is 00001: 000 finishes the first byte, 01 starts the second.
      expect(explanation.symbols[1]).toEqual({
        kind: 'data',
        typed: '1',
        symbol: '1',
        position: 1,
        value: 1,
        bits: '00001',
        parts: [
          { kind: 'byte', index: 0, start: 5, bits: '000' },
          { kind: 'byte', index: 1, start: 0, bits: '01' },
        ],
      });
    });

    it('keeps symbols as typed and skips hyphens', () => {
      const { symbols } = explained({ mode: 'decode', input: '9l-jp-RVef' });
      expect(
        symbols.map(({ typed, symbol, position }) => [typed, symbol, position]),
      ).toEqual([
        ['9', '9', 0],
        ['l', '1', 1],
        ['j', 'J', 3],
        ['p', 'P', 4],
        ['R', 'R', 6],
        ['V', 'V', 7],
        ['e', 'E', 8],
        ['f', 'F', 9],
      ]);
      expect(symbols[1]).toMatchObject({ value: 1, bits: '00001' });
    });

    it('marks zero bits left over at the end as padding', () => {
      // 8 and 4 are 01000 00100: one byte, and two zeros that are dropped.
      const explanation = explained({ mode: 'decode', input: '84' });
      expect(byteValues(explanation)).toEqual([0x41]);
      expect(explanation.symbols[1]).toMatchObject({
        parts: [
          { kind: 'byte', index: 0, start: 5, bits: '001' },
          { kind: 'padding', bits: '00' },
        ],
      });
    });

    it('follows left-over bits that are not zero into an extra byte', () => {
      // 8 and 5 are 01000 00101: the trailing 01 is kept, as 0x40.
      const explanation = explained({ mode: 'decode', input: '85' });
      expect(byteValues(explanation)).toEqual([0x41, 0x40]);
      expect(explanation.symbols[1]).toMatchObject({
        parts: [
          { kind: 'byte', index: 0, start: 5, bits: '001' },
          { kind: 'byte', index: 1, start: 0, bits: '01' },
        ],
      });
    });

    it('follows a lone symbol into its own byte', () => {
      const explanation = explained({ mode: 'decode', input: '0' });
      expect(explanation.bytes).toEqual([{ value: 0, char: null }]);
      expect(explanation.symbols[0]).toMatchObject({
        parts: [{ kind: 'byte', index: 0, start: 0, bits: '00000' }],
      });
    });

    it('explains the check symbol as typed', () => {
      const { symbols } = explained({
        mode: 'decode',
        input: '4g-u',
        checksum: true,
      });
      expect(symbols).toHaveLength(3);
      expect(symbols[2]).toEqual({
        kind: 'check',
        typed: 'u',
        symbol: 'U',
        position: 3,
        value: 36,
      });
    });

    it('labels decoded bytes with characters when they are printable text', () => {
      expect(explained({ mode: 'decode', input: 'REMG' }).bytes).toEqual([
        { value: 0xc3, char: { text: 'é', index: 0, count: 2 } },
        { value: 0xa9, char: { text: 'é', index: 1, count: 2 } },
      ]);
    });

    it('labels the bytes of a byte order mark', () => {
      // XYXVYG8 is EF BB BF 41: a BOM, then A.
      expect(explained({ mode: 'decode', input: 'XYXVYG8' }).bytes).toEqual([
        { value: 0xef, char: { text: '﻿', index: 0, count: 3 } },
        { value: 0xbb, char: { text: '﻿', index: 1, count: 3 } },
        { value: 0xbf, char: { text: '﻿', index: 2, count: 3 } },
        { value: 0x41, char: { text: 'A', index: 0, count: 1 } },
      ]);
    });

    it('does not label decoded bytes that are not printable text', () => {
      expect(explained({ mode: 'decode', input: 'ZW' }).bytes).toEqual([
        { value: 0xff, char: null },
      ]);
    });

    it('explains input that is only hyphens as nothing', () => {
      expect(explain(state({ mode: 'decode', input: '--' }))).toEqual({
        bytes: [],
        symbols: [],
      });
    });
  });

  describe('decoding with the ULID variant', () => {
    it('lines the bits up from the right', () => {
      // Z and Z are 11111 11111: right-aligned into 00000011 11111111.
      const explanation = explained({
        mode: 'decode',
        variant: 'ulid',
        input: 'ZZ',
      });
      expect(byteValues(explanation)).toEqual([0x03, 0xff]);
      expect(
        explanation.symbols.map(
          symbol => symbol.kind === 'data' && symbol.parts,
        ),
      ).toEqual([
        [
          { kind: 'byte', index: 0, start: 6, bits: '11' },
          { kind: 'byte', index: 1, start: 0, bits: '111' },
        ],
        [{ kind: 'byte', index: 1, start: 3, bits: '11111' }],
      ]);
    });

    it('marks leading zero bits that fit no byte as padding', () => {
      // 0 and Z are 00000 11111: the first two zeros are dropped.
      const explanation = explained({
        mode: 'decode',
        variant: 'ulid',
        input: '0Z',
      });
      expect(byteValues(explanation)).toEqual([0x1f]);
      expect(explanation.symbols[0]).toMatchObject({
        parts: [
          { kind: 'padding', bits: '00' },
          { kind: 'byte', index: 0, start: 0, bits: '000' },
        ],
      });
    });

    it('places a lone symbol at the end of its byte', () => {
      const explanation = explained({
        mode: 'decode',
        variant: 'ulid',
        input: 'Z',
      });
      expect(byteValues(explanation)).toEqual([0x1f]);
      expect(explanation.symbols[0]).toMatchObject({
        parts: [{ kind: 'byte', index: 0, start: 3, bits: '11111' }],
      });
    });
  });

  // Whatever the input, the explanation has to agree with the library and
  // with itself.
  describe('consistency with the library', () => {
    const encodeInputs: Partial<PlaygroundState>[] = [
      ...['A', 'Hi', 'Hello', 'This is a string', 'héllo 😀', ' ', 'a\nb'].map(
        input => ({ format: 'text' as const, input }),
      ),
      ...['00', '0000a9', 'ff', 'ffffffffffffffffffff', '0123456789abcdef'].map(
        input => ({ format: 'hex' as const, input }),
      ),
      ...['0', '1', '255', '310939249775', '18446744073709551616'].map(
        input => ({ format: 'number' as const, input }),
      ),
    ];
    const options: Partial<PlaygroundState>[] = [
      { variant: 'crockford', checksum: false },
      { variant: 'crockford', checksum: true },
      { variant: 'ulid', checksum: false },
    ];

    const encodeStates = encodeInputs.flatMap(input =>
      options.map(option => state({ ...input, ...option })),
    );
    // Decode everything the encoder produced, plus input it never would.
    const decodeStates = [
      ...encodeStates.map(encodeState => {
        const result = run(encodeState);
        if (result === null || !result.ok || result.mode !== 'encode') {
          throw new Error('Expected an encoded result');
        }
        return state({ ...encodeState, mode: 'decode', input: result.output });
      }),
      ...[
        '0',
        '00',
        '000',
        '1',
        'Z',
        'ZZ',
        '0Z',
        '85',
        'ZZZZZZZ',
        '91jp-rv3f',
        'OIL',
        '-',
      ].flatMap(input => [
        state({ mode: 'decode', input }),
        state({ mode: 'decode', input, variant: 'ulid' }),
      ]),
    ];

    const name = (s: PlaygroundState) =>
      `${s.mode} ${JSON.stringify(s.input)} as ${s.format}, ${s.variant}${
        s.checksum ? ', checksum' : ''
      }`;

    function bitsOf(value: number): string {
      return value.toString(2).padStart(8, '0');
    }

    function checkSymbols(explanation: Explanation): void {
      const covered = new Set<string>();
      for (const symbol of explanation.symbols) {
        if (symbol.kind === 'check') {
          expect(CHECK_ALPHABET.charAt(symbol.value)).toBe(symbol.symbol);
          continue;
        }

        expect(symbol.bits).toMatch(/^[01]{5}$/);
        expect(parseInt(symbol.bits, 2)).toBe(symbol.value);
        expect(ALPHABET.charAt(symbol.value)).toBe(symbol.symbol);
        expect(symbol.parts.map(part => part.bits).join('')).toBe(symbol.bits);

        symbol.parts.forEach((part, i) => {
          expect(part.bits).not.toBe('');
          const previous = i > 0 ? symbol.parts[i - 1] : null;
          if (part.kind === 'padding') {
            expect(part.bits).toMatch(/^0+$/);
            expect(previous?.kind).not.toBe('padding');
            return;
          }
          // Bits that sit together in one byte are reported as one part.
          expect(
            previous?.kind === 'byte' && previous.index === part.index,
          ).toBe(false);
          expect(
            bitsOf(explanation.bytes[part.index].value).slice(
              part.start,
              part.start + part.bits.length,
            ),
          ).toBe(part.bits);
          for (let offset = 0; offset < part.bits.length; offset++) {
            const bit = `${part.index}:${part.start + offset}`;
            expect(covered.has(bit)).toBe(false);
            covered.add(bit);
          }
        });
      }
    }

    function coveredBits(explanation: Explanation): number {
      return explanation.symbols.reduce(
        (total, symbol) =>
          symbol.kind === 'check'
            ? total
            : total +
              symbol.parts.reduce(
                (sum, part) =>
                  sum + (part.kind === 'byte' ? part.bits.length : 0),
                0,
              ),
        0,
      );
    }

    it.each(encodeStates.map(s => [name(s), s] as const))(
      '%s',
      (_name, encodeState) => {
        const result = run(encodeState);
        const explanation = explained(encodeState);
        expect(result).toMatchObject({ output: symbolsOf(explanation) });
        explanation.symbols.forEach((symbol, i) => {
          expect(symbol.typed).toBe(symbol.symbol);
          expect(symbol.position).toBe(i);
        });
        checkSymbols(explanation);
        // Every input bit ends up in exactly one symbol.
        expect(coveredBits(explanation)).toBe(explanation.bytes.length * 8);
        // Decoding the output gives back the bytes that were explained.
        const roundTrip =
          encodeState.variant === 'ulid'
            ? CrockfordBase32.decode(symbolsOf(explanation), {
                variant: 'ulid',
              })
            : CrockfordBase32.decode(symbolsOf(explanation), {
                checksum: encodeState.checksum,
              });
        expect(byteValues(explanation)).toEqual(Array.from(roundTrip));
      },
    );

    it.each(decodeStates.map(s => [name(s), s] as const))(
      '%s',
      (_name, decodeState) => {
        const explanation = explained(decodeState);
        const decoded =
          decodeState.variant === 'ulid'
            ? CrockfordBase32.decode(decodeState.input, { variant: 'ulid' })
            : CrockfordBase32.decode(decodeState.input, {
                checksum: decodeState.checksum,
              });
        expect(byteValues(explanation)).toEqual(Array.from(decoded));
        // The symbols are the input's characters, in order, minus hyphens.
        expect(explanation.symbols.map(symbol => symbol.typed).join('')).toBe(
          decodeState.input.replace(/-/g, ''),
        );
        for (const symbol of explanation.symbols) {
          expect(decodeState.input.charAt(symbol.position)).toBe(symbol.typed);
        }
        checkSymbols(explanation);
      },
    );
  });
});
