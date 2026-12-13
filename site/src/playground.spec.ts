import { CrockfordBase32, CrockfordBase32Error } from '../../src/index';
import {
  characterCount,
  convertFile,
  convertInput,
  defaultState,
  downloadName,
  errorExcerpt,
  fromHash,
  PlaygroundState,
  run,
  snippet,
  sourceText,
  switchFormat,
  switchMode,
  whitespaceName,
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
      source: 'text',
      input: '',
      file: null,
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

describe('file input', () => {
  const MB = 1024 * 1024;
  const file = (bytes: number[] | Uint8Array, name = 'photo.jpg') => ({
    name,
    bytes: bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes),
  });

  it('encodes the file bytes exactly as hex input would', () => {
    for (const options of [
      {},
      { checksum: true },
      { variant: 'ulid' as const },
    ]) {
      expect(
        run(
          state({ format: 'file', file: file([0, 0, 0xa9, 0xff]), ...options }),
        ),
      ).toEqual(run(state({ format: 'hex', input: '0000A9FF', ...options })));
    }
  });

  it('encodes a file holding text to the same output as the text', () => {
    expect(
      run(state({ format: 'file', file: file(Buffer.from('Hello')) })),
    ).toEqual({ ok: true, mode: 'encode', output: '91JPRV3F' });
  });

  it('ignores the text input while the file format is chosen', () => {
    expect(
      run(state({ format: 'file', input: 'zz', file: file([0x48]) })),
    ).toEqual(run(state({ format: 'hex', input: '48' })));
  });

  it('returns null until a file is chosen', () => {
    expect(run(state({ format: 'file', file: null }))).toBeNull();
  });

  it.each([false, true])(
    'round-trips a zero-byte file with checksum %s',
    checksum => {
      const original = state({ format: 'file', file: file([]), checksum });
      const encoded = run(original);
      expect(encoded).toEqual({
        ok: true,
        mode: 'encode',
        output: checksum ? '0' : '',
      });
      const next = switchMode(original, encoded);
      const decoded = run(next);
      expect(decoded).toMatchObject({
        ok: true,
        mode: 'decode',
        byteLength: 0,
        hex: '',
      });
      expect(switchMode(next, decoded).file).toEqual(original.file);
      expect(snippet(next)).toContain('fs.readFileSync');
    },
  );

  it('ignores a file while another format is chosen', () => {
    expect(
      run(state({ format: 'text', input: 'Hello', file: file([0xff]) })),
    ).toEqual(run(state({ format: 'text', input: 'Hello' })));
  });

  it('accepts a file of exactly 10 MiB', () => {
    const result = run(
      state({ format: 'file', file: file(new Uint8Array(10 * MB)) }),
    );
    expect(result).toMatchObject({ ok: true, mode: 'encode' });
  });

  it('refuses a file over 10 MiB without encoding it', () => {
    expect(
      run(state({ format: 'file', file: file(new Uint8Array(10 * MB + 1)) })),
    ).toEqual({
      ok: false,
      name: null,
      message: expect.stringMatching(/10 MiB/) as string,
    });
  });

  it('never mutates the file bytes', () => {
    const bytes = Uint8Array.from([1, 2, 3]);
    run(state({ format: 'file', file: file(bytes), checksum: true }));
    expect(Array.from(bytes)).toEqual([1, 2, 3]);
  });
});

describe('decoding large input', () => {
  // A decimal integer for kilobytes of data is unreadable, and converting it
  // takes time that grows faster than the input.
  it('gives the integer for up to 1024 bytes', () => {
    const encoded = CrockfordBase32.encode(Buffer.alloc(1024, 0xab));
    const result = run(state({ mode: 'decode', input: encoded }));
    expect(result).toMatchObject({ ok: true, byteLength: 1024 });
    expect(result?.ok && result.mode === 'decode' && result.number).toBe(
      BigInt(`0x${'ab'.repeat(1024)}`).toString(),
    );
  });

  it('leaves the integer out above 1024 bytes', () => {
    const encoded = CrockfordBase32.encode(Buffer.alloc(1025, 0xab));
    expect(run(state({ mode: 'decode', input: encoded }))).toMatchObject({
      ok: true,
      byteLength: 1025,
      hex: 'AB'.repeat(1025),
      number: null,
    });
  });
});

describe('downloadName', () => {
  it('names encoded output after the file it came from', () => {
    expect(
      downloadName(
        state({
          format: 'file',
          file: { name: 'photo.jpg', bytes: Uint8Array.from([1]) },
        }),
      ),
    ).toBe('photo.jpg.b32.txt');
  });

  it('names other encoded output generically', () => {
    expect(downloadName(state({ input: 'Hello' }))).toBe('encoded.txt');
    expect(downloadName(state({ format: 'hex', input: '48' }))).toBe(
      'encoded.txt',
    );
  });

  it('ignores a file kept while another format is chosen', () => {
    expect(
      downloadName(
        state({
          format: 'text',
          input: 'Hi',
          file: { name: 'photo.jpg', bytes: Uint8Array.from([1]) },
        }),
      ),
    ).toBe('encoded.txt');
  });

  it('names decoded bytes as binary', () => {
    expect(downloadName(state({ mode: 'decode', input: '91JPRV3F' }))).toBe(
      'decoded.bin',
    );
  });
});

describe('convertInput', () => {
  type Format = PlaygroundState['format'];

  describe('converts when the encoded output would stay the same', () => {
    it.each<[Format, string, Format, string]>([
      ['text', 'Hello', 'hex', '48 65 6C 6C 6F'],
      ['text', 'Hello', 'number', '310939249775'],
      ['hex', '48 65 6C 6C 6F', 'text', 'Hello'],
      ['hex', '48656c6c6f', 'number', '310939249775'],
      ['number', '310939249775', 'hex', '48 65 6C 6C 6F'],
      ['number', '310939249775', 'text', 'Hello'],
      ['text', 'é', 'hex', 'C3 A9'],
      ['text', '😀', 'hex', 'F0 9F 98 80'],
      ['hex', 'F0 9F 98 80', 'text', '😀'],
      ['text', 'a\tb\nc', 'hex', '61 09 62 0A 63'],
      ['hex', '61 09 62 0A 63', 'text', 'a\tb\nc'],
      ['number', '255', 'hex', 'FF'],
      ['number', '256', 'hex', '01 00'],
      ['number', '0', 'hex', '00'],
      ['hex', '00', 'number', '0'],
      ['hex', '01 00', 'number', '256'],
    ])('%s %j → %s %j', (from, input, to, expected) => {
      expect(convertInput(input, from, to)).toBe(expected);
    });

    it('tidies the source before converting', () => {
      expect(convertInput(' 0x48 65\n6C ', 'hex', 'text')).toBe('Hel');
      expect(convertInput(' 0x48 65\n6C ', 'hex', 'number')).toBe('4744556');
      expect(convertInput(' 42 ', 'number', 'hex')).toBe('2A');
      expect(convertInput('007', 'number', 'hex')).toBe('07');
    });
  });

  describe('clears when it cannot show the same bytes', () => {
    it.each<[string, string, Format, Format]>([
      ['hex that is not UTF-8', 'FF FF', 'hex', 'text'],
      ['hex with control characters', '00', 'hex', 'text'],
      ['hex with a carriage return', '61 0D 62', 'hex', 'text'],
      ['numbers whose bytes are not printable', '1', 'number', 'text'],
      ['hex with a leading zero byte', '00 00 A9', 'hex', 'number'],
      ['text with a leading zero byte', '\u0000a', 'text', 'number'],
      ['invalid hex', 'abc', 'hex', 'text'],
      ['non-hex characters', 'zz', 'hex', 'number'],
      ['an invalid number', '-5', 'number', 'hex'],
      ['a number with a decimal point', '1.5', 'number', 'text'],
    ])('%s', (_, input, from, to) => {
      expect(convertInput(input, from, to)).toBe('');
    });
  });

  it('converts to an integer only up to 1 KB, like decoding', () => {
    const hex = (n: number) => 'AB'.repeat(n);
    expect(convertInput(hex(1024), 'hex', 'number')).toBe(
      BigInt(`0x${hex(1024)}`).toString(),
    );
    expect(convertInput(hex(1025), 'hex', 'number')).toBe('');
    expect(convertInput('a'.repeat(1025), 'text', 'number')).toBe('');
  });

  it('round-trips text that keeps a byte order mark', () => {
    expect(convertInput('﻿hi', 'text', 'hex')).toBe('EF BB BF 68 69');
    expect(convertInput('EF BB BF 68 69', 'hex', 'text')).toBe('﻿hi');
  });

  it('returns empty input as empty', () => {
    expect(convertInput('', 'text', 'hex')).toBe('');
    expect(convertInput('   ', 'hex', 'number')).toBe('');
    expect(convertInput('0x', 'hex', 'text')).toBe('');
  });

  it('leaves the input untouched when the format does not change', () => {
    expect(convertInput(' 0x48 65 ', 'hex', 'hex')).toBe(' 0x48 65 ');
    expect(convertInput('abc', 'hex', 'hex')).toBe('abc');
    expect(convertInput(' Hi ', 'text', 'text')).toBe(' Hi ');
  });

  it.each<[Format, string, Format]>([
    ['text', 'Hello, world', 'hex'],
    ['text', 'Hello, world', 'number'],
    ['hex', '00 00 A9', 'text'],
    ['hex', 'C3 A9 0A', 'text'],
    ['number', '18446744073709551616', 'hex'],
    ['number', '12345', 'text'],
  ])('never changes the encoded output (%s %j → %s)', (from, input, to) => {
    const converted = convertInput(input, from, to);
    if (converted === '') return;
    for (const variant of ['crockford', 'ulid'] as const) {
      expect(run(state({ variant, format: to, input: converted }))).toEqual(
        run(state({ variant, format: from, input })),
      );
    }
  });
});

describe('convertFile', () => {
  const KB = 1024;
  const bytes = (values: number[]) => Uint8Array.from(values);

  it('converts to spaced, uppercase hex', () => {
    expect(convertFile(bytes([0, 0xa9, 0xff]), 'hex')).toBe('00 A9 FF');
  });

  it('converts printable UTF-8 to text', () => {
    expect(convertFile(Buffer.from('Hello'), 'text')).toBe('Hello');
    expect(convertFile(Buffer.from('héllo 😀\ta\nb'), 'text')).toBe(
      'héllo 😀\ta\nb',
    );
  });

  it('converts to the decimal integer', () => {
    expect(convertFile(Buffer.from('Hello'), 'number')).toBe('310939249775');
    expect(convertFile(bytes([0]), 'number')).toBe('0');
    expect(convertFile(bytes([1, 0]), 'number')).toBe('256');
  });

  describe('clears when the format cannot show the same bytes', () => {
    it.each<[string, number[], PlaygroundState['format']]>([
      ['invalid UTF-8 as text', [0xff, 0xfe], 'text'],
      ['control characters as text', [0x61, 0x00], 'text'],
      ['a carriage return as text', [0x61, 0x0d, 0x62], 'text'],
      ['a leading zero byte as an integer', [0, 0xa9], 'number'],
    ])('%s', (_, values, to) => {
      expect(convertFile(bytes(values), to)).toBe('');
    });
  });

  it('converts an empty file to empty input', () => {
    for (const to of ['text', 'hex', 'number'] as const) {
      expect(convertFile(new Uint8Array(0), to)).toBe('');
    }
  });

  it('converts to hex up to 100 KB', () => {
    const atLimit = convertFile(new Uint8Array(100 * KB).fill(0xab), 'hex');
    expect(atLimit).toBe(
      Array(100 * KB)
        .fill('AB')
        .join(' '),
    );
    expect(convertFile(new Uint8Array(100 * KB + 1), 'hex')).toBe('');
  });

  it('converts to text up to 100 KB', () => {
    expect(convertFile(Buffer.alloc(100 * KB, 'a'), 'text')).toBe(
      'a'.repeat(100 * KB),
    );
    expect(convertFile(Buffer.alloc(100 * KB + 1, 'a'), 'text')).toBe('');
  });

  it('converts to an integer up to 1 KB', () => {
    expect(convertFile(new Uint8Array(KB).fill(0xab), 'number')).toBe(
      BigInt(`0x${'ab'.repeat(KB)}`).toString(),
    );
    expect(convertFile(new Uint8Array(KB + 1).fill(0xab), 'number')).toBe('');
  });

  it('leaves the file bytes untouched', () => {
    const file = bytes([0x48, 0x69]);
    for (const to of ['text', 'hex', 'number'] as const) convertFile(file, to);
    expect(Array.from(file)).toEqual([0x48, 0x69]);
  });

  it.each<[number[], PlaygroundState['format']]>([
    [[0x48, 0x65, 0x6c, 0x6c, 0x6f], 'text'],
    [[0, 0, 0xa9], 'hex'],
    [[0x01, 0x00, 0xff], 'number'],
    [[0xc3, 0xa9, 0x0a], 'text'],
  ])('never changes the encoded output (%j → %s)', (values, to) => {
    const converted = convertFile(bytes(values), to);
    expect(converted).not.toBe('');
    for (const variant of ['crockford', 'ulid'] as const) {
      expect(run(state({ variant, format: to, input: converted }))).toEqual(
        run(
          state({
            variant,
            format: 'file',
            file: { name: 'a.bin', bytes: bytes(values) },
          }),
        ),
      );
    }
  });
});

describe('characterCount', () => {
  it('counts Unicode code points for the decoded text preview', () => {
    expect(characterCount('A😀é\r\n')).toBe(5);
    expect(characterCount('')).toBe(0);
  });
});

describe('errorExcerpt', () => {
  const at = (start: number, end = start + 1) => ({ start, end });

  it('shows short input whole, with the 1-based position', () => {
    expect(errorExcerpt('abcUdef', at(3))).toEqual({
      before: 'abc',
      mark: 'U',
      after: 'def',
      position: 4,
    });
  });

  it('keeps 20 characters on each side, marking cuts with an ellipsis', () => {
    const input = `${'A'.repeat(100)}U${'B'.repeat(100)}`;
    expect(errorExcerpt(input, at(100))).toEqual({
      before: `…${'A'.repeat(20)}`,
      mark: 'U',
      after: `${'B'.repeat(20)}…`,
      position: 101,
    });
  });

  it('does not mark a cut that did not happen', () => {
    expect(errorExcerpt(`U${'B'.repeat(100)}`, at(0))).toEqual({
      before: '',
      mark: 'U',
      after: `${'B'.repeat(20)}…`,
      position: 1,
    });
    expect(errorExcerpt(`${'A'.repeat(20)}U${'B'.repeat(20)}`, at(20))).toEqual(
      {
        before: 'A'.repeat(20),
        mark: 'U',
        after: 'B'.repeat(20),
        position: 21,
      },
    );
  });

  it('counts and cuts by whole characters, never splitting a surrogate pair', () => {
    const input = `${'😀'.repeat(30)}U${'😀'.repeat(30)}`;
    expect(errorExcerpt(input, at(60))).toEqual({
      before: `…${'😀'.repeat(20)}`,
      mark: 'U',
      after: `${'😀'.repeat(20)}…`,
      position: 31,
    });
  });

  it('marks a character made of two code units whole', () => {
    expect(errorExcerpt('ab😀cd', at(2, 4))).toEqual({
      before: 'ab',
      mark: '😀',
      after: 'cd',
      position: 3,
    });
  });

  it('marks a CRLF line break whole when its CR is highlighted', () => {
    expect(errorExcerpt('91JP\r\nRV3F', at(4))).toEqual({
      before: '91JP',
      mark: '\r\n',
      after: 'RV3F',
      position: 5,
    });
    expect(errorExcerpt('91JP\rRV3F', at(4))).toMatchObject({
      mark: '\r',
      after: 'RV3F',
    });
  });

  it('fits what run() reports for invalid decode input', () => {
    const input = `${'0'.repeat(50)}-U`;
    const result = run(state({ mode: 'decode', input }));
    expect(result).toMatchObject({ ok: false });
    if (result === null || result.ok || !result.highlight) {
      throw new Error('Expected a highlighted error');
    }
    expect(errorExcerpt(input, result.highlight)).toEqual({
      before: `…${'0'.repeat(19)}-`,
      mark: 'U',
      after: '',
      position: 52,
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
        source: 'text',
        input: 'a&b=c #d%e😀',
        file: null,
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
      source: 'text',
      input: '91+J',
      file: null,
      checksum: true,
      strict: false,
    });
    expect(fromHash('#strict=1')).toEqual(state({ strict: true }));
    expect(fromHash('#strict=yes&checksum=0')).toEqual(defaultState);
  });

  it('records the file format but never the file', () => {
    const s = state({
      format: 'file',
      input: 'typed earlier',
      file: { name: 'photo.jpg', bytes: Uint8Array.from([1, 2, 3]) },
      checksum: true,
    });
    const hash = toHash(s);
    expect(hash).not.toMatch(/photo|typed/);
    expect(fromHash(hash)).toEqual(
      state({ format: 'file', input: '', file: null, checksum: true }),
    );
  });

  it('keeps decode input while the hidden encode format is File', () => {
    // Switching from encoding a file to decode leaves File chosen, out of sight.
    const s = state({ mode: 'decode', format: 'file', input: '91JP-RV3F' });
    expect(fromHash(toHash(s))).toEqual(s);
  });

  it('never restores a file from the hash', () => {
    expect(fromHash('#format=file&file=photo.jpg&input=abc')).toEqual(
      state({ format: 'file', input: '', file: null }),
    );
  });

  it('falls back to defaults for unknown or malformed values', () => {
    expect(fromHash('#mode=sideways&variant=rot13&format=octal')).toEqual(
      defaultState,
    );
  });

  describe('past 8192 characters', () => {
    // Settings that come after the input in the hash, to show they survive.
    const settings: Partial<PlaygroundState> = {
      mode: 'decode',
      checksum: true,
      strict: true,
    };
    const base = toHash(state({ ...settings, input: '' })).length;

    it('keeps input that makes a hash of exactly 8192 characters', () => {
      const s = state({ ...settings, input: '0'.repeat(8192 - base) });
      expect(toHash(s).replace(/^#/, '')).toHaveLength(8192);
      expect(fromHash(toHash(s))).toEqual(s);
    });

    it('records only the settings when the input would go past it', () => {
      const s = state({ ...settings, input: '0'.repeat(8193 - base) });
      expect(toHash(s).length).toBe(base);
      expect(fromHash(toHash(s))).toEqual(state({ ...settings, input: '' }));
    });

    it('counts the input as percent-encoded, not as typed', () => {
      // Each é is 6 characters in the hash: %C3%A9.
      const s = state({ input: 'é'.repeat(2000) });
      expect(s.input.length).toBeLessThan(8192);
      expect(fromHash(toHash(s))).toEqual(state({ input: '' }));
    });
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

  describe('for a file', () => {
    const photo = { name: 'photo.jpg', bytes: Uint8Array.from([0x48]) };

    it.each<[string, Partial<PlaygroundState>, string]>([
      ['plainly', {}, "CrockfordBase32.encode(fs.readFileSync('photo.jpg'))"],
      [
        'with the checksum option',
        { checksum: true },
        "CrockfordBase32.encode(fs.readFileSync('photo.jpg'), { checksum: true })",
      ],
      [
        'with the ULID variant',
        { variant: 'ulid' },
        "CrockfordBase32.encode(fs.readFileSync('photo.jpg'), { variant: 'ulid' })",
      ],
      [
        'quoting an awkward name',
        { file: { name: "it's\\here.bin", bytes: Uint8Array.from([1]) } },
        "CrockfordBase32.encode(fs.readFileSync('it\\'s\\\\here.bin'))",
      ],
    ])('reads it from disk %s', (_, overrides, expected) => {
      expect(
        snippet(state({ format: 'file', file: photo, ...overrides })),
      ).toBe(expected);
    });

    it('is null until a file is chosen, or when it is too large', () => {
      expect(snippet(state({ format: 'file', file: null }))).toBeNull();
      expect(
        snippet(
          state({
            format: 'file',
            file: {
              name: 'big.bin',
              bytes: new Uint8Array(10 * 1024 * 1024 + 1),
            },
          }),
        ),
      ).toBeNull();
    });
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
      {},
      { checksum: true },
      { variant: 'ulid' },
    ])('encodes a file with %j to what the playground shows', options => {
      const bytes = Uint8Array.from([0, 0xa9, 0xff]);
      const s = state({
        format: 'file',
        file: { name: 'photo.jpg', bytes },
        ...options,
      });
      const fs = {
        readFileSync: (name: string) => {
          expect(name).toBe('photo.jpg');
          return Buffer.from(bytes);
        },
      };
      const code = snippet(s) as string;
      // eslint-disable-next-line @typescript-eslint/no-implied-eval, @typescript-eslint/no-unsafe-call
      const output: unknown = new Function(
        'CrockfordBase32',
        'fs',
        `return ${code};`,
      )(CrockfordBase32, fs);
      expect(run(s)).toMatchObject({ output });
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

describe('decoding a file', () => {
  const MB = 1024 * 1024;
  const file = (contents: string | Uint8Array, name = 'photo.jpg.b32.txt') => ({
    name,
    bytes:
      typeof contents === 'string'
        ? Uint8Array.from(Buffer.from(contents))
        : contents,
  });
  const fromFile = (
    contents: string | Uint8Array,
    overrides: Partial<PlaygroundState> = {},
  ) =>
    state({
      mode: 'decode',
      source: 'file',
      file: file(contents),
      ...overrides,
    });
  const typed = (input: string, overrides: Partial<PlaygroundState> = {}) =>
    state({ mode: 'decode', input, ...overrides });

  it('decodes the Base32 text in the file, as if typed', () => {
    for (const options of [
      {},
      { checksum: true },
      { strict: true },
      { variant: 'ulid' as const },
    ]) {
      const input = 'checksum' in options ? '91JPRV3FG' : '91JPRV3F';
      expect(run(fromFile(input, options))).toEqual(run(typed(input, options)));
    }
  });

  it('trims whitespace from the ends of the file, such as a final line break', () => {
    expect(run(fromFile(' 91JPRV3F\r\n'))).toEqual(run(typed('91JPRV3F')));
    expect(run(fromFile('\n\t91JP-RV3F\n\n'))).toEqual(run(typed('91JP-RV3F')));
  });

  it('rejects whitespace inside the text, as the library does', () => {
    // Base32 is one line; only hyphens may separate groups.
    expect(run(fromFile('91JP\nRV3F\n'))).toMatchObject({
      ok: false,
      name: 'InvalidCharacterError',
      highlight: { start: 4, end: 5 },
    });
    expect(run(fromFile('91JP RV3F'))).toMatchObject({
      ok: false,
      name: 'InvalidCharacterError',
      highlight: { start: 4, end: 5 },
    });
  });

  it('skips a UTF-8 byte order mark', () => {
    expect(run(fromFile('﻿91JPRV3F'))).toEqual(run(typed('91JPRV3F')));
  });

  it('ignores the typed input while the file source is chosen', () => {
    expect(run(fromFile('91JPRV3F', { input: 'ZZ' }))).toEqual(
      run(typed('91JPRV3F')),
    );
  });

  it('ignores a file while the text source is chosen', () => {
    expect(
      run(typed('91JPRV3F', { source: 'text', file: file('ZZZZ') })),
    ).toEqual(run(typed('91JPRV3F')));
  });

  it('waits until a file is chosen', () => {
    expect(
      run(state({ mode: 'decode', source: 'file', file: null })),
    ).toBeNull();
  });

  it.each(['', ' \r\n\t', '\uFEFF\n'])(
    'decodes trimmed empty file %j',
    contents => {
      expect(run(fromFile(contents))).toMatchObject({
        ok: true,
        byteLength: 0,
        hex: '',
        number: '0',
      });
      expect(run(fromFile(contents, { checksum: true }))).toMatchObject({
        ok: false,
        name: 'InvalidCheckSymbolError',
      });
    },
  );

  it('refuses a file that is not UTF-8 text', () => {
    expect(run(fromFile(Uint8Array.from([0x39, 0xff, 0x31])))).toEqual({
      ok: false,
      name: null,
      message:
        'This file is binary and does not contain valid Base32 text to decode.',
    });
  });

  it('refuses a file over 20 MiB without decoding it', () => {
    expect(run(fromFile(new Uint8Array(20 * MB + 1).fill(0x30)))).toEqual({
      ok: false,
      name: null,
      message: expect.stringMatching(/20 MiB/) as string,
    });
  });

  it('accepts a 20 MiB upload that decodes to exactly 10 MiB', () => {
    // 16 MiB of data symbols, a check symbol, and room for file formatting.
    const input = new Uint8Array(20 * MB).fill(0x2d);
    input.fill(0x30, 1, 16 * MB + 1);
    input[0] = 0x20;
    input[input.length - 2] = 0x30;
    input[input.length - 1] = 0x0a;
    expect(
      run(fromFile(input, { checksum: true, strict: true })),
    ).toMatchObject({
      ok: true,
      byteLength: 10 * MB,
    });
  });

  it('rejects a file that decodes to one byte over 10 MiB', () => {
    const input = new Uint8Array(16 * MB + 2).fill(0x30);
    expect(run(fromFile(input))).toEqual({
      ok: false,
      name: null,
      message: `This file decodes to ${(
        10 * MB +
        1
      ).toLocaleString()} bytes. The limit is 10 MiB (${(
        10 * MB
      ).toLocaleString()} bytes).`,
    });
  });

  it('highlights a bad character where it sits in the file text', () => {
    // The U is the eighth symbol, but the trimmed spaces make it the tenth character.
    expect(run(fromFile('  91JPRV3U\n'))).toMatchObject({
      ok: false,
      name: 'InvalidCharacterError',
      highlight: { start: 9, end: 10 },
    });
    // Positions count from after a byte order mark, as sourceText gives it.
    expect(run(fromFile('﻿\r\nU'))).toMatchObject({
      highlight: { start: 2, end: 3 },
    });
  });

  it('offers the canonical form when the file text is not canonical', () => {
    expect(run(fromFile('91jp-rv3f\n'))).toMatchObject({
      ok: true,
      canonical: '91JPRV3F',
    });
    expect(run(fromFile('91JPRV3F\n'))).toMatchObject({
      ok: true,
      canonical: null,
    });
  });

  it('never mutates the file bytes', () => {
    const bytes = Uint8Array.from(Buffer.from('91JPRV3F\n'));
    run(state({ mode: 'decode', source: 'file', file: file(bytes) }));
    expect(Buffer.from(bytes).toString()).toBe('91JPRV3F\n');
  });
});

describe('sourceText', () => {
  const MB = 1024 * 1024;
  const fromFile = (bytes: Uint8Array) =>
    state({
      mode: 'decode',
      source: 'file',
      file: { name: 'a.b32.txt', bytes },
    });

  it('is the typed input when decoding typed text', () => {
    expect(sourceText(state({ mode: 'decode', input: '91JP-RV3F' }))).toBe(
      '91JP-RV3F',
    );
  });

  it("is the file's text as read, without a byte order mark", () => {
    expect(
      sourceText(fromFile(Uint8Array.from(Buffer.from('﻿91JP\r\nRV3F\n')))),
    ).toBe('91JP\r\nRV3F\n');
  });

  it('is null without a readable file', () => {
    expect(
      sourceText(state({ mode: 'decode', source: 'file', file: null })),
    ).toBeNull();
    expect(sourceText(fromFile(Uint8Array.from([0xff])))).toBeNull();
    expect(
      sourceText(fromFile(new Uint8Array(20 * MB + 1).fill(0x30))),
    ).toBeNull();
  });
});

describe('downloadName for a decoded file', () => {
  const named = (name: string) =>
    downloadName(
      state({
        mode: 'decode',
        source: 'file',
        file: { name, bytes: Uint8Array.from(Buffer.from('91JPRV3F')) },
      }),
    );

  it.each([
    ['photo.jpg.b32.txt', 'photo.jpg'],
    ['data.b32.txt', 'data'],
    ['photo.jpg.txt', 'photo.jpg'],
    ['archive.tar.gz.txt', 'archive.tar.gz'],
    ['PHOTO.JPG.B32.TXT', 'PHOTO.JPG'],
    ['Photo.Jpg.Txt', 'Photo.Jpg'],
  ])('names the bytes from %s as %s', (name, expected) => {
    expect(named(name)).toBe(expected);
  });

  it.each([
    // Without .b32, only a name that still has an extension is kept: notes.txt
    // most likely held notes, not a file called "notes".
    'notes.txt',
    '.txt',
    '.b32.txt',
    '.env.txt',
    'photo.jpg',
    'encoded.b32',
    'readme',
  ])('falls back to decoded.bin for %s', name => {
    expect(named(name)).toBe('decoded.bin');
  });

  it('ignores a file kept while the text source is chosen', () => {
    expect(
      downloadName(
        state({
          mode: 'decode',
          source: 'text',
          input: '91JPRV3F',
          file: { name: 'photo.jpg.b32.txt', bytes: Uint8Array.from([0x30]) },
        }),
      ),
    ).toBe('decoded.bin');
  });
});

describe('URL hash state for a decoded file', () => {
  it('records the file source but never the file or its contents', () => {
    const s = state({
      mode: 'decode',
      source: 'file',
      input: 'typed earlier',
      file: { name: 'photo.jpg.b32.txt', bytes: Uint8Array.from([0x30]) },
      strict: true,
    });
    const hash = toHash(s);
    expect(hash).not.toMatch(/photo|typed/);
    expect(fromHash(hash)).toEqual(
      state({ mode: 'decode', source: 'file', input: '', strict: true }),
    );
  });

  it('keeps encode input while the hidden decode source is File', () => {
    const s = state({ source: 'file', input: 'Hello' });
    expect(fromHash(toHash(s))).toEqual(s);
  });

  it('leaves the source out of the hash while it is the default', () => {
    expect(toHash(state({ mode: 'decode', input: '91JP' }))).not.toMatch(
      /source/,
    );
  });

  it('falls back to text for an unknown source', () => {
    expect(fromHash('#mode=decode&source=floppy&input=91JP')).toEqual(
      state({ mode: 'decode', input: '91JP' }),
    );
  });
});

describe('snippet for a decoded file', () => {
  const photo = (contents: string, name = 'photo.jpg.b32.txt') =>
    state({
      mode: 'decode',
      source: 'file',
      file: { name, bytes: Uint8Array.from(Buffer.from(contents)) },
    });

  it('reads the file as text and trims it before decoding', () => {
    expect(snippet(photo('91JPRV3F\n'))).toBe(
      "CrockfordBase32.decode(fs.readFileSync('photo.jpg.b32.txt', 'utf8').trim())",
    );
    expect(
      snippet({ ...photo('91JPRV3FG'), checksum: true, strict: true }),
    ).toBe(
      "CrockfordBase32.decode(fs.readFileSync('photo.jpg.b32.txt', 'utf8').trim(), { checksum: true, strict: true })",
    );
  });

  it('quotes an awkward name', () => {
    expect(snippet(photo('91JP', "it's.b32.txt"))).toContain(
      "fs.readFileSync('it\\'s.b32.txt', 'utf8')",
    );
  });

  it('is null without a readable file', () => {
    expect(
      snippet(state({ mode: 'decode', source: 'file', file: null })),
    ).toBeNull();
    expect(
      snippet(
        state({
          mode: 'decode',
          source: 'file',
          file: { name: 'a.bin', bytes: Uint8Array.from([0xff]) },
        }),
      ),
    ).toBeNull();
  });

  it.each<[string, Partial<PlaygroundState>]>([
    [' \r\n\t', {}],
    ['﻿91JP-RV3F\r\n', {}],
    ['91JPRV3FG\n', { checksum: true }],
    ['01ARZ3NDEKTSV4RRFFQ69G5FAV', { variant: 'ulid' }],
  ])(
    'decodes %j to what the playground shows when run',
    (contents, options) => {
      const s = { ...photo(contents), ...options };
      const code = snippet(s) as string;
      const fs = {
        readFileSync: (name: string, encoding: string) => {
          expect([name, encoding]).toEqual(['photo.jpg.b32.txt', 'utf8']);
          return contents;
        },
      };
      // eslint-disable-next-line @typescript-eslint/no-implied-eval, @typescript-eslint/no-unsafe-call
      const decoded = new Function('CrockfordBase32', 'fs', 'return ' + code)(
        CrockfordBase32,
        fs,
      ) as Buffer;
      expect(run(s)).toMatchObject({
        ok: true,
        hex: decoded.toString('hex').toUpperCase(),
      });
    },
  );
});

describe('switchMode', () => {
  // Switching mode carries a successful result across, so a round trip is one click.
  const switched = (s: PlaygroundState) => switchMode(s, run(s));
  const bytesOf = (hex: string) => Uint8Array.from(Buffer.from(hex, 'hex'));
  const spaced = (hex: string) => hex.replace(/(..)(?!$)/g, '$1 ');

  describe('from encode', () => {
    it('puts the output in the decode input', () => {
      const s = state({ input: 'Hello', checksum: true });
      expect(switched(s)).toEqual({
        ...s,
        mode: 'decode',
        source: 'text',
        input: '91JPRV3FG',
      });
    });

    it('carries the output of a file across as a Base32 file', () => {
      const s = state({
        format: 'file',
        file: {
          name: 'photo.jpg',
          bytes: Uint8Array.from(Buffer.from('Hello')),
        },
      });
      expect(switched(s)).toEqual({
        ...s,
        mode: 'decode',
        source: 'file',
        input: '',
        file: {
          name: 'photo.jpg.b32.txt',
          bytes: Uint8Array.from(Buffer.from('91JPRV3F')),
        },
      });
    });

    it('carries nothing across without a result, keeping to files', () => {
      expect(switched(state({ input: 'x', format: 'number' }))).toEqual(
        state({ mode: 'decode', format: 'number', source: 'text', input: '' }),
      );
      expect(switched(state({ format: 'file', file: null }))).toEqual(
        state({ mode: 'decode', format: 'file', source: 'file', input: '' }),
      );
    });

    it('drops a file kept out of sight', () => {
      const s = state({
        input: 'Hi',
        file: { name: 'photo.jpg', bytes: Uint8Array.from([1]) },
      });
      expect(switched(s).file).toBeNull();
    });
  });

  describe('from decode', () => {
    const decoding = (
      input: string,
      overrides: Partial<PlaygroundState> = {},
    ) => state({ mode: 'decode', input, ...overrides });
    const encodedHex = (hex: string) =>
      CrockfordBase32.encode(Buffer.from(hex, 'hex'));

    it('shows printable bytes as text', () => {
      const s = decoding('91JPRV3F', { format: 'hex' });
      expect(switched(s)).toEqual({
        ...s,
        mode: 'encode',
        format: 'text',
        input: 'Hello',
      });
    });

    it('shows other bytes as spaced hex, up to 125 bytes', () => {
      const s = decoding('ZZZZ');
      expect(switched(s)).toEqual({
        ...s,
        mode: 'encode',
        format: 'hex',
        input: 'FF FF F0',
      });
      const hex = 'FF'.repeat(125);
      expect(switched(decoding(encodedHex(hex)))).toMatchObject({
        format: 'hex',
        input: spaced(hex),
        file: null,
      });
    });

    it('uses hex when the text would not re-encode to the same bytes', () => {
      // The input box turns a carriage return into a line feed.
      const encoded = CrockfordBase32.encode(Buffer.from('a\r\nb'));
      expect(switched(decoding(encoded))).toMatchObject({
        format: 'hex',
        input: '61 0D 0A 62',
      });
    });

    it('loads more than 125 non-text bytes as a file', () => {
      const hex = 'FF'.repeat(126);
      expect(switched(decoding(encodedHex(hex)))).toMatchObject({
        mode: 'encode',
        format: 'file',
        input: '',
        file: { name: 'decoded.bin', bytes: bytesOf(hex) },
      });
    });

    it('keeps long text as text', () => {
      const text = 'Hello '.repeat(50);
      expect(
        switched(decoding(CrockfordBase32.encode(Buffer.from(text)))),
      ).toMatchObject({ format: 'text', input: text });
    });

    it('carries the bytes of a decoded file across as a file', () => {
      const s = state({
        mode: 'decode',
        source: 'file',
        file: {
          name: 'photo.jpg.b32.txt',
          bytes: Uint8Array.from(Buffer.from('91JPRV3F\n')),
        },
      });
      expect(switched(s)).toEqual({
        ...s,
        mode: 'encode',
        format: 'file',
        input: '',
        file: { name: 'photo.jpg', bytes: bytesOf('48656C6C6F') },
      });
    });

    it('names bytes from an unrecognized file decoded.bin', () => {
      const s = state({
        mode: 'decode',
        source: 'file',
        file: {
          name: 'notes.txt',
          bytes: Uint8Array.from(Buffer.from('ZZZZ')),
        },
      });
      expect(switched(s).file?.name).toBe('decoded.bin');
    });

    it('re-encodes to the input it came from', () => {
      for (const s of [
        state({ input: 'Hello' }),
        state({ format: 'hex', input: 'FF FF F0' }),
        state({ variant: 'ulid', format: 'number', input: '1234567' }),
        state({
          format: 'file',
          checksum: true,
          file: { name: 'a.bin', bytes: new Uint8Array(300).fill(7) },
        }),
      ]) {
        expect(run(switched(switched(s)))).toEqual(run(s));
      }
    });

    it('carries nothing across without a result, keeping to files', () => {
      expect(switched(decoding('91JU', { format: 'number' }))).toEqual(
        state({ format: 'number', input: '' }),
      );
      expect(
        switched(state({ mode: 'decode', source: 'file', file: null })),
      ).toEqual(state({ format: 'file', source: 'file', input: '' }));
    });

    it('keeps the variant and options', () => {
      const s = decoding('91JPRV3FG', { checksum: true, strict: true });
      expect(switched(s)).toMatchObject({
        variant: 'crockford',
        checksum: true,
        strict: true,
      });
    });
  });
});

describe('whitespaceName', () => {
  // Whitespace can't be seen or heard when echoed back, so errors name it.
  it.each([
    [' ', 'space'],
    ['\t', 'tab'],
    ['\n', 'line break'],
    ['\r\n', 'line break'],
    ['\r', 'line break'],
    ['\u2028', 'line break'],
    ['\u2029', 'line break'],
    ['\u00A0', 'non-breaking space'],
    ['\u3000', 'space'],
    ['\u2003', 'space'],
    ['\uFEFF', 'byte order mark'],
  ])('names %j as %s', (text, name) => {
    expect(whitespaceName(text)).toBe(name);
  });

  it('is null for characters that can be seen', () => {
    for (const text of ['U', '😀', '*', '_', '']) {
      expect(whitespaceName(text)).toBeNull();
    }
  });
});

describe('switchFormat', () => {
  const file = (name: string, values: string | number[]) => ({
    name,
    bytes: Uint8Array.from(
      typeof values === 'string' ? Buffer.from(values) : values,
    ),
  });
  const photo = file('photo.jpg', 'Hi');

  it('leaves the state alone when the format does not change', () => {
    const s = state({ format: 'hex', input: ' 0x48 65 ', file: photo });
    expect(switchFormat(s, 'hex')).toEqual(s);
  });

  describe('between typed formats', () => {
    it('rewrites the input as convertInput does', () => {
      const s = state({ format: 'text', input: 'Hello', checksum: true });
      expect(switchFormat(s, 'hex')).toEqual({
        ...s,
        format: 'hex',
        input: '48 65 6C 6C 6F',
      });
      expect(switchFormat(s, 'number')).toEqual({
        ...s,
        format: 'number',
        input: '310939249775',
      });
    });

    it('keeps a chosen file for switching back to File later', () => {
      const s = state({ format: 'text', input: 'Hi', file: photo });
      expect(switchFormat(s, 'hex').file).toBe(photo);
    });
  });

  describe('to File', () => {
    it('makes a file of the typed bytes, named for what they are', () => {
      expect(
        switchFormat(state({ format: 'text', input: 'Hello' }), 'file'),
      ).toEqual(
        state({ format: 'file', input: '', file: file('input.txt', 'Hello') }),
      );
      expect(
        switchFormat(state({ format: 'hex', input: '00 a9' }), 'file').file,
      ).toEqual(file('input.bin', [0, 0xa9]));
      expect(
        switchFormat(state({ format: 'number', input: '256' }), 'file').file,
      ).toEqual(file('input.bin', [1, 0]));
      expect(
        switchFormat(state({ format: 'number', input: '0' }), 'file').file,
      ).toEqual(file('input.bin', [0]));
    });

    it.each<[string, Partial<PlaygroundState>]>([
      ['text', { format: 'text', input: 'héllo 😀' }],
      ['hex', { format: 'hex', input: '00 00 A9 FF' }],
      ['an integer', { format: 'number', input: '12345678901234567890' }],
      [
        'text with a checksum',
        { format: 'text', input: 'Hello', checksum: true },
      ],
      ['hex with ULID', { format: 'hex', input: 'FF', variant: 'ulid' }],
    ])('keeps the encoded output of %s the same', (_, overrides) => {
      const s = state(overrides);
      const output = run(s);
      expect(output).toMatchObject({ ok: true });
      expect(run(switchFormat(s, 'file'))).toEqual(output);
    });

    it('chooses no file when nothing valid is typed', () => {
      for (const s of [
        state({ format: 'text', input: '' }),
        state({ format: 'hex', input: '  ' }),
        state({ format: 'hex', input: 'zz' }),
        state({ format: 'number', input: '-1' }),
      ]) {
        expect(switchFormat(s, 'file')).toEqual({
          ...s,
          format: 'file',
          input: '',
          file: null,
        });
      }
    });

    describe('with a file chosen earlier', () => {
      it('restores it while the input holds the same bytes', () => {
        const s = state({ format: 'hex', input: '48 69', file: photo });
        expect(switchFormat(s, 'file')).toEqual(
          state({ format: 'file', input: '', file: photo }),
        );
        // Retyped differently, but still the same bytes.
        expect(switchFormat({ ...s, input: '0x4869' }, 'file').file).toBe(
          photo,
        );
        expect(
          switchFormat(
            state({ format: 'text', input: 'Hi', file: photo }),
            'file',
          ).file,
        ).toBe(photo);
      });

      it('restores it when the input is empty or invalid', () => {
        // A file too large, or not printable, to show converts to empty input.
        for (const input of ['', 'zz', '4']) {
          expect(
            switchFormat(state({ format: 'hex', input, file: photo }), 'file')
              .file,
          ).toBe(photo);
        }
      });

      it('replaces it with the input once the input holds other bytes', () => {
        const s = state({ format: 'text', input: 'Hi there', file: photo });
        expect(switchFormat(s, 'file').file).toEqual(
          file('input.txt', 'Hi there'),
        );
        expect(
          switchFormat(
            state({ format: 'hex', input: '48', file: photo }),
            'file',
          ).file,
        ).toEqual(file('input.bin', [0x48]));
      });
    });
  });

  describe('from File', () => {
    it('shows the file in the new format and keeps it chosen', () => {
      const s = state({ format: 'file', file: file('greeting', 'Hello') });
      expect(switchFormat(s, 'text')).toEqual({
        ...s,
        format: 'text',
        input: 'Hello',
      });
      expect(switchFormat(s, 'hex')).toEqual({
        ...s,
        format: 'hex',
        input: '48 65 6C 6C 6F',
      });
    });

    it('clears the input when no file is chosen', () => {
      const s = state({ format: 'file', input: '', file: null });
      expect(switchFormat(s, 'text')).toEqual({ ...s, format: 'text' });
    });

    it('round-trips typed input through File', () => {
      for (const [format, input] of [
        ['text', 'Hello'],
        ['hex', 'FF FE'],
        ['number', '256'],
      ] as const) {
        const s = state({ format, input });
        const back = switchFormat(switchFormat(s, 'file'), format);
        expect(back.input).toBe(input);
        expect(run(back)).toEqual(run(s));
      }
    });
  });
});
