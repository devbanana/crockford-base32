import { CrockfordBase32, CrockfordBase32Error } from '../../src/index';
import {
  defaultState,
  fromHash,
  PlaygroundState,
  run,
  snippet,
  toHash,
} from './playground';

function state(overrides: Partial<PlaygroundState>): PlaygroundState {
  return { ...defaultState, ...overrides };
}

describe('defaultState', () => {
  it('encodes UTF-8 text with the Crockford variant and no options', () => {
    expect(defaultState).toEqual({
      mode: 'encode',
      variant: 'crockford',
      format: 'text',
      input: '',
      checksum: false,
      strict: false,
    });
  });
});

describe('run', () => {
  it('returns null for empty input in either mode', () => {
    expect(run(state({ mode: 'encode', input: '' }))).toBeNull();
    expect(run(state({ mode: 'decode', input: '' }))).toBeNull();
  });

  describe('encode', () => {
    it('encodes text as UTF-8 bytes', () => {
      expect(run(state({ input: 'Hello' }))).toEqual({
        ok: true,
        mode: 'encode',
        output: '91JPRV3F',
      });
      expect(run(state({ input: 'héllo' }))).toMatchObject({
        ok: true,
        output: 'D31TJV3CDW',
      });
    });

    it('keeps whitespace in text input', () => {
      expect(run(state({ input: ' ' }))).toMatchObject({
        ok: true,
        output: '40',
      });
    });

    it('encodes hex input as bytes, preserving leading zeros', () => {
      expect(run(state({ format: 'hex', input: '0000a9' }))).toMatchObject({
        ok: true,
        output: '000AJ',
      });
    });

    it('accepts hex with an 0x prefix, mixed case, and whitespace', () => {
      expect(
        run(state({ format: 'hex', input: ' 0x48 65 6C\n6c 6F ' })),
      ).toMatchObject({ ok: true, output: '91JPRV3F' });
    });

    it('rejects hex with an odd number of digits', () => {
      expect(run(state({ format: 'hex', input: 'abc' }))).toEqual({
        ok: false,
        name: null,
        message: expect.stringMatching(/even/i) as string,
      });
    });

    it('rejects non-hex characters in hex input', () => {
      expect(run(state({ format: 'hex', input: 'zz' }))).toEqual({
        ok: false,
        name: null,
        message: expect.stringMatching(/hex/i) as string,
      });
    });

    it('treats a hex input that is only a prefix or whitespace as empty', () => {
      expect(run(state({ format: 'hex', input: '0x' }))).toBeNull();
      expect(run(state({ format: 'hex', input: '   ' }))).toBeNull();
    });

    it('encodes a decimal integer', () => {
      expect(run(state({ format: 'number', input: '1234' }))).toMatchObject({
        ok: true,
        output: '0K90',
      });
      expect(run(state({ format: 'number', input: '0' }))).toMatchObject({
        ok: true,
        output: '00',
      });
    });

    it('encodes integers beyond Number.MAX_SAFE_INTEGER exactly', () => {
      expect(
        run(state({ format: 'number', input: '310939249775' })),
      ).toMatchObject({ ok: true, output: '91JPRV3F' });
      expect(
        run(state({ format: 'number', input: '18446744073709551616' })),
      ).toMatchObject({ ok: true, output: '040000000000000' });
    });

    it('trims whitespace around a number', () => {
      expect(run(state({ format: 'number', input: ' 1234 ' }))).toMatchObject({
        ok: true,
        output: '0K90',
      });
    });

    it('rejects numbers that are negative, fractional, or not decimal', () => {
      for (const input of ['-1', '1.5', '1e3', '0x10', '12a', '+-1']) {
        expect(run(state({ format: 'number', input }))).toEqual({
          ok: false,
          name: null,
          message: expect.stringMatching(/integer/i) as string,
        });
      }
    });

    it('treats a whitespace-only number as empty', () => {
      expect(run(state({ format: 'number', input: '  ' }))).toBeNull();
    });

    it('appends a check symbol when checksum is on', () => {
      expect(run(state({ input: 'Hello', checksum: true }))).toMatchObject({
        ok: true,
        output: '91JPRV3FG',
      });
    });

    it('uses the ULID variant', () => {
      expect(
        run(state({ variant: 'ulid', format: 'number', input: '1234' })),
      ).toMatchObject({ ok: true, output: '016J' });
    });

    it('ignores checksum and strict with the ULID variant', () => {
      expect(
        run(
          state({
            variant: 'ulid',
            format: 'number',
            input: '1234',
            checksum: true,
            strict: true,
          }),
        ),
      ).toMatchObject({ ok: true, output: '016J' });
    });
  });

  describe('decode', () => {
    const decode = (overrides: Partial<PlaygroundState>) =>
      run(state({ mode: 'decode', ...overrides }));

    it('returns hex, UTF-8 text, and the decimal number', () => {
      expect(decode({ input: '91JPRV3F' })).toEqual({
        ok: true,
        mode: 'decode',
        hex: '48656C6C6F',
        text: 'Hello',
        number: '310939249775',
        byteLength: 5,
        canonical: null,
      });
    });

    it('returns null text when the bytes are not valid UTF-8', () => {
      expect(decode({ input: 'ZZZG' })).toMatchObject({
        ok: true,
        hex: 'FFFF',
        text: null,
      });
    });

    it('returns null text when the bytes contain control characters', () => {
      expect(decode({ input: '00' })).toMatchObject({
        ok: true,
        hex: '00',
        text: null,
        number: '0',
      });
    });

    it('allows tab, newline, and carriage return in text', () => {
      // "a\tb\nc\r" in Crockford Base32
      expect(decode({ input: 'C44P42K31M' })).toMatchObject({
        ok: true,
        text: 'a\tb\nc\r',
      });
    });

    it('reports the canonical form only when it differs from the input', () => {
      expect(decode({ input: '91jprv3f' })).toMatchObject({
        ok: true,
        canonical: '91JPRV3F',
      });
      expect(decode({ input: 'ZZZH' })).toMatchObject({
        ok: true,
        canonical: 'ZZZH0',
      });
    });

    it('includes the check symbol in the canonical form', () => {
      expect(decode({ input: '91jprv3fg', checksum: true })).toMatchObject({
        ok: true,
        text: 'Hello',
        canonical: '91JPRV3FG',
      });
    });

    it('never reports a canonical form for the ULID variant', () => {
      expect(decode({ input: 'zz', variant: 'ulid' })).toMatchObject({
        ok: true,
        hex: '03FF',
        canonical: null,
      });
    });

    it('ignores checksum and strict with the ULID variant', () => {
      expect(
        decode({
          input: '016J',
          variant: 'ulid',
          checksum: true,
          strict: true,
        }),
      ).toMatchObject({ ok: true, number: '1234' });
    });

    it('reports invalid characters with a highlight range', () => {
      expect(decode({ input: '91-JU' })).toEqual({
        ok: false,
        name: 'InvalidCharacterError',
        message: 'Invalid base 32 character found in string: U',
        highlight: { start: 4, end: 5 },
      });
    });

    it('highlights astral characters whole', () => {
      expect(decode({ input: 'A😀B' })).toMatchObject({
        ok: false,
        name: 'InvalidCharacterError',
        highlight: { start: 1, end: 3 },
      });
    });

    it('does not trim decode input', () => {
      expect(decode({ input: ' 91' })).toMatchObject({
        ok: false,
        name: 'InvalidCharacterError',
        highlight: { start: 0, end: 1 },
      });
    });

    it('reports checksum mismatches', () => {
      expect(decode({ input: '91JPRV3F', checksum: true })).toEqual({
        ok: false,
        name: 'InvalidChecksumError',
        message: "Checksum mismatch: expected '1' but found 'F'",
      });
    });

    it('reports invalid check symbols', () => {
      expect(decode({ input: '91JPRV3F!', checksum: true })).toEqual({
        ok: false,
        name: 'InvalidCheckSymbolError',
        message: 'Invalid check symbol: !',
      });
    });

    it('rejects non-canonical input in strict mode', () => {
      expect(decode({ input: 'ZZZH', strict: true })).toEqual({
        ok: false,
        name: 'NonCanonicalInputError',
        message: 'Non-canonical input: padding bits are not zero',
      });
    });
  });
});

describe('URL hash state', () => {
  it('round-trips every field', () => {
    const states: PlaygroundState[] = [
      defaultState,
      {
        mode: 'decode',
        variant: 'ulid',
        format: 'hex',
        input: 'a&b=c #d%e😀',
        checksum: true,
        strict: true,
      },
      state({ format: 'number', input: '1234', checksum: true }),
    ];
    for (const s of states) {
      expect(fromHash(toHash(s))).toEqual(s);
    }
  });

  it('accepts the hash with or without a leading #', () => {
    const s = state({ mode: 'decode', input: '91JPRV3F' });
    const hash = toHash(s);
    expect(fromHash(hash.startsWith('#') ? hash : `#${hash}`)).toEqual(s);
    expect(fromHash(hash.replace(/^#/, ''))).toEqual(s);
  });

  it('returns the default state for an empty hash', () => {
    expect(fromHash('')).toEqual(defaultState);
    expect(fromHash('#')).toEqual(defaultState);
  });

  it('reads named query-string parameters, with flags set by 1', () => {
    expect(
      fromHash('#mode=decode&variant=ulid&format=hex&input=91%2BJ&checksum=1'),
    ).toEqual({
      mode: 'decode',
      variant: 'ulid',
      format: 'hex',
      input: '91+J',
      checksum: true,
      strict: false,
    });
    expect(fromHash('#strict=1')).toEqual(state({ strict: true }));
    expect(fromHash('#strict=yes&checksum=0')).toEqual(defaultState);
  });

  it('falls back to defaults for unknown or malformed values', () => {
    expect(fromHash('#mode=sideways&variant=rot13&format=octal')).toEqual(
      defaultState,
    );
  });
});

describe('snippet', () => {
  it.each<[string, Partial<PlaygroundState>, string]>([
    [
      'text as a UTF-8 Buffer',
      { input: 'Hello' },
      "CrockfordBase32.encode(Buffer.from('Hello'))",
    ],
    [
      'text made only of whitespace',
      { input: ' ' },
      "CrockfordBase32.encode(Buffer.from(' '))",
    ],
    [
      'the checksum option',
      { input: 'Hello', checksum: true },
      "CrockfordBase32.encode(Buffer.from('Hello'), { checksum: true })",
    ],
    [
      'the ULID variant',
      { input: 'Hello', variant: 'ulid' },
      "CrockfordBase32.encode(Buffer.from('Hello'), { variant: 'ulid' })",
    ],
    [
      'the ULID variant without the options it does not support',
      { input: 'Hello', variant: 'ulid', checksum: true, strict: true },
      "CrockfordBase32.encode(Buffer.from('Hello'), { variant: 'ulid' })",
    ],
    [
      'encoding without the strict option, which only decoding has',
      { input: 'Hello', strict: true },
      "CrockfordBase32.encode(Buffer.from('Hello'))",
    ],
    [
      'hex as a hex Buffer, tidied up',
      { format: 'hex', input: ' 0x48 65 6C\n6c 6F ' },
      "CrockfordBase32.encode(Buffer.from('48656C6C6F', 'hex'))",
    ],
    [
      'a safe integer as a number',
      { format: 'number', input: ' 9007199254740991 ' },
      'CrockfordBase32.encode(9007199254740991)',
    ],
    [
      'an integer with leading zeros as its value',
      { format: 'number', input: '007' },
      'CrockfordBase32.encode(7)',
    ],
    [
      'an integer beyond the safe range as a bigint',
      { format: 'number', input: '9007199254740992' },
      'CrockfordBase32.encode(9007199254740992n)',
    ],
    [
      'an integer with options',
      { format: 'number', input: '42', checksum: true },
      'CrockfordBase32.encode(42, { checksum: true })',
    ],
    [
      'decoding, with the input exactly as typed',
      { mode: 'decode', input: '91jp-RV3F' },
      "CrockfordBase32.decode('91jp-RV3F')",
    ],
    [
      'decoding with checksum and strict',
      { mode: 'decode', input: '91JPRV3FG', checksum: true, strict: true },
      "CrockfordBase32.decode('91JPRV3FG', { checksum: true, strict: true })",
    ],
    [
      'decoding with strict alone',
      { mode: 'decode', input: '91JPRV3F', strict: true },
      "CrockfordBase32.decode('91JPRV3F', { strict: true })",
    ],
    [
      'decoding with the ULID variant',
      {
        mode: 'decode',
        input: '91JPRV3F',
        variant: 'ulid',
        checksum: true,
        strict: true,
      },
      "CrockfordBase32.decode('91JPRV3F', { variant: 'ulid' })",
    ],
    [
      'decoding input that will throw',
      { mode: 'decode', input: 'not base32!' },
      "CrockfordBase32.decode('not base32!')",
    ],
    [
      'quotes and backslashes, escaped',
      { input: 'it\'s a \\ "test"' },
      "CrockfordBase32.encode(Buffer.from('it\\'s a \\\\ \"test\"'))",
    ],
    [
      'line breaks and tabs, escaped',
      { input: 'a\nb\r\tc' },
      "CrockfordBase32.encode(Buffer.from('a\\nb\\r\\tc'))",
    ],
  ])('shows %s', (_name, overrides, expected) => {
    expect(snippet(state(overrides))).toBe(expected);
  });

  it.each<[string, Partial<PlaygroundState>]>([
    ['empty text', { input: '' }],
    ['empty decode input', { mode: 'decode', input: '' }],
    ['hex that is only whitespace', { format: 'hex', input: ' ' }],
    ['invalid hex', { format: 'hex', input: 'abc' }],
    ['an invalid number', { format: 'number', input: '1.5' }],
  ])('returns null for %s', (_name, overrides) => {
    expect(snippet(state(overrides))).toBeNull();
  });

  // The snippet is only worth copying if running it gives what the page shows.
  describe('when run', () => {
    const evaluate = (code: string): unknown =>
      // eslint-disable-next-line @typescript-eslint/no-implied-eval, @typescript-eslint/no-unsafe-call
      new Function('CrockfordBase32', 'Buffer', `return ${code};`)(
        CrockfordBase32,
        Buffer,
      );

    const awkwardText = [
      'Hello',
      "it's",
      'back\\slash',
      '"double"',
      '`${template}`',
      'line\nbreak\r\n\ttab',
      `separators ${String.fromCharCode(0x2028)} and ${String.fromCharCode(
        0x2029,
      )}`,
      'null \u0000, escape \u001b, delete \u007f',
      'héllo 😀',
    ];
    const encodeOptions: Partial<PlaygroundState>[] = [
      {},
      { checksum: true },
      { variant: 'ulid' },
    ];

    it.each(awkwardText)('encodes %j to what the playground shows', input => {
      for (const options of encodeOptions) {
        const s = state({ input, ...options });
        const code = snippet(s);
        expect(code).not.toBeNull();
        // The snippet stays on one line, whatever the text holds.
        // eslint-disable-next-line no-control-regex
        expect(code).not.toMatch(/[\u0000-\u001f\u007f\u2028\u2029]/);
        expect(run(s)).toMatchObject({ output: evaluate(code as string) });
      }
    });

    it.each<Partial<PlaygroundState>>([
      { format: 'hex', input: '00 00 a9' },
      { format: 'number', input: '0' },
      { format: 'number', input: '310939249775', checksum: true },
      { format: 'number', input: '18446744073709551616', variant: 'ulid' },
    ])('encodes %j to what the playground shows', overrides => {
      const s = state(overrides);
      expect(run(s)).toMatchObject({
        output: evaluate(snippet(s) as string),
      });
    });

    it.each<Partial<PlaygroundState>>([
      { input: '91jp-RV3F' },
      { input: '91JPRV3FG', checksum: true, strict: true },
      { input: '01ARZ3NDEKTSV4RRFFQ69G5FAV', variant: 'ulid' },
      { input: "o'il" },
      { input: '85', strict: true },
    ])('decodes %j to what the playground shows, or throws', overrides => {
      const s = state({ mode: 'decode', ...overrides });
      const result = run(s);
      const code = snippet(s) as string;
      if (result?.ok && result.mode === 'decode') {
        expect((evaluate(code) as Buffer).toString('hex').toUpperCase()).toBe(
          result.hex,
        );
      } else {
        expect(() => evaluate(code)).toThrow(CrockfordBase32Error);
      }
    });
  });
});
