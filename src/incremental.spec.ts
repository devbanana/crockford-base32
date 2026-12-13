import {
  CrockfordBase32,
  CrockfordBase32Decoder,
  CrockfordBase32Encoder,
  InvalidCharacterError,
  InvalidCheckSymbolError,
  InvalidChecksumError,
  NonCanonicalInputError,
} from './index';
import { Buffer } from 'buffer';
import * as vm from 'vm';

// Deterministic pseudo-random bytes, so failures reproduce.
function bytesOfLength(length: number): Buffer {
  const bytes = Buffer.alloc(length);
  let state = length + 7;
  for (let index = 0; index < length; index++) {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    bytes[index] = state >>> 24;
  }
  return bytes;
}

// Every way to cut `length` items into two chunks, plus one item at a time.
function splits(length: number): number[][] {
  const result: number[][] = [[]];
  for (let cut = 0; cut <= length; cut++) {
    result.push([cut]);
  }
  result.push(Array.from({ length }, (_, index) => index + 1));
  return result;
}

function chunk<T extends { slice(start: number, end?: number): T }>(
  input: T & { length: number },
  cuts: number[],
): T[] {
  const chunks: T[] = [];
  let start = 0;
  for (const cut of cuts) {
    chunks.push(input.slice(start, cut));
    start = cut;
  }
  chunks.push(input.slice(start));
  return chunks;
}

function encodeInChunks(
  encoder: CrockfordBase32Encoder,
  chunks: Uint8Array[],
): string {
  return chunks.map(part => encoder.update(part)).join('') + encoder.finish();
}

function decodeInChunks(
  decoder: CrockfordBase32Decoder,
  chunks: string[],
): Buffer {
  const parts = chunks.map(part => decoder.update(part));
  parts.push(decoder.finish());
  return Buffer.concat(parts);
}

function thrown(callback: () => unknown): unknown {
  try {
    callback();
  } catch (error) {
    return error;
  }
  throw new Error('Expected an error');
}

describe('CrockfordBase32Encoder', () => {
  it('is returned by createEncoder()', () => {
    expect(CrockfordBase32.createEncoder()).toBeInstanceOf(
      CrockfordBase32Encoder,
    );
  });

  describe.each([false, true])('with checksum: %s', checksum => {
    it.each(Array.from({ length: 13 }, (_, length) => length))(
      'matches encode() for %i bytes split every way',
      length => {
        const bytes = bytesOfLength(length);
        const expected = CrockfordBase32.encode(bytes, { checksum });
        for (const cuts of splits(length)) {
          const encoder = new CrockfordBase32Encoder({ checksum });
          expect(encodeInChunks(encoder, chunk(bytes, cuts))).toBe(expected);
        }
      },
    );
  });

  it('returns only complete symbols from update()', () => {
    const encoder = new CrockfordBase32Encoder();
    expect(encoder.update(Buffer.from([0xff]))).toBe('Z');
    expect(encoder.update(new Uint8Array(0))).toBe('');
    expect(encoder.update(Buffer.from([0xff]))).toBe('ZZ');
    expect(encoder.finish()).toBe('G');
  });

  it('returns the check symbol from finish()', () => {
    const encoder = new CrockfordBase32Encoder({ checksum: true });
    expect(encoder.update(Buffer.from([0xff]))).toBe('Z');
    expect(encoder.finish()).toBe('W~');
  });

  it('encodes empty input like encode()', () => {
    expect(new CrockfordBase32Encoder().finish()).toBe('');
    expect(new CrockfordBase32Encoder({ checksum: true }).finish()).toBe('0');
  });

  it('can be reused after finish()', () => {
    const encoder = new CrockfordBase32Encoder({ checksum: true });
    encoder.update(Buffer.from([1, 2, 3]));
    encoder.finish();
    expect(encodeInChunks(encoder, [Buffer.from([0xff])])).toBe('ZW~');
  });

  it('accepts a Uint8Array from another realm', () => {
    const encoder = new CrockfordBase32Encoder();
    const foreign = vm.runInNewContext('new Uint8Array([0xff])') as Uint8Array;
    expect(encoder.update(foreign) + encoder.finish()).toBe('ZW');
  });

  it('reads the real length of a subclass that overrides it', () => {
    class Lying extends Uint8Array {
      override get length(): number {
        return 100;
      }
    }
    const encoder = new CrockfordBase32Encoder();
    expect(encoder.update(new Lying([0xff])) + encoder.finish()).toBe('ZW');
  });

  it('does not modify its input', () => {
    const bytes = bytesOfLength(9);
    const copy = Buffer.from(bytes);
    encodeInChunks(new CrockfordBase32Encoder({ checksum: true }), [bytes]);
    expect(bytes).toEqual(copy);
  });

  it.each`
    description         | input
    ${'a string'}       | ${'ab'}
    ${'a number'}       | ${1}
    ${'a plain array'}  | ${[1, 2]}
    ${'a Uint16Array'}  | ${new Uint16Array([1])}
    ${'an ArrayBuffer'} | ${new ArrayBuffer(1)}
  `(
    'throws a TypeError for $description and resets',
    ({ input }: { input: unknown }) => {
      const encoder = new CrockfordBase32Encoder();
      encoder.update(Buffer.from([1]));
      expect(() => encoder.update(input as never)).toThrow(TypeError);
      expect(encodeInChunks(encoder, [Buffer.from([0xff])])).toBe('ZW');
    },
  );

  it('rejects the ulid variant', () => {
    expect(
      () => new CrockfordBase32Encoder({ variant: 'ulid' } as never),
    ).toThrow('Incremental encoding is not supported with the ulid variant');
  });

  it('accepts the crockford variant', () => {
    const encoder = CrockfordBase32.createEncoder({ variant: 'crockford' });
    expect(encodeInChunks(encoder, [Buffer.from([0xff])])).toBe('ZW');
  });
});

describe('CrockfordBase32Decoder', () => {
  it('is returned by createDecoder()', () => {
    expect(CrockfordBase32.createDecoder()).toBeInstanceOf(
      CrockfordBase32Decoder,
    );
  });

  describe.each`
    checksum | strict
    ${false} | ${false}
    ${true}  | ${false}
    ${false} | ${true}
    ${true}  | ${true}
  `(
    'with checksum: $checksum, strict: $strict',
    ({ checksum, strict }: { checksum: boolean; strict: boolean }) => {
      it.each(Array.from({ length: 9 }, (_, length) => length))(
        'matches decode() for %i bytes, formatted, split every way',
        length => {
          // Lower case, aliases and hyphens all go through normalization.
          const input = CrockfordBase32.encode(bytesOfLength(length), {
            checksum,
          })
            .toLowerCase()
            .replace(/0/g, 'o')
            .replace(/1/g, 'l')
            .replace(/(..)/g, '$1-');
          const expected = CrockfordBase32.decode(input, { checksum, strict });
          for (const cuts of splits(input.length)) {
            const decoder = new CrockfordBase32Decoder({ checksum, strict });
            expect(decodeInChunks(decoder, chunk(input, cuts))).toEqual(
              expected,
            );
          }
        },
      );
    },
  );

  it('matches lenient decode() of non-canonical input', () => {
    for (const input of ['ZZ', '000000', '7ZZZZ', 'Z']) {
      const expected = CrockfordBase32.decode(input);
      for (const cuts of splits(input.length)) {
        const decoder = new CrockfordBase32Decoder();
        expect(decodeInChunks(decoder, chunk(input, cuts))).toEqual(expected);
      }
    }
  });

  it('returns only complete bytes from update()', () => {
    const decoder = new CrockfordBase32Decoder();
    expect(decoder.update('Z')).toEqual(new Uint8Array(0));
    expect(decoder.update('W')).toEqual(new Uint8Array([0xff]));
    expect(decoder.update('')).toEqual(new Uint8Array(0));
    expect(decoder.finish()).toEqual(new Uint8Array(0));
  });

  it('holds back the last character when checking a checksum', () => {
    const decoder = new CrockfordBase32Decoder({ checksum: true });
    expect(decoder.update('ZW')).toEqual(new Uint8Array(0));
    expect(decoder.update('~-')).toEqual(new Uint8Array([0xff]));
    expect(decoder.update('--')).toEqual(new Uint8Array(0));
    expect(decoder.finish()).toEqual(new Uint8Array(0));
  });

  it('returns plain Uint8Arrays, not Buffers', () => {
    const decoder = new CrockfordBase32Decoder();
    const output = decoder.update('ZW');
    expect(output).toBeInstanceOf(Uint8Array);
    expect(Buffer.isBuffer(output)).toBe(false);
    expect(Buffer.isBuffer(decoder.finish())).toBe(false);
  });

  it('can be reused after finish()', () => {
    const decoder = new CrockfordBase32Decoder({ checksum: true });
    decoder.update('ABC');
    expect(() => decoder.finish()).toThrow(InvalidChecksumError);
    expect(decodeInChunks(decoder, ['ZW~'])).toEqual(Buffer.from([0xff]));
    expect(decodeInChunks(decoder, ['ZW~'])).toEqual(Buffer.from([0xff]));
  });

  it('round-trips a megabyte in uneven chunks', () => {
    const bytes = bytesOfLength(1024 * 1024 + 3);
    const encoder = new CrockfordBase32Encoder({ checksum: true });
    const decoder = new CrockfordBase32Decoder({
      checksum: true,
      strict: true,
    });
    const parts: Uint8Array[] = [];
    for (let start = 0, size = 1; start < bytes.length; size = size * 3 + 1) {
      const encoded = encoder.update(bytes.subarray(start, start + size));
      // Re-chunk the text at different boundaries than the bytes.
      const half = Math.floor(encoded.length / 2);
      parts.push(decoder.update(encoded.slice(0, half)));
      parts.push(decoder.update(encoded.slice(half)));
      start += size;
    }
    parts.push(decoder.update(encoder.finish()));
    parts.push(decoder.finish());
    expect(Buffer.concat(parts).equals(bytes)).toBe(true);
  });

  describe('errors', () => {
    const astral = '\u{1F600}';
    it.each`
      description                                | input                | options
      ${'an invalid character'}                  | ${'AB-!C'}           | ${{}}
      ${'an invalid character with a checksum'}  | ${'AB-!CD'}          | ${{ checksum: true }}
      ${'an astral character'}                   | ${`AB-${astral}CD`}  | ${{}}
      ${'an astral character with a checksum'}   | ${`AB-${astral}CD`}  | ${{ checksum: true }}
      ${'an astral character at the end'}        | ${`AB${astral}`}     | ${{}}
      ${'surrogates split by a hyphen'}          | ${'AB\uD83D-\uDE00'} | ${{}}
      ${'a lone high surrogate at the end'}      | ${'AB\uD83D'}        | ${{}}
      ${'a lone low surrogate'}                  | ${'AB\uDE00C'}       | ${{}}
      ${'an invalid check symbol'}               | ${'AB-!'}            | ${{ checksum: true }}
      ${'an astral check symbol'}                | ${`AB${astral}`}     | ${{ checksum: true }}
      ${'an astral check symbol after a hyphen'} | ${`AB-${astral}--`}  | ${{ checksum: true }}
      ${'a lone high surrogate check symbol'}    | ${'AB\uD83D-'}       | ${{ checksum: true }}
      ${'a checksum mismatch'}                   | ${'ZW-0'}            | ${{ checksum: true }}
      ${'empty input with a checksum'}           | ${''}                | ${{ checksum: true }}
      ${'only hyphens with a checksum'}          | ${'---'}             | ${{ checksum: true }}
      ${'non-zero padding in strict mode'}       | ${'ZZ'}              | ${{ strict: true }}
      ${'an impossible length in strict mode'}   | ${'000000'}          | ${{ strict: true }}
      ${'non-canonical input with a checksum'}   | ${'ZZ-0'}            | ${{ checksum: true, strict: true }}
      ${'an unmatched check symbol in strict'}   | ${'ZW0'}             | ${{ checksum: true, strict: true }}
    `(
      'reports $description like decode(), split every way',
      ({
        input,
        options,
      }: {
        input: string;
        options: { checksum?: boolean; strict?: boolean };
      }) => {
        const expected = thrown(() => CrockfordBase32.decode(input, options));
        for (const cuts of splits(input.length)) {
          const decoder = new CrockfordBase32Decoder(options);
          const error = thrown(() =>
            decodeInChunks(decoder, chunk(input, cuts)),
          );
          expect(error).toStrictEqual(expected);
          expect((error as Error).constructor).toBe(
            (expected as Error).constructor,
          );
          if (expected instanceof InvalidCharacterError) {
            expect(error).toMatchObject({
              character: expected.character,
              index: expected.index,
            });
          }
          if (expected instanceof InvalidCheckSymbolError) {
            expect(error).toMatchObject({ character: expected.character });
          }
        }
      },
    );

    it('counts the index from the start of the whole input', () => {
      const decoder = new CrockfordBase32Decoder();
      decoder.update('ABC-');
      decoder.update('DE');
      const error = thrown(() => decoder.update('F!'));
      expect(error).toBeInstanceOf(InvalidCharacterError);
      expect(error).toMatchObject({ character: '!', index: 7 });
    });

    it('resets after an error', () => {
      const decoder = new CrockfordBase32Decoder({ strict: true });
      decoder.update('AB');
      expect(() => decoder.update('!')).toThrow(InvalidCharacterError);
      expect(decodeInChunks(decoder, ['ZW'])).toEqual(Buffer.from([0xff]));
      decoder.update('Z');
      expect(() => decoder.finish()).toThrow(NonCanonicalInputError);
      expect(decodeInChunks(decoder, ['ZW'])).toEqual(Buffer.from([0xff]));
    });

    it.each`
      description    | input
      ${'a Buffer'}  | ${Buffer.from('ZW')}
      ${'a number'}  | ${1}
      ${'undefined'} | ${undefined}
    `(
      'throws a TypeError for $description and resets',
      ({ input }: { input: unknown }) => {
        const decoder = new CrockfordBase32Decoder();
        decoder.update('A');
        expect(() => decoder.update(input as never)).toThrow(TypeError);
        expect(decodeInChunks(decoder, ['ZW'])).toEqual(Buffer.from([0xff]));
      },
    );

    it('rejects the ulid variant', () => {
      expect(
        () => new CrockfordBase32Decoder({ variant: 'ulid' } as never),
      ).toThrow('Incremental decoding is not supported with the ulid variant');
    });

    it('accepts the crockford variant', () => {
      const decoder = CrockfordBase32.createDecoder({ variant: 'crockford' });
      expect(decodeInChunks(decoder, ['ZW'])).toEqual(Buffer.from([0xff]));
    });
  });
});
