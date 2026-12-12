import { describeSymbol } from './describe';
import { explain } from './explain';
import { defaultState, PlaygroundState } from './playground';

// The summary is read aloud as the reader arrows through the symbol picker.
// The picker already announces the symbol itself (and "check symbol"), so the
// summary covers only what the diagram shows. Bits are spaced so they are
// spoken digit by digit rather than as a number.
function summaries(overrides: Partial<PlaygroundState>): string[] {
  const state = { ...defaultState, ...overrides };
  const explanation = explain(state);
  if (explanation === null) throw new Error('Expected an explanation');
  return explanation.symbols.map((_, i) =>
    describeSymbol(explanation, i, state.mode),
  );
}

describe('describeSymbol', () => {
  describe('encoding', () => {
    it('names the bits each symbol takes and the value they make', () => {
      // H = 01001000, i = 01101001
      expect(summaries({ input: 'Hi' })).toEqual([
        'First 5 bits of byte 1 (H): 0 1 0 0 1. Value 9.',
        'Last 3 bits of byte 1 (H): 0 0 0, then first 2 bits of byte 2 (i): 0 1. Together 0 0 0 0 1. Value 1.',
        'Bits 3 to 7 of byte 2 (i): 1 0 1 0 0. Value 20.',
        'Last bit of byte 2 (i): 1, then 4 padding bits: 0 0 0 0. Together 1 0 0 0 0. Value 16.',
      ]);
    });

    it('counts the padding bits', () => {
      // 0x05 = 00000101
      expect(summaries({ format: 'hex', input: '05' })[1]).toBe(
        'Last 3 bits of byte 1 (0x05): 1 0 1, then 2 padding bits: 0 0. Together 1 0 1 0 0. Value 20.',
      );
    });

    it('puts ULID padding at the front', () => {
      // 0x48 = 01001000, padded to 10 bits on the left
      expect(
        summaries({ format: 'hex', input: '48', variant: 'ulid' }),
      ).toEqual([
        '2 padding bits: 0 0, then first 3 bits of byte 1 (0x48): 0 1 0. Together 0 0 0 1 0. Value 2.',
        'Last 5 bits of byte 1 (0x48): 0 1 0 0 0. Value 8.',
      ]);
    });

    it('names bytes by hex when there is no text', () => {
      expect(summaries({ format: 'number', input: '72' })[0]).toBe(
        'First 5 bits of byte 1 (0x48): 0 1 0 0 1. Value 9.',
      );
    });

    it('says which part of a multi-byte character a byte is', () => {
      // é = C3 A9 = 11000011 10101001
      expect(summaries({ input: 'é' }).slice(0, 2)).toEqual([
        'First 5 bits of byte 1 (é, part 1 of 2): 1 1 0 0 0. Value 24.',
        'Last 3 bits of byte 1 (é, part 1 of 2): 0 1 1, then first 2 bits of byte 2 (é, part 2 of 2): 1 0. Together 0 1 1 1 0. Value 14.',
      ]);
    });

    it('names invisible characters', () => {
      expect(summaries({ input: ' ' })[0]).toBe(
        'First 5 bits of byte 1 (space): 0 0 1 0 0. Value 4.',
      );
    });

    it('explains the check symbol', () => {
      // 0x4869 = 18537 = 37 × 501
      expect(summaries({ input: 'Hi', checksum: true })[4]).toBe(
        'The 2 bytes as one number, mod 37, give 0.',
      );
      expect(summaries({ format: 'hex', input: '05', checksum: true })[2]).toBe(
        'The byte, mod 37, gives 5.',
      );
    });
  });

  describe('decoding', () => {
    it('names the value, its bits, and where they go', () => {
      expect(summaries({ mode: 'decode', input: '91MG' })).toEqual([
        'Value 9, bits 0 1 0 0 1. All to the first 5 bits of byte 1 (H).',
        'Value 1, bits 0 0 0 0 1. 0 0 0 to the last 3 bits of byte 1 (H), then 0 1 to the first 2 bits of byte 2 (i).',
        'Value 20, bits 1 0 1 0 0. All to bits 3 to 7 of byte 2 (i).',
        'Value 16, bits 1 0 0 0 0. 1 to the last bit of byte 2 (i), then 0 0 0 0 dropped as padding.',
      ]);
    });

    it('does not mention case', () => {
      expect(summaries({ mode: 'decode', input: '91mg' })[2]).toBe(
        'Value 20, bits 1 0 1 0 0. All to bits 3 to 7 of byte 2 (i).',
      );
    });

    it('says what I, L, and O read as', () => {
      // 0x00 decodes to a control character, so there is no text.
      expect(summaries({ mode: 'decode', input: 'o0' })[0]).toBe(
        'o reads as 0. Value 0, bits 0 0 0 0 0. All to the first 5 bits of byte 1 (0x00).',
      );
      expect(summaries({ mode: 'decode', input: '9LMG' })[1]).toBe(
        'L reads as 1. Value 1, bits 0 0 0 0 1. 0 0 0 to the last 3 bits of byte 1 (H), then 0 1 to the first 2 bits of byte 2 (i).',
      );
    });

    it('explains the check symbol', () => {
      expect(
        summaries({ mode: 'decode', input: '91MG0', checksum: true })[4],
      ).toBe('Value 0. The 2 bytes as one number, mod 37, match it.');
      expect(
        summaries({ mode: 'decode', input: '0M5', checksum: true })[2],
      ).toBe('Value 5. The byte, mod 37, matches it.');
    });
  });
});
