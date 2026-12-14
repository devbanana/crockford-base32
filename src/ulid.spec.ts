import { CrockfordBase32 } from './index';
import { Buffer } from 'buffer';
import { performance } from 'perf_hooks';
import { repeatBlock } from './test-helpers';

const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/**
 * The ULID variant treats its input as one big-endian number, written with
 * just enough symbols (encode) or bytes (decode) for the input's length.
 * This reference does exactly that with bigint arithmetic. It is slow, so the
 * tests only use it on small inputs, as an oracle for the real implementation.
 */
function referenceEncode(input: Buffer): string {
  if (input.length === 0) {
    return '';
  }

  let value = 0n;
  for (const byte of input) {
    value = (value << 8n) | BigInt(byte);
  }

  let output = '';
  while (value > 0n) {
    output = alphabet.charAt(Number(value % 32n)) + output;
    value /= 32n;
  }

  return output.padStart(Math.ceil((input.length * 8) / 5), '0');
}

function referenceDecode(input: string): Buffer {
  if (input.length === 0) {
    return Buffer.alloc(0);
  }

  let value = 0n;
  for (const symbol of input) {
    value = value * 32n + BigInt(alphabet.indexOf(symbol));
  }

  const bytes: number[] = [];
  for (let temp = value; temp > 0n; temp >>= 8n) {
    bytes.unshift(Number(temp & 0xffn));
  }
  if (bytes.length === 0) {
    bytes.push(0);
  }
  while (bytes.length < Math.floor((input.length * 5) / 8)) {
    bytes.unshift(0);
  }

  return Buffer.from(bytes);
}

function toBigInt(bytes: Buffer): bigint {
  return bytes.length === 0 ? 0n : BigInt(`0x${bytes.toString('hex')}`);
}

/** Small seeded PRNG (mulberry32), so failures are reproducible. */
function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Random bytes, biased toward 0x00 and 0xff to exercise padding edges. */
function randomBytes(random: () => number, length: number): Buffer {
  const bytes = Buffer.alloc(length);
  for (let index = 0; index < length; index++) {
    const roll = random();
    bytes[index] =
      roll < 0.25 ? 0x00 : roll < 0.4 ? 0xff : Math.floor(random() * 256);
  }
  return bytes;
}

/** Random symbols, biased toward '0' and 'Z' to exercise padding edges. */
function randomSymbols(random: () => number, length: number): string {
  let output = '';
  for (let index = 0; index < length; index++) {
    const roll = random();
    output +=
      roll < 0.25
        ? '0'
        : roll < 0.4
        ? 'Z'
        : alphabet.charAt(Math.floor(random() * 32));
  }
  return output;
}

function timed<T>(run: () => T): { result: T; ms: number } {
  const start = performance.now();
  const result = run();
  return { result, ms: performance.now() - start };
}

const ulid = { variant: 'ulid' } as const;
const ulidAsNumber = { variant: 'ulid', asNumber: true } as const;

describe('ULID variant', () => {
  describe('edge cases', () => {
    it.each`
      input         | hex
      ${'0'}        | ${'00'}
      ${'1'}        | ${'01'}
      ${'Z'}        | ${'1f'}
      ${'00'}       | ${'00'}
      ${'0Z'}       | ${'1f'}
      ${'ZZ'}       | ${'03ff'}
      ${'Z0'}       | ${'03e0'}
      ${'10'}       | ${'20'}
      ${'000'}      | ${'00'}
      ${'00Z'}      | ${'1f'}
      ${'ZZZ'}      | ${'7fff'}
      ${'0000'}     | ${'0000'}
      ${'00000'}    | ${'000000'}
      ${'0000Z'}    | ${'00001f'}
      ${'ZZZZZ'}    | ${'01ffffff'}
      ${'7ZZZZ'}    | ${'7fffff'}
      ${'8ZZZZ'}    | ${'8fffff'}
      ${'ZZZZZZZZ'} | ${'ffffffffff'}
      ${'0000000Z'} | ${'000000001f'}
    `(
      'decodes $input to $hex',
      ({ input, hex }: { input: string; hex: string }) => {
        expect(CrockfordBase32.decode(input, ulid).toString('hex')).toBe(hex);
      },
    );

    it('keeps non-zero bits in the left padding as an extra leading byte', () => {
      expect(CrockfordBase32.decode('ZZ', ulid).toString('hex')).toBe('03ff');
    });

    it('decodes a single 0 to one zero byte', () => {
      expect(CrockfordBase32.decode('0', ulid).toString('hex')).toBe('00');
    });

    it.each([1, 2, 3, 4, 5, 8, 13, 26, 27, 100])(
      'pads %i zero symbols to floor(n * 5 / 8) bytes, but at least one',
      (count: number) => {
        const decoded = CrockfordBase32.decode('0'.repeat(count), ulid);
        expect(decoded.length).toBe(Math.max(1, Math.floor((count * 5) / 8)));
        expect(decoded.every(byte => byte === 0)).toBe(true);
      },
    );

    it.each`
      input    | value
      ${''}    | ${0n}
      ${'0'}   | ${0n}
      ${'000'} | ${0n}
      ${'Z'}   | ${31n}
      ${'ZZ'}  | ${1023n}
      ${'0ZZ'} | ${1023n}
    `(
      'decodes $input as the number $value',
      ({ input, value }: { input: string; value: bigint }) => {
        expect(CrockfordBase32.decode(input, ulidAsNumber)).toBe(value);
      },
    );

    it.each`
      hex             | encoded
      ${''}           | ${''}
      ${'00'}         | ${'00'}
      ${'01'}         | ${'01'}
      ${'ff'}         | ${'7Z'}
      ${'0000'}       | ${'0000'}
      ${'ffff'}       | ${'1ZZZ'}
      ${'0001'}       | ${'0001'}
      ${'ffffff'}     | ${'FZZZZ'}
      ${'ffffffff'}   | ${'3ZZZZZZ'}
      ${'ffffffffff'} | ${'ZZZZZZZZ'}
      ${'0000000001'} | ${'00000001'}
    `(
      'encodes 0x$hex to "$encoded"',
      ({ hex, encoded }: { hex: string; encoded: string }) => {
        expect(CrockfordBase32.encode(Buffer.from(hex, 'hex'), ulid)).toBe(
          encoded,
        );
      },
    );
  });

  describe('compared with the bigint reference', () => {
    it('encodes every 1- and 2-byte input the same way', () => {
      for (let first = 0; first < 256; first++) {
        const one = Buffer.from([first]);
        expect(CrockfordBase32.encode(one, ulid)).toBe(referenceEncode(one));
        for (let second = 0; second < 256; second++) {
          const two = Buffer.from([first, second]);
          expect(CrockfordBase32.encode(two, ulid)).toBe(referenceEncode(two));
        }
      }
    });

    it('decodes every 1- and 2-symbol input the same way', () => {
      for (const first of alphabet) {
        expect(CrockfordBase32.decode(first, ulid).toString('hex')).toBe(
          referenceDecode(first).toString('hex'),
        );
        for (const second of alphabet) {
          const input = first + second;
          expect(CrockfordBase32.decode(input, ulid).toString('hex')).toBe(
            referenceDecode(input).toString('hex'),
          );
        }
      }
    });

    it('encodes random inputs of every small length the same way', () => {
      const random = createRandom(18);
      for (let length = 0; length <= 64; length++) {
        for (let run = 0; run < 40; run++) {
          const bytes = randomBytes(random, length);
          expect(CrockfordBase32.encode(bytes, ulid)).toBe(
            referenceEncode(bytes),
          );
        }
      }
    });

    it('decodes random inputs of every small length the same way', () => {
      const random = createRandom(81);
      for (let length = 0; length <= 100; length++) {
        for (let run = 0; run < 40; run++) {
          const input = randomSymbols(random, length);
          const expected = referenceDecode(input);
          expect(CrockfordBase32.decode(input, ulid).toString('hex')).toBe(
            expected.toString('hex'),
          );
          expect(CrockfordBase32.decode(input, ulidAsNumber)).toBe(
            toBigInt(expected),
          );
        }
      }
    });

    it('round-trips random inputs of every small length', () => {
      const random = createRandom(1818);
      for (let length = 0; length <= 64; length++) {
        for (let run = 0; run < 20; run++) {
          const bytes = randomBytes(random, length);
          const encoded = CrockfordBase32.encode(bytes, ulid);
          expect(CrockfordBase32.decode(encoded, ulid).toString('hex')).toBe(
            bytes.toString('hex'),
          );
        }
      }
    });
  });

  describe('with large input', () => {
    const mebibyte = 1024 * 1024;

    it('round-trips 1 MiB in linear time', () => {
      // A quadratic implementation takes hours at this size; a linear one
      // takes well under a second. The limit leaves room for slow machines
      // and coverage instrumentation.
      const limitMs = 5000;
      // A random 1 KiB block doubled 10 times, so the expected number is
      // built without parsing a long hex string (quadratic before Node 18).
      const { bytes, value } = repeatBlock(
        randomBytes(createRandom(1), 1024),
        10,
      );

      const run = timed(() => {
        const encoded = CrockfordBase32.encode(bytes, ulid);
        return {
          encoded,
          decoded: CrockfordBase32.decode(encoded, ulid),
          value: CrockfordBase32.decode(encoded, ulidAsNumber),
        };
      });

      expect(run.ms).toBeLessThan(limitMs);
      expect(run.result.encoded.length).toBe(Math.ceil((mebibyte * 8) / 5));
      expect(run.result.decoded.equals(bytes)).toBe(true);
      expect(run.result.value).toBe(value);
    });

    it('matches the crockford variant when no padding is needed', () => {
      // With a multiple of 5 bytes (8 symbols) there are no padding bits, so
      // both variants hold exactly the same bits.
      const bytes = randomBytes(createRandom(2), mebibyte - (mebibyte % 5));

      const encoded = CrockfordBase32.encode(bytes, ulid);
      expect(encoded).toBe(CrockfordBase32.encode(bytes));
      expect(CrockfordBase32.decode(encoded, ulid).equals(bytes)).toBe(true);
    });

    it('keeps non-zero left padding as a leading byte on large input', () => {
      // 1 + 8k symbols: 5 bits of left padding, all set, ahead of 5k bytes.
      const body = randomSymbols(createRandom(3), 8 * 200 * 1024);
      const decoded = CrockfordBase32.decode('Z' + body, ulid);

      expect(decoded.length).toBe(200 * 1024 * 5 + 1);
      expect(decoded[0]).toBe(0x1f);
      expect(decoded.subarray(1).equals(CrockfordBase32.decode(body))).toBe(
        true,
      );
    });
  });
});
