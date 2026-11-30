import {
  CrockfordBase32,
  CrockfordBase32Error,
  InvalidCharacterError,
  InvalidChecksumCharacterError,
  InvalidChecksumError,
  NonCanonicalInputError,
} from './index';
import { Buffer } from 'buffer';

describe('Base32Encoder', () => {
  describe('when encoding', () => {
    it('can encode a multiple of 5 bits', () => {
      expect(
        CrockfordBase32.encode(Buffer.from([0xa6, 0xe5, 0x63, 0x34, 0x5f])),
      ).toBe('MVJP6D2Z');
    });

    it('can encode a single byte', () => {
      expect(CrockfordBase32.encode(Buffer.from([0x74]))).toBe('EG');
    });

    it('can encode two bytes', () => {
      expect(CrockfordBase32.encode(Buffer.from([0x74, 0x74]))).toBe('EHT0');
    });

    it('can encode a large number', () => {
      expect(
        CrockfordBase32.encode(Buffer.from('593f8759e8431f5f', 'hex')),
      ).toBe('B4ZREPF88CFNY');
    });

    it('does not strip off leading zeros', () => {
      expect(CrockfordBase32.encode(Buffer.from([0, 0, 0xa9]))).toBe('000AJ');
    });

    it('can encode a number', () => {
      expect(CrockfordBase32.encode(388_864)).toBe('0QQG0');
    });

    it('can encode a bigint', () => {
      expect(
        CrockfordBase32.encode(10_336_657_440_695_546_835_250_649_691n),
      ).toBe('45K4GPNC1860BH2339DG');
    });

    it('cannot take a negative number', () => {
      expect(() => CrockfordBase32.encode(-323213)).toThrowError(
        'Input cannot be a negative number',
      );
    });

    it.each`
      label                       | input
      ${'above MAX_SAFE_INTEGER'} | ${Number.MAX_SAFE_INTEGER + 1}
      ${'fractional'}             | ${3.14}
      ${'NaN'}                    | ${Number.NaN}
      ${'Infinity'}               | ${Number.POSITIVE_INFINITY}
      ${'-Infinity'}              | ${Number.NEGATIVE_INFINITY}
    `('rejects $label number inputs', ({ input }: { input: number }) => {
      expect(() => CrockfordBase32.encode(input)).toThrowError(
        'Input must be a safe integer',
      );
    });

    it('cannot take a negative bigint', () => {
      expect(() => CrockfordBase32.encode(-21233n)).toThrowError(
        'Input cannot be a negative number',
      );
    });

    it('can encode a UUID into base 32', () => {
      expect(
        CrockfordBase32.encode(
          Buffer.from('017cb3b93bcb40b6147d7813c5ad2339', 'hex'),
        ),
      ).toBe('05YB7E9VSD0BC53XF09WBB9374');
    });

    it("doesn't modify the input buffer", () => {
      const buffer = Buffer.from('test');
      expect(CrockfordBase32.encode(buffer)).toBe('EHJQ6X0');
      expect(buffer.toString()).toBe('test');
    });
  });

  describe('when encoding the number zero', () => {
    it.each`
      label       | input
      ${'number'} | ${0}
      ${'bigint'} | ${0n}
    `(
      'encodes a zero $label as one zero byte',
      ({ input }: { input: number | bigint }) => {
        expect(CrockfordBase32.encode(input)).toBe('00');
        expect(CrockfordBase32.encode(input)).toBe(
          CrockfordBase32.encode(Buffer.from([0x00])),
        );
      },
    );

    it('still encodes an empty buffer as an empty string', () => {
      expect(CrockfordBase32.encode(Buffer.from([]))).toBe('');
    });

    it.each`
      label                  | roundTrip
      ${'lenient'}           | ${() => CrockfordBase32.decode(CrockfordBase32.encode(0), { asNumber: true })}
      ${'strict'}            | ${() => CrockfordBase32.decode(CrockfordBase32.encode(0), { asNumber: true, strict: true })}
      ${'ulid'}              | ${() => CrockfordBase32.decode(CrockfordBase32.encode(0, { variant: 'ulid' }), { asNumber: true, variant: 'ulid' })}
      ${'checksum'}          | ${() => CrockfordBase32.decode(CrockfordBase32.encode(0, { checksum: true }), { asNumber: true, checksum: true })}
      ${'strict + checksum'} | ${() => CrockfordBase32.decode(CrockfordBase32.encode(0, { checksum: true }), { asNumber: true, checksum: true, strict: true })}
    `(
      'round-trips zero through $label decoding',
      ({ roundTrip }: { roundTrip: () => bigint }) => {
        expect(roundTrip()).toBe(0n);
      },
    );

    it('produces a checksummed zero that verifies, including in strict mode', () => {
      const encoded = CrockfordBase32.encode(0, { checksum: true });
      expect(CrockfordBase32.verify(encoded)).toBe(true);
      expect(CrockfordBase32.verify(encoded, { strict: true })).toBe(true);
    });
  });

  describe('when encoding with a checksum', () => {
    it('appends a single check symbol', () => {
      // 0xff = 255, encoded as 'ZW'; 255 % 37 = 33 -> '~'
      expect(
        CrockfordBase32.encode(Buffer.from([0xff]), { checksum: true }),
      ).toBe('ZW~');
    });

    it('computes the checksum from the numeric value, not the encoded chars', () => {
      // 0xa6e563345f as a bigint mod 37 = 27, characters[27] = 'V'
      expect(
        CrockfordBase32.encode(Buffer.from([0xa6, 0xe5, 0x63, 0x34, 0x5f]), {
          checksum: true,
        }),
      ).toBe('MVJP6D2ZV');
    });

    it('can encode a number with checksum', () => {
      // 1 % 37 = 1 -> '1'; encode(1) is '04'
      expect(CrockfordBase32.encode(1, { checksum: true })).toBe('041');
    });

    it('can encode a bigint with checksum', () => {
      // 255n % 37 = 33 -> '~'; encode(255n) is 'ZW'
      expect(CrockfordBase32.encode(255n, { checksum: true })).toBe('ZW~');
    });

    it('appends a "0" check symbol when input is the number zero', () => {
      // encode(0) is '00'; 0 % 37 = 0 -> '0'
      expect(CrockfordBase32.encode(0, { checksum: true })).toBe('000');
    });

    it('produces a "0" check symbol for an empty buffer', () => {
      expect(CrockfordBase32.encode(Buffer.from([]), { checksum: true })).toBe(
        '0',
      );
    });

    it.each`
      byte    | char
      ${0x20} | ${'*'}
      ${0x21} | ${'~'}
      ${0x22} | ${'$'}
      ${0x23} | ${'='}
      ${0x24} | ${'U'}
    `(
      'can produce extended check character $char',
      ({ byte, char }: { byte: number; char: string }) => {
        const result = CrockfordBase32.encode(Buffer.from([byte]), {
          checksum: true,
        });
        expect(result.charAt(result.length - 1)).toBe(char);
      },
    );

    it('does not append a checksum when checksum option is false', () => {
      expect(
        CrockfordBase32.encode(Buffer.from([0xff]), { checksum: false }),
      ).toBe('ZW');
    });

    it('does not append a checksum when checksum option is omitted', () => {
      expect(
        CrockfordBase32.encode(Buffer.from([0xff]), { variant: 'crockford' }),
      ).toBe('ZW');
    });

    it("doesn't modify the input buffer", () => {
      // 'test' = 0x74 0x65 0x73 0x74; folded mod 37 = 27 -> 'V'
      const buffer = Buffer.from('test');
      expect(CrockfordBase32.encode(buffer, { checksum: true })).toBe(
        'EHJQ6X0V',
      );
      expect(buffer.toString()).toBe('test');
    });

    it.each([true, false])(
      'rejects checksum: %p with the ulid variant at runtime',
      value => {
        expect(() =>
          CrockfordBase32.encode(Buffer.from([0xff]), {
            variant: 'ulid',
            // @ts-expect-error - the type system should reject this combination
            checksum: value,
          }),
        ).toThrowError('Checksums are not supported with the ulid variant');
      },
    );

    it('rejects checksum: false with the ulid variant when encoding a number', () => {
      expect(() =>
        CrockfordBase32.encode(255, {
          variant: 'ulid',
          // @ts-expect-error - the type system should reject this combination
          checksum: false,
        }),
      ).toThrowError('Checksums are not supported with the ulid variant');
    });
  });

  describe('when encoding ULIDs', () => {
    it('can encode', () => {
      // Test that variant option is accepted and produces ULID-style output
      // ULID uses modulo-based encoding (right-to-left, padding left)
      // 0xFF = 255 in decimal
      // Crockford: 11111|11100 -> ZW (pads right)
      // ULID: 00111|11111 -> 7Z (pads left)
      expect(
        CrockfordBase32.encode(Buffer.from([0xff]), { variant: 'ulid' }),
      ).toBe('7Z');
    });

    it('can encode zero', () => {
      // 1-byte buffer: ceil(8/5) = 2 characters
      expect(
        CrockfordBase32.encode(Buffer.from([0x00]), { variant: 'ulid' }),
      ).toBe('00');
    });

    it('can encode an empty buffer', () => {
      expect(CrockfordBase32.encode(Buffer.from([]), { variant: 'ulid' })).toBe(
        '',
      );
    });

    it('can encode multiple zeros', () => {
      // 3-byte all-zero buffer: ceil(24/5) = 5 characters
      expect(
        CrockfordBase32.encode(Buffer.from([0x00, 0x00, 0x00]), {
          variant: 'ulid',
        }),
      ).toBe('00000');
    });

    it('can encode a number', () => {
      // 255 should encode to '7Z' like Buffer.from([0xff])
      expect(CrockfordBase32.encode(255, { variant: 'ulid' })).toBe('7Z');
    });

    it('can encode zero as a number', () => {
      // Numeric zero is one zero byte, like Buffer.from([0x00])
      expect(CrockfordBase32.encode(0, { variant: 'ulid' })).toBe('00');
    });

    it('can encode a bigint', () => {
      expect(CrockfordBase32.encode(255n, { variant: 'ulid' })).toBe('7Z');
    });

    it('can encode zero as a bigint', () => {
      expect(CrockfordBase32.encode(0n, { variant: 'ulid' })).toBe('00');
    });

    it('can encode a real ULID', () => {
      // The ULID from issue #4: 01FZD39998855SS2YG4XP4T14P
      expect(
        CrockfordBase32.encode(
          Buffer.from('017fda34a528414b9c8bd0276c4d0496', 'hex'),
          { variant: 'ulid' },
        ),
      ).toBe('01FZD39998855SS2YG4XP4T14P');
    });

    it('pads encoding for values with leading zeros - 16 bytes', () => {
      // 16-byte buffer starting with 0x00 should pad to 26 characters
      const result = CrockfordBase32.encode(
        Buffer.from('00ffffffffffffffffffffffffffffff', 'hex'),
        { variant: 'ulid' },
      );
      expect(result.length).toBe(26);
      expect(result[0]).toBe('0'); // Should have leading zero
    });

    it('pads encoding for values with multiple leading zeros - 16 bytes', () => {
      // 16-byte buffer with multiple leading zeros
      const result = CrockfordBase32.encode(
        Buffer.from('00000000000000000000000000000001', 'hex'),
        { variant: 'ulid' },
      );
      expect(result).toBe('00000000000000000000000001');
      expect(result.length).toBe(26);
    });

    it('pads encoding correctly for smaller buffers - 8 bytes', () => {
      // 8-byte buffer: ceil(64/5) = 13 characters
      const result = CrockfordBase32.encode(
        Buffer.from('00ffffffffffffff', 'hex'),
        { variant: 'ulid' },
      );
      expect(result.length).toBe(13);
      expect(result[0]).toBe('0'); // Should have leading zero
    });

    it('pads encoding correctly for smaller buffers - 10 bytes', () => {
      // 10-byte buffer: ceil(80/5) = 16 characters
      const result = CrockfordBase32.encode(
        Buffer.from('00ffffffffffffffffff', 'hex'),
        { variant: 'ulid' },
      );
      expect(result.length).toBe(16);
      expect(result[0]).toBe('0'); // Should have leading zero
    });

    it('pads encoding for all-zero buffer', () => {
      // 2-byte all-zero buffer: ceil(16/5) = 4 characters
      const result = CrockfordBase32.encode(Buffer.from([0x00, 0x00]), {
        variant: 'ulid',
      });
      expect(result).toBe('0000');
      expect(result.length).toBe(4);
    });

    it('pads encoding for 16-byte all-zero buffer', () => {
      // 16-byte all-zero buffer: ceil(128/5) = 26 characters
      const result = CrockfordBase32.encode(
        Buffer.from('00000000000000000000000000000000', 'hex'),
        { variant: 'ulid' },
      );
      expect(result).toBe('00000000000000000000000000');
      expect(result.length).toBe(26);
    });
  });

  describe('when encoding a Uint8Array', () => {
    it('can encode a multiple of 5 bits', () => {
      expect(
        CrockfordBase32.encode(new Uint8Array([0xa6, 0xe5, 0x63, 0x34, 0x5f])),
      ).toBe('MVJP6D2Z');
    });

    it('can encode a single byte', () => {
      expect(CrockfordBase32.encode(new Uint8Array([0x74]))).toBe('EG');
    });

    it('does not strip off leading zeros', () => {
      expect(CrockfordBase32.encode(new Uint8Array([0, 0, 0xa9]))).toBe(
        '000AJ',
      );
    });

    it('can encode an empty Uint8Array', () => {
      expect(CrockfordBase32.encode(new Uint8Array([]))).toBe('');
    });

    it('encodes the same as an equivalent Buffer', () => {
      const hex = '017cb3b93bcb40b6147d7813c5ad2339';
      const buffer = Buffer.from(hex, 'hex');
      const bytes = new Uint8Array(buffer);
      expect(CrockfordBase32.encode(bytes)).toBe(
        CrockfordBase32.encode(buffer),
      );
      expect(CrockfordBase32.encode(bytes)).toBe('05YB7E9VSD0BC53XF09WBB9374');
    });

    it('encodes only the bytes in view for a subarray', () => {
      // The view covers [0x74, 0x65, 0x73, 0x74] ('test') inside a larger
      // backing ArrayBuffer, so its byteOffset is non-zero.
      const backing = new Uint8Array([0xff, 0x74, 0x65, 0x73, 0x74, 0xff]);
      const view = backing.subarray(1, 5);
      expect(view.byteOffset).toBe(1);
      expect(CrockfordBase32.encode(view)).toBe('EHJQ6X0');
    });

    it("doesn't modify the input", () => {
      const bytes = new Uint8Array([0x74, 0x65, 0x73, 0x74]);
      expect(CrockfordBase32.encode(bytes)).toBe('EHJQ6X0');
      expect(Array.from(bytes)).toEqual([0x74, 0x65, 0x73, 0x74]);
    });

    it('can encode with a checksum', () => {
      // 'test' = 0x74 0x65 0x73 0x74; folded mod 37 = 27 -> 'V'
      expect(
        CrockfordBase32.encode(new Uint8Array([0x74, 0x65, 0x73, 0x74]), {
          checksum: true,
        }),
      ).toBe('EHJQ6X0V');
    });

    it('can encode with the ulid variant', () => {
      expect(
        CrockfordBase32.encode(new Uint8Array([0xff]), { variant: 'ulid' }),
      ).toBe('7Z');
    });

    it('can encode a real ULID with the ulid variant', () => {
      const bytes = new Uint8Array(
        Buffer.from('017fda34a528414b9c8bd0276c4d0496', 'hex'),
      );
      expect(CrockfordBase32.encode(bytes, { variant: 'ulid' })).toBe(
        '01FZD39998855SS2YG4XP4T14P',
      );
    });

    it('round-trips through decode', () => {
      const bytes = new Uint8Array([0x00, 0x12, 0x34, 0x56, 0x78, 0x9a]);
      const decoded = CrockfordBase32.decode(CrockfordBase32.encode(bytes));
      expect(Array.from(decoded)).toEqual(Array.from(bytes));
    });
  });

  describe('when decoding', () => {
    it('can decode a multiple of 5 bits', () => {
      expect(CrockfordBase32.decode('MVJP6D2Z').toString('hex')).toBe(
        'a6e563345f',
      );
    });

    it('can decode a single byte', () => {
      expect(CrockfordBase32.decode('EG').toString()).toBe('t');
    });

    it('can decode two bytes', () => {
      expect(CrockfordBase32.decode('EHT0').toString()).toBe('tt');
    });

    it('can decode a large number', () => {
      expect(CrockfordBase32.decode('B4ZREPF88CFNY').toString('hex')).toBe(
        '593f8759e8431f5f',
      );
    });

    it('keeps leading zeros when decoding', () => {
      expect(CrockfordBase32.decode('000AJ').toString('hex')).toBe('0000a9');
    });

    it.each`
      inputChar | translatedChar | input     | output
      ${'I'}    | ${'1'}         | ${'AIm0'} | ${'5068'}
      ${'i'}    | ${'1'}         | ${'Aim0'} | ${'5068'}
      ${'L'}    | ${'1'}         | ${'ALm0'} | ${'5068'}
      ${'l'}    | ${'1'}         | ${'Alm0'} | ${'5068'}
      ${'O'}    | ${'0'}         | ${'AOM0'} | ${'5028'}
      ${'o'}    | ${'0'}         | ${'AoM0'} | ${'5028'}
    `(
      'translates $inputChar to $translatedChar when decoding',
      ({ input, output }: { input: string; output: string }) => {
        expect(CrockfordBase32.decode(input).toString('hex')).toBe(output);
      },
    );

    it('can decode a ULID', () => {
      expect(
        CrockfordBase32.decode('05YB7E9VSD0BC53XF09WBB9374').toString('hex'),
      ).toBe('017cb3b93bcb40b6147d7813c5ad2339');
    });

    it('does not add up to a complete byte', () => {
      expect(CrockfordBase32.decode('A1M').toString('hex')).toBe('5068');
    });

    it('decodes a single zero character to a zero byte', () => {
      expect(CrockfordBase32.decode('0').toString('hex')).toBe('00');
    });

    it('decodes a single non-zero character to a padded byte', () => {
      expect(CrockfordBase32.decode('1').toString('hex')).toBe('08');
    });

    it('preserves non-zero trailing bits in non-canonical input', () => {
      expect(CrockfordBase32.decode('01').toString('hex')).toBe('0040');
    });

    it('decodes an all-zero non-canonical input without dropping the trailing zero byte', () => {
      // 3 chars * 5 bits = 15 bits: one byte from the inner loop plus 7 trailing
      // bits that should flush as a second zero byte. The previous check
      // (buffer > 0) skipped this flush because the bits happened to be zero.
      expect(CrockfordBase32.decode('000').toString('hex')).toBe('0000');
    });

    it('can return a number', () => {
      expect(CrockfordBase32.decode('81X0', { asNumber: true })).toBe(16_506n);
    });

    it('rejects any invalid base 32 character', () => {
      expect(() => CrockfordBase32.decode('T&ZQ')).toThrowError(
        'Invalid base 32 character found in string: &',
      );
    });

    it('ignores hyphens', () => {
      expect(CrockfordBase32.decode('EDQPTS-90EDT7-4TBECW').toString()).toBe(
        'some string',
      );
    });

    it('ignores multiple adjacent hyphens', () => {
      expect(CrockfordBase32.decode('EDQPTS--90EDT7---4TBECW').toString()).toBe(
        'some string',
      );
    });

    it('still accepts lowercase ASCII including i, l, and o', () => {
      expect(CrockfordBase32.decode('ilo').toString('hex')).toBe(
        CrockfordBase32.decode('110').toString('hex'),
      );
    });

    // These characters upper-case (via Unicode rules) into valid alphabet
    // characters, but are not ASCII and must not be accepted.
    it.each`
      character | description
      ${'ß'}    | ${'sharp s (upper-cases to SS)'}
      ${'ı'}    | ${'dotless i (upper-cases to I)'}
      ${'ſ'}    | ${'long s (upper-cases to S)'}
      ${'ﬀ'}    | ${'ff ligature (upper-cases to FF)'}
    `(
      'rejects non-ASCII $description and reports the original character',
      ({ character }: { character: string }) => {
        expect(() => CrockfordBase32.decode(`A${character}0`)).toThrow(
          `Invalid base 32 character found in string: ${character}`,
        );
      },
    );

    it('rejects a non-ASCII character when decoding as a number', () => {
      expect(() => CrockfordBase32.decode('ß', { asNumber: true })).toThrow(
        'Invalid base 32 character found in string: ß',
      );
    });
  });

  describe('when decoding with a checksum', () => {
    it('round-trips a single byte', () => {
      // 0xff encodes to 'ZW~' with checksum
      expect(
        CrockfordBase32.decode('ZW~', { checksum: true }).toString('hex'),
      ).toBe('ff');
    });

    it('decodes a multi-byte value with checksum', () => {
      expect(
        CrockfordBase32.decode('MVJP6D2ZV', { checksum: true }).toString('hex'),
      ).toBe('a6e563345f');
    });

    it('decodes a value with leading zeros', () => {
      // Buffer.from([0, 0, 0xa9]) -> '000AJ', checksum = 0xa9 % 37 = 21 -> 'N'
      expect(
        CrockfordBase32.decode('000AJN', { checksum: true }).toString('hex'),
      ).toBe('0000a9');
    });

    it('decodes "test" with checksum', () => {
      expect(
        CrockfordBase32.decode('EHJQ6X0V', { checksum: true }).toString(),
      ).toBe('test');
    });

    it('returns a number when asNumber is true', () => {
      expect(
        CrockfordBase32.decode('ZW~', { checksum: true, asNumber: true }),
      ).toBe(255n);
    });

    it('decodes "0" (empty data + zero checksum) to an empty buffer', () => {
      const result = CrockfordBase32.decode('0', { checksum: true });
      expect(result.length).toBe(0);
    });

    it('decodes "0" as 0n when asNumber is true', () => {
      expect(
        CrockfordBase32.decode('0', { checksum: true, asNumber: true }),
      ).toBe(0n);
    });

    it('strips hyphens before validating the checksum', () => {
      expect(
        CrockfordBase32.decode('EHJQ6X-0V', { checksum: true }).toString(),
      ).toBe('test');
    });

    it('accepts a lowercase check symbol', () => {
      // 0x24 encodes to '4GU'; lowercase 'u' should normalize to 'U'
      expect(
        CrockfordBase32.decode('4Gu', { checksum: true }).toString('hex'),
      ).toBe('24');
    });

    it.each`
      byte    | char
      ${0x20} | ${'*'}
      ${0x21} | ${'~'}
      ${0x22} | ${'$'}
      ${0x23} | ${'='}
      ${0x24} | ${'U'}
    `(
      'accepts extended check character $char',
      ({ byte, char }: { byte: number; char: string }) => {
        const encoded = CrockfordBase32.encode(Buffer.from([byte]), {
          checksum: true,
        });
        expect(encoded.endsWith(char)).toBe(true);
        const decoded = CrockfordBase32.decode(encoded, { checksum: true });
        expect(decoded.toString('hex')).toBe(
          byte.toString(16).padStart(2, '0'),
        );
      },
    );

    it('still applies I/L/O substitution to the data portion', () => {
      // 'AIm0' decodes to bytes [0x50, 0x68]; their checksum folds to 'C'
      expect(
        CrockfordBase32.decode('AIm0C', { checksum: true }).toString('hex'),
      ).toBe('5068');
    });

    it('throws InvalidChecksumCharacterError on empty input', () => {
      expect(() => CrockfordBase32.decode('', { checksum: true })).toThrow(
        InvalidChecksumCharacterError,
      );
    });

    it('throws InvalidChecksumCharacterError on invalid trailing character', () => {
      expect(() => CrockfordBase32.decode('ZW!', { checksum: true })).toThrow(
        InvalidChecksumCharacterError,
      );
    });

    it.each`
      input                  | reported    | description
      ${'ZW😀'}              | ${'😀'}     | ${'an astral character, reported whole'}
      ${'ZW\uD83D'}          | ${'\uD83D'} | ${'a lone high surrogate, reported as-is'}
      ${'ZW\uDE00'}          | ${'\uDE00'} | ${'a lone low surrogate, without the preceding character'}
      ${'😀\uDE00'}          | ${'\uDE00'} | ${'a lone low surrogate after an astral character'}
      ${'ZW\uD83D-\uDE00'}   | ${'\uDE00'} | ${'a lone low surrogate not joined across a hyphen'}
      ${'ZW\uD83D--\uDE00-'} | ${'\uDE00'} | ${'a lone low surrogate not joined across hyphens, before a trailing hyphen'}
    `(
      'in the check symbol position, reports $description',
      ({ input, reported }: { input: string; reported: string }) => {
        expect(() => CrockfordBase32.decode(input, { checksum: true })).toThrow(
          new InvalidChecksumCharacterError(
            `Invalid checksum character: ${reported}`,
          ),
        );
      },
    );

    it('auto-corrects I to 1 in the check symbol position', () => {
      // Buffer.from([1]) encodes to '04' with checksum '1'; typing 'I' for
      // '1' at the end should still validate after I->1 normalization.
      expect(
        CrockfordBase32.decode('04I', { checksum: true }).toString('hex'),
      ).toBe('01');
    });

    it('auto-corrects L to 1 in the check symbol position', () => {
      expect(
        CrockfordBase32.decode('04L', { checksum: true }).toString('hex'),
      ).toBe('01');
    });

    it('auto-corrects O to 0 in the check symbol position', () => {
      // Empty buffer encodes to '0' with checksum '0'; typing 'O' for '0'
      // at the end should still validate after O->0 normalization.
      expect(CrockfordBase32.decode('O', { checksum: true }).length).toBe(0);
    });

    it('throws InvalidChecksumError on a mismatched checksum', () => {
      // 0xff's correct checksum is '~'; '0' is wrong
      expect(() => CrockfordBase32.decode('ZW0', { checksum: true })).toThrow(
        InvalidChecksumError,
      );
    });

    it('rejects a non-ASCII character in the data portion', () => {
      // 'ſ' upper-cases to 'S'; '04' + check '1' would otherwise be valid
      expect(() => CrockfordBase32.decode('0ſ41', { checksum: true })).toThrow(
        'Invalid base 32 character found in string: ſ',
      );
    });

    it.each`
      character | description
      ${'ı'}    | ${'dotless i (upper-cases to I, then 1)'}
      ${'ß'}    | ${'sharp s (upper-cases to SS)'}
    `(
      'throws InvalidChecksumCharacterError for non-ASCII $description in the check position',
      ({ character }: { character: string }) => {
        expect(() =>
          CrockfordBase32.decode(`04${character}`, { checksum: true }),
        ).toThrow(InvalidChecksumCharacterError);
      },
    );

    it('rejects U in the data portion when checksum is enabled', () => {
      // The check symbol is the LAST char only; an earlier U is still invalid
      expect(() => CrockfordBase32.decode('UA0', { checksum: true })).toThrow(
        'Invalid base 32 character found in string: U',
      );
    });

    it('does not validate a checksum when option is omitted', () => {
      // Without checksum: true, '~' is just an invalid base32 character
      expect(() => CrockfordBase32.decode('ZW~')).toThrow(
        'Invalid base 32 character',
      );
    });

    it.each([true, false])(
      'rejects checksum: %p with the ulid variant at runtime',
      value => {
        expect(() =>
          // @ts-expect-error - the type system should reject this combination
          CrockfordBase32.decode('ZW~', {
            variant: 'ulid',
            checksum: value,
          }),
        ).toThrowError('Checksums are not supported with the ulid variant');
      },
    );

    it('rejects checksum: false with the ulid variant when decoding as a number', () => {
      expect(() =>
        // @ts-expect-error - the type system should reject this combination
        CrockfordBase32.decode('7Z', {
          variant: 'ulid',
          checksum: false,
          asNumber: true,
        }),
      ).toThrowError('Checksums are not supported with the ulid variant');
    });

    it('exports error classes that extend Error and have proper names', () => {
      const charErr = new InvalidChecksumCharacterError('msg');
      const sumErr = new InvalidChecksumError('msg');
      expect(charErr).toBeInstanceOf(Error);
      expect(sumErr).toBeInstanceOf(Error);
      expect(charErr.name).toBe('InvalidChecksumCharacterError');
      expect(sumErr.name).toBe('InvalidChecksumError');
    });
  });

  // Test vectors from draft-crockford-davis-base32-for-humans-01, Appendix B
  // (https://datatracker.ietf.org/doc/html/draft-crockford-davis-base32-for-humans-01).
  // They pin two conventions that are easy to "fix" by mistake:
  //   1. Padding bits go on the right (least-significant end).
  //   2. The check symbol is the ORIGINAL value mod 37, excluding padding bits,
  //      not the value of the padded symbols. E.g. 123456789 (32 bits, 3 pad
  //      bits) gets 123456789 % 37 = 36 -> 'U'; the padded-symbol convention
  //      would give (123456789 * 8) % 37 = 29 -> 'X'. Same reason 0xff is ZW~,
  //      not ZWN.
  describe('when using the Crockford/Davis draft test vectors', () => {
    it.each([
      ['f', 'CR'],
      ['fo', 'CSQG'],
      ['foo', 'CSQPY'],
      ['foob', 'CSQPYRG'],
      ['fooba', 'CSQPYRK1'],
      ['foobar', 'CSQPYRK1E8'],
      ['test', 'EHJQ6X0'],
    ])('encodes %p as %p', (input, expected) => {
      expect(CrockfordBase32.encode(Buffer.from(input))).toBe(expected);
      expect(CrockfordBase32.decode(expected).toString()).toBe(input);
    });

    it.each([
      ['foobar', 'CSQPYRK1E86'],
      ['test', 'EHJQ6X0V'],
    ])('encodes %p with a checksum as %p', (input, expected) => {
      expect(
        CrockfordBase32.encode(Buffer.from(input), { checksum: true }),
      ).toBe(expected);
      expect(
        CrockfordBase32.decode(expected, { checksum: true }).toString(),
      ).toBe(input);
    });

    it('encodes the integer 123456789 with an extended-alphabet checksum', () => {
      expect(CrockfordBase32.encode(123456789, { checksum: true })).toBe(
        '0XDWT58U',
      );
      expect(
        CrockfordBase32.decode('0XDWT58U', { checksum: true, asNumber: true }),
      ).toBe(123456789n);
    });

    it('decodes the normalization vectors', () => {
      expect(CrockfordBase32.decode('CSQPY-RK1E8').toString()).toBe('foobar');
      expect(CrockfordBase32.decode('csqpyrkle8').toString()).toBe('foobar');
      expect(CrockfordBase32.decode('csqpyrkie8').toString()).toBe('foobar');
      expect(CrockfordBase32.decode('ehjq6xo').toString()).toBe('test');
    });
  });

  describe('when decoding in strict mode', () => {
    // Strict mode accepts only strings the encoder could have produced: the
    // trailing padding bits must be zero, and at most 4 bits may be left
    // over (so data lengths of 1, 3, or 6 mod 8 characters are impossible).
    const strict = { strict: true } as const;

    describe('rejects non-canonical input', () => {
      it.each([
        ['ZZ', 'non-zero padding bits'],
        ['ZX', 'non-zero padding bits'],
        ['CSQPYRK1E9', 'non-zero padding bits'],
        ['0', 'a leftover character'],
        ['000', 'a leftover character'],
        ['000000', 'a leftover character'],
        ['000000000', 'a leftover character'],
        ['ZZZ', 'a leftover character'],
      ])('rejects %p (%s)', input => {
        expect(() => CrockfordBase32.decode(input, strict)).toThrowError(
          NonCanonicalInputError,
        );
      });

      it('rejects non-canonical input when decoding as a number', () => {
        expect(() =>
          CrockfordBase32.decode('ZZ', { strict: true, asNumber: true }),
        ).toThrowError(NonCanonicalInputError);
      });

      it('rejects non-canonical input that has a matching checksum', () => {
        // Leniently, 'ZZ' decodes to ff c0, whose check symbol is 'K'.
        expect(
          CrockfordBase32.decode('ZZK', { checksum: true }).toString('hex'),
        ).toBe('ffc0');
        expect(() =>
          CrockfordBase32.decode('ZZK', { checksum: true, strict: true }),
        ).toThrowError(NonCanonicalInputError);
      });

      it('rejects non-canonical input when the variant is crockford', () => {
        expect(() =>
          CrockfordBase32.decode('ZZ', { variant: 'crockford', strict: true }),
        ).toThrowError(NonCanonicalInputError);
      });
    });

    describe('accepts canonical input', () => {
      it.each([0x00, 0xff, 0xa5])(
        'round-trips every length from 0 to 10 bytes of 0x%s',
        fill => {
          for (let length = 0; length <= 10; length++) {
            const bytes = Buffer.alloc(length, fill);
            const encoded = CrockfordBase32.encode(bytes);
            expect(CrockfordBase32.decode(encoded, strict)).toEqual(bytes);
          }
        },
      );

      it('decodes canonical input to the same bytes as lenient mode', () => {
        expect(CrockfordBase32.decode('ZW', strict).toString('hex')).toBe('ff');
        expect(CrockfordBase32.decode('000AJ', strict).toString('hex')).toBe(
          '0000a9',
        );
        expect(CrockfordBase32.decode('CSQPYRK1E8', strict).toString()).toBe(
          'foobar',
        );
      });

      it('decodes an empty string to an empty buffer', () => {
        expect(CrockfordBase32.decode('', strict)).toEqual(Buffer.from([]));
      });

      it('decodes canonical input as a number', () => {
        expect(
          CrockfordBase32.decode('ZW', { strict: true, asNumber: true }),
        ).toBe(255n);
        expect(
          CrockfordBase32.decode(CrockfordBase32.encode(123456789n), {
            strict: true,
            asNumber: true,
          }),
        ).toBe(123456789n);
      });

      it('decodes canonical input with a checksum', () => {
        expect(
          CrockfordBase32.decode('ZW~', {
            checksum: true,
            strict: true,
          }).toString('hex'),
        ).toBe('ff');
        expect(
          CrockfordBase32.decode('0XDWT58U', {
            checksum: true,
            strict: true,
            asNumber: true,
          }),
        ).toBe(123456789n);
      });

      it('still applies case, hyphen, and I/L/O normalization', () => {
        expect(CrockfordBase32.decode('ehjq6x-o', strict).toString()).toBe(
          'test',
        );
        expect(CrockfordBase32.decode('csqpyrkle8', strict).toString()).toBe(
          'foobar',
        );
        expect(CrockfordBase32.decode('csqpyrkie8', strict).toString()).toBe(
          'foobar',
        );
      });
    });

    describe('still reports other errors', () => {
      it('rejects invalid characters', () => {
        expect(() => CrockfordBase32.decode('ZU', strict)).toThrowError(
          'Invalid base 32 character found in string: U',
        );
      });

      it('rejects a mismatched checksum on canonical input', () => {
        expect(() =>
          CrockfordBase32.decode('ZW0', { checksum: true, strict: true }),
        ).toThrowError(InvalidChecksumError);
      });
    });

    describe('when strict is false or omitted', () => {
      it.each([{}, { strict: false }])(
        'keeps the lenient behaviour with options %p',
        options => {
          expect(CrockfordBase32.decode('ZZ', options).toString('hex')).toBe(
            'ffc0',
          );
          expect(
            CrockfordBase32.decode('000000', options).toString('hex'),
          ).toBe('00000000');
          expect(
            CrockfordBase32.decode('ZZ', { ...options, asNumber: true }),
          ).toBe(65472n);
        },
      );
    });

    describe('with the ulid variant', () => {
      it.each([true, false])('rejects strict: %p at runtime', value => {
        expect(() =>
          // @ts-expect-error - the type system should reject this combination
          CrockfordBase32.decode('7Z', {
            variant: 'ulid',
            strict: value,
          }),
        ).toThrowError('Strict mode is not supported with the ulid variant');
      });
    });

    describe('the NonCanonicalInputError class', () => {
      it('is an Error with its own name', () => {
        const err = new NonCanonicalInputError('msg');
        expect(err).toBeInstanceOf(Error);
        expect(err.name).toBe('NonCanonicalInputError');
        expect(err.message).toBe('msg');
      });

      it('is distinct from the checksum errors', () => {
        let caught: unknown;
        try {
          CrockfordBase32.decode('ZZK', { checksum: true, strict: true });
        } catch (err) {
          caught = err;
        }
        expect(caught).toBeInstanceOf(NonCanonicalInputError);
        expect(caught).not.toBeInstanceOf(InvalidChecksumError);
        expect(caught).not.toBeInstanceOf(InvalidChecksumCharacterError);
      });
    });
  });

  describe('when verifying', () => {
    it('returns true for a valid checksummed string', () => {
      expect(CrockfordBase32.verify('ZW~')).toBe(true);
    });

    it('returns true for a multi-byte checksummed string', () => {
      expect(CrockfordBase32.verify('MVJP6D2ZV')).toBe(true);
    });

    it('returns true for a checksummed string with hyphens', () => {
      expect(CrockfordBase32.verify('EHJQ6X-0V')).toBe(true);
    });

    it('returns true for lowercase input', () => {
      expect(CrockfordBase32.verify('mvjp6d2zv')).toBe(true);
    });

    it.each`
      input    | description
      ${'04I'} | ${'I in check position'}
      ${'04L'} | ${'L in check position'}
      ${'O'}   | ${'O in check position'}
    `(
      'returns true with auto-corrected $description',
      ({ input }: { input: string }) => {
        expect(CrockfordBase32.verify(input)).toBe(true);
      },
    );

    it('returns true for "0" (empty data with zero checksum)', () => {
      expect(CrockfordBase32.verify('0')).toBe(true);
    });

    it('returns true for an encode round-trip', () => {
      const encoded = CrockfordBase32.encode(Buffer.from('test'), {
        checksum: true,
      });
      expect(CrockfordBase32.verify(encoded)).toBe(true);
    });

    it('returns false for empty input', () => {
      expect(CrockfordBase32.verify('')).toBe(false);
    });

    it('returns false for an invalid check character', () => {
      expect(CrockfordBase32.verify('ZW!')).toBe(false);
    });

    it('returns false for a mismatched checksum', () => {
      // 0xff's correct checksum is '~'; '0' is wrong
      expect(CrockfordBase32.verify('ZW0')).toBe(false);
    });

    it('returns false for an invalid base32 character in the data portion', () => {
      // U is not allowed in the data; 'X' at the end is a valid check char
      expect(CrockfordBase32.verify('UAX')).toBe(false);
    });

    it('returns false when a non-ASCII character stands in for the check symbol', () => {
      // '04I' verifies; dotless 'ı' upper-cases to 'I' but must not count
      expect(CrockfordBase32.verify('04ı')).toBe(false);
    });

    it('returns false for a "U" check symbol that does not match', () => {
      // 'U' = 36; for empty data, checksum is 0, so 'U' alone is a mismatch
      expect(CrockfordBase32.verify('U')).toBe(false);
    });

    it('does not throw for non-string input', () => {
      // verify is a yes/no contract — even programmer-error calls return false
      expect(() =>
        CrockfordBase32.verify(null as unknown as string),
      ).not.toThrow();
      expect(CrockfordBase32.verify(null as unknown as string)).toBe(false);
    });

    describe('in strict mode', () => {
      // 'ZZK' is 'ZZ' (leniently ff c0) plus that value's check symbol.
      it('returns true for non-canonical input when strict is omitted or false', () => {
        expect(CrockfordBase32.verify('ZZK')).toBe(true);
        expect(CrockfordBase32.verify('ZZK', {})).toBe(true);
        expect(CrockfordBase32.verify('ZZK', { strict: false })).toBe(true);
      });

      it('returns false for non-canonical input', () => {
        expect(CrockfordBase32.verify('ZZK', { strict: true })).toBe(false);
      });

      it('returns false for input with an impossible length', () => {
        // '000000' leniently decodes to four zero bytes, whose check symbol
        // is '0'.
        expect(CrockfordBase32.verify('0000000')).toBe(true);
        expect(CrockfordBase32.verify('0000000', { strict: true })).toBe(false);
      });

      it('returns true for canonical input', () => {
        expect(CrockfordBase32.verify('ZW~', { strict: true })).toBe(true);
        expect(CrockfordBase32.verify('0XDWT58U', { strict: true })).toBe(true);
        expect(CrockfordBase32.verify('ehjq6x-0v', { strict: true })).toBe(
          true,
        );
      });

      it('returns true for "0" (empty data is canonical)', () => {
        expect(CrockfordBase32.verify('0', { strict: true })).toBe(true);
      });

      it('still returns false for other failures', () => {
        expect(CrockfordBase32.verify('ZW0', { strict: true })).toBe(false);
        expect(CrockfordBase32.verify('', { strict: true })).toBe(false);
        expect(CrockfordBase32.verify('UAX', { strict: true })).toBe(false);
      });
    });
  });

  describe('when decoding ULIDs', () => {
    it('can decode', () => {
      // Test round-trip: encoding should decode back correctly
      // '7Z' should decode back to Buffer.from([0xff])
      const result = CrockfordBase32.decode('7Z', { variant: 'ulid' });
      expect(result.toString('hex')).toBe('ff');
    });

    it('can decode zero', () => {
      const result = CrockfordBase32.decode('0', { variant: 'ulid' });
      expect(result.toString('hex')).toBe('00');
    });

    it('can decode an empty string', () => {
      const result = CrockfordBase32.decode('', { variant: 'ulid' });
      expect(result.length).toBe(0);
      expect(result.toString('hex')).toBe('');
    });

    it('rejects a non-ASCII character that upper-cases into the alphabet', () => {
      expect(() => CrockfordBase32.decode('0ı', { variant: 'ulid' })).toThrow(
        'Invalid base 32 character found in string: ı',
      );
    });

    it('can decode as number', () => {
      const result = CrockfordBase32.decode('7Z', {
        variant: 'ulid',
        asNumber: true,
      });
      expect(result).toBe(255n);
    });

    it('can decode an empty string as a number', () => {
      const result = CrockfordBase32.decode('', {
        variant: 'ulid',
        asNumber: true,
      });
      expect(result).toBe(0n);
    });

    it('rejects invalid base 32 character', () => {
      expect(() => {
        CrockfordBase32.decode('Z$Z', { variant: 'ulid' });
      }).toThrow('Invalid base 32 character found in string: $');
    });

    it('can decode a real ULID', () => {
      // The ULID from issue #4: 01FZD39998855SS2YG4XP4T14P
      expect(
        CrockfordBase32.decode('01FZD39998855SS2YG4XP4T14P', {
          variant: 'ulid',
        }).toString('hex'),
      ).toBe('017fda34a528414b9c8bd0276c4d0496');
    });

    it('translates I to 1', () => {
      expect(
        CrockfordBase32.decode('7I', { variant: 'ulid' }).toString('hex'),
      ).toBe('e1');
    });

    it('translates L to 1', () => {
      expect(
        CrockfordBase32.decode('7L', { variant: 'ulid' }).toString('hex'),
      ).toBe('e1');
    });

    it('translates O to 0', () => {
      expect(
        CrockfordBase32.decode('7O', { variant: 'ulid' }).toString('hex'),
      ).toBe('e0');
    });

    it('ignores hyphens', () => {
      expect(
        CrockfordBase32.decode('01FZD399-98855SS2-YG4XP4T14P', {
          variant: 'ulid',
        }).toString('hex'),
      ).toBe('017fda34a528414b9c8bd0276c4d0496');
    });

    it('can decode all-zero string - 4 characters', () => {
      // 4 zeros: floor(4*5/8) = floor(2.5) = 2 bytes
      const result = CrockfordBase32.decode('0000', { variant: 'ulid' });
      expect(result.toString('hex')).toBe('0000');
    });

    it('can decode all-zero string - 26 characters', () => {
      // 26 zeros: floor(26*5/8) = floor(16.25) = 16 bytes
      const result = CrockfordBase32.decode('00000000000000000000000000', {
        variant: 'ulid',
      });
      expect(result.toString('hex')).toBe('00000000000000000000000000000000');
    });

    it('can decode max value (all 0xFF)', () => {
      // Maximum 16-byte value: all FFs
      const maxEncoded = CrockfordBase32.encode(
        Buffer.from('ffffffffffffffffffffffffffffffff', 'hex'),
        { variant: 'ulid' },
      );
      const decoded = CrockfordBase32.decode(maxEncoded, { variant: 'ulid' });
      expect(decoded.toString('hex')).toBe('ffffffffffffffffffffffffffffffff');
    });
  });

  describe('when round-tripping ULIDs', () => {
    it('can round-trip with leading zeros', () => {
      const original = Buffer.from('007fda34a528414b9c8bd0276c4d0496', 'hex');
      const encoded = CrockfordBase32.encode(original, { variant: 'ulid' });
      const decoded = CrockfordBase32.decode(encoded, { variant: 'ulid' });
      expect(decoded.toString('hex')).toBe('007fda34a528414b9c8bd0276c4d0496');
    });

    it('can round-trip with many leading zeros', () => {
      const original = Buffer.from('00000000000000001234567890abcdef', 'hex');
      const encoded = CrockfordBase32.encode(original, { variant: 'ulid' });
      const decoded = CrockfordBase32.decode(encoded, { variant: 'ulid' });
      expect(decoded.toString('hex')).toBe('00000000000000001234567890abcdef');
    });

    it('can round-trip all-zero buffer', () => {
      const original = Buffer.from([0x00, 0x00]);
      const encoded = CrockfordBase32.encode(original, { variant: 'ulid' });
      const decoded = CrockfordBase32.decode(encoded, { variant: 'ulid' });
      expect(decoded.toString('hex')).toBe('0000');
    });

    it('can round-trip an empty buffer', () => {
      const original = Buffer.from([]);
      const encoded = CrockfordBase32.encode(original, { variant: 'ulid' });
      const decoded = CrockfordBase32.decode(encoded, { variant: 'ulid' });
      expect(encoded).toBe('');
      expect(decoded.length).toBe(0);
    });

    it('can round-trip 16-byte all-zero buffer', () => {
      // All-zero 16-byte buffer (like a zeroed ULID)
      const original = Buffer.from('00000000000000000000000000000000', 'hex');
      const encoded = CrockfordBase32.encode(original, { variant: 'ulid' });
      const decoded = CrockfordBase32.decode(encoded, { variant: 'ulid' });
      expect(decoded.toString('hex')).toBe('00000000000000000000000000000000');
    });

    it('can round-trip a number', () => {
      const original = 123_456_789n;
      const encoded = CrockfordBase32.encode(original, { variant: 'ulid' });
      const decoded = CrockfordBase32.decode(encoded, {
        variant: 'ulid',
        asNumber: true,
      });
      expect(decoded).toBe(original);
    });

    it('can round-trip a bigint', () => {
      const original = 10_336_657_440_695_546_835_250_649_691n;
      const encoded = CrockfordBase32.encode(original, { variant: 'ulid' });
      const decoded = CrockfordBase32.decode(encoded, {
        variant: 'ulid',
        asNumber: true,
      });
      expect(decoded).toBe(original);
    });

    it('can round-trip max value (all 0xFF)', () => {
      const original = Buffer.from('ffffffffffffffffffffffffffffffff', 'hex');
      const encoded = CrockfordBase32.encode(original, { variant: 'ulid' });
      const decoded = CrockfordBase32.decode(encoded, { variant: 'ulid' });
      expect(decoded.toString('hex')).toBe('ffffffffffffffffffffffffffffffff');
    });
  });

  describe('error types', () => {
    function thrownBy(fn: () => unknown): unknown {
      try {
        fn();
      } catch (error) {
        return error;
      }
      throw new Error('Expected function to throw');
    }

    describe('InvalidCharacterError', () => {
      it.each`
        input                | options                                | character   | index | description
        ${'T&ZQ'}            | ${undefined}                           | ${'&'}      | ${1}  | ${'default decode'}
        ${'T&ZQ'}            | ${{ asNumber: true }}                  | ${'&'}      | ${1}  | ${'decode as number'}
        ${'Z&W~'}            | ${{ checksum: true }}                  | ${'&'}      | ${1}  | ${'body of a checksummed string'}
        ${'T&ZQ'}            | ${{ strict: true }}                    | ${'&'}      | ${1}  | ${'strict decode'}
        ${'Z$Z'}             | ${{ variant: 'ulid' }}                 | ${'$'}      | ${1}  | ${'ulid variant'}
        ${'Z$Z'}             | ${{ variant: 'ulid', asNumber: true }} | ${'$'}      | ${1}  | ${'ulid variant as number'}
        ${'&'}               | ${undefined}                           | ${'&'}      | ${0}  | ${'first character'}
        ${'ABC&'}            | ${undefined}                           | ${'&'}      | ${3}  | ${'last character'}
        ${'AB&C$'}           | ${undefined}                           | ${'&'}      | ${2}  | ${'first of several invalid characters'}
        ${'AB-C&'}           | ${undefined}                           | ${'&'}      | ${4}  | ${'after a hyphen (index into original input)'}
        ${'A--B-&'}          | ${{ variant: 'ulid' }}                 | ${'&'}      | ${5}  | ${'after hyphens in the ulid variant'}
        ${'ilo&'}            | ${undefined}                           | ${'&'}      | ${3}  | ${'after lowercase and translated letters'}
        ${'zu'}              | ${undefined}                           | ${'u'}      | ${1}  | ${'lowercase invalid letter (reported as typed)'}
        ${'zu'}              | ${{ variant: 'ulid' }}                 | ${'u'}      | ${1}  | ${'lowercase invalid letter in the ulid variant'}
        ${'Aß0'}             | ${undefined}                           | ${'ß'}      | ${1}  | ${'non-ASCII character that case-folds into the alphabet'}
        ${'0ı'}              | ${{ variant: 'ulid' }}                 | ${'ı'}      | ${1}  | ${'non-ASCII character in the ulid variant'}
        ${'A😀0'}            | ${undefined}                           | ${'😀'}     | ${1}  | ${'astral character (reported whole)'}
        ${'😀'}              | ${{ variant: 'ulid' }}                 | ${'😀'}     | ${0}  | ${'astral character in the ulid variant'}
        ${'Z\uD83D-\uDE00W'} | ${undefined}                           | ${'\uD83D'} | ${1}  | ${'lone high surrogate not joined across a hyphen'}
        ${'Z\uD83D-\uDE00W'} | ${{ variant: 'ulid' }}                 | ${'\uD83D'} | ${1}  | ${'lone high surrogate not joined across a hyphen in the ulid variant'}
        ${'Z\uD83D-\uDE00W'} | ${{ checksum: true }}                  | ${'\uD83D'} | ${1}  | ${'lone high surrogate not joined across a hyphen in a checksummed body'}
        ${'A😀&'}            | ${undefined}                           | ${'😀'}     | ${1}  | ${'astral character before another invalid character'}
      `(
        'is thrown with character and index for $description',
        ({
          input,
          options,
          character,
          index,
        }: {
          input: string;
          options: Parameters<typeof CrockfordBase32.decode>[1];
          character: string;
          index: number;
        }) => {
          const error = thrownBy(() =>
            CrockfordBase32.decode(input, options),
          ) as InvalidCharacterError;

          expect(error).toBeInstanceOf(InvalidCharacterError);
          expect(error).toBeInstanceOf(CrockfordBase32Error);
          expect(error).toBeInstanceOf(Error);
          expect(error.character).toBe(character);
          expect(error.index).toBe(index);
          expect(error.message).toBe(
            `Invalid base 32 character found in string: ${character}`,
          );
        },
      );

      it('reports an index that locates the character in the original input', () => {
        const input = 'ab-c😀-d&';
        const error = thrownBy(() =>
          CrockfordBase32.decode(input),
        ) as InvalidCharacterError;

        expect(input.slice(error.index).startsWith(error.character)).toBe(true);
      });

      it('has a descriptive name', () => {
        const error = thrownBy(() => CrockfordBase32.decode('T&ZQ'));
        expect((error as Error).name).toBe('InvalidCharacterError');
      });

      it('has a stack trace', () => {
        const error = thrownBy(() => CrockfordBase32.decode('T&ZQ'));
        expect(typeof (error as Error).stack).toBe('string');
      });

      it('is not thrown for an invalid checksum character', () => {
        const error = thrownBy(() =>
          CrockfordBase32.decode('ZW!', { checksum: true }),
        );
        expect(error).toBeInstanceOf(InvalidChecksumCharacterError);
        expect(error).not.toBeInstanceOf(InvalidCharacterError);
      });

      it('does not make verify throw', () => {
        expect(CrockfordBase32.verify('T&ZQ')).toBe(false);
      });
    });

    describe('InvalidChecksumCharacterError', () => {
      it.each`
        input                | character   | description
        ${'ZW!'}             | ${'!'}      | ${'an ASCII character'}
        ${'ZW-!'}            | ${'!'}      | ${'a character after a hyphen'}
        ${'ZW😀'}            | ${'😀'}     | ${'an astral character, reported whole'}
        ${'ZW\uD83D'}        | ${'\uD83D'} | ${'a lone high surrogate'}
        ${'ZW\uDE00'}        | ${'\uDE00'} | ${'a lone low surrogate'}
        ${'ZW\uD83D-\uDE00'} | ${'\uDE00'} | ${'a lone low surrogate not joined across a hyphen'}
        ${'!'}               | ${'!'}      | ${'input that is only the check character'}
      `(
        'exposes the rejected check character for $description',
        ({ input, character }: { input: string; character: string }) => {
          const error = thrownBy(() =>
            CrockfordBase32.decode(input, { checksum: true }),
          ) as InvalidChecksumCharacterError;

          expect(error).toBeInstanceOf(InvalidChecksumCharacterError);
          expect(error.character).toBe(character);
          expect(error.message).toBe(
            `Invalid checksum character: ${character}`,
          );
        },
      );

      it('exposes the check character when decoding as a number', () => {
        const error = thrownBy(() =>
          CrockfordBase32.decode('ZW!', { checksum: true, asNumber: true }),
        ) as InvalidChecksumCharacterError;
        expect(error.character).toBe('!');
      });

      it('exposes the check character in strict mode', () => {
        const error = thrownBy(() =>
          CrockfordBase32.decode('ZW!', { checksum: true, strict: true }),
        ) as InvalidChecksumCharacterError;
        expect(error.character).toBe('!');
      });

      it('has a null character for empty input', () => {
        const error = thrownBy(() =>
          CrockfordBase32.decode('', { checksum: true }),
        ) as InvalidChecksumCharacterError;

        expect(error).toBeInstanceOf(InvalidChecksumCharacterError);
        expect(error.character).toBeNull();
        expect(error.message).toBe('Cannot validate checksum: input is empty');
      });

      it('has a null character for input that is only hyphens', () => {
        const error = thrownBy(() =>
          CrockfordBase32.decode('---', { checksum: true }),
        ) as InvalidChecksumCharacterError;
        expect(error.character).toBeNull();
      });

      it('has a descriptive name', () => {
        const error = thrownBy(() =>
          CrockfordBase32.decode('ZW!', { checksum: true }),
        );
        expect((error as Error).name).toBe('InvalidChecksumCharacterError');
      });
    });

    describe('CrockfordBase32Error', () => {
      it.each`
        description                     | run                                                        | errorClass
        ${'invalid character'}          | ${() => CrockfordBase32.decode('T&ZQ')}                    | ${InvalidCharacterError}
        ${'invalid checksum character'} | ${() => CrockfordBase32.decode('ZW!', { checksum: true })} | ${InvalidChecksumCharacterError}
        ${'empty checksummed input'}    | ${() => CrockfordBase32.decode('', { checksum: true })}    | ${InvalidChecksumCharacterError}
        ${'checksum mismatch'}          | ${() => CrockfordBase32.decode('ZW0', { checksum: true })} | ${InvalidChecksumError}
        ${'non-canonical input'}        | ${() => CrockfordBase32.decode('ZZ', { strict: true })}    | ${NonCanonicalInputError}
      `(
        'is the base class of the $description error',
        ({
          run,
          errorClass,
        }: {
          run: () => unknown;
          errorClass: new (...args: never[]) => Error;
        }) => {
          const error = thrownBy(run);
          expect(error).toBeInstanceOf(errorClass);
          expect(error).toBeInstanceOf(CrockfordBase32Error);
          expect(error).toBeInstanceOf(Error);
        },
      );

      it.each`
        description                         | run
        ${'checksum with the ulid variant'} | ${() => CrockfordBase32.decode('ZZ', { variant: 'ulid', checksum: true } as never)}
        ${'strict with the ulid variant'}   | ${() => CrockfordBase32.decode('ZZ', { variant: 'ulid', strict: true } as never)}
        ${'encoding a negative number'}     | ${() => CrockfordBase32.encode(-1)}
        ${'encoding a negative bigint'}     | ${() => CrockfordBase32.encode(-1n)}
        ${'encoding an unsafe integer'}     | ${() => CrockfordBase32.encode(2 ** 53)}
      `(
        'is not used for API misuse: $description',
        ({ run }: { run: () => unknown }) => {
          const error = thrownBy(run);
          expect(error).toBeInstanceOf(Error);
          expect(error).not.toBeInstanceOf(CrockfordBase32Error);
        },
      );
    });
  });
});
