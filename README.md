# crockford-base32

An implementation of Douglas Crockford's [Base 32 encoding algorithm](https://www.crockford.com/base32.html).

Try it in your browser in the [playground](https://devbanana.github.io/crockford-base32/).

## Installation

```bash
npm install --save crockford-base32
```

## Usage

```javascript
const { CrockfordBase32 } = require('crockford-base32');

CrockfordBase32.encode(Buffer.from('some string')); // EDQPTS90EDT74TBECW
CrockfordBase32.decode('EDQPTS90EDT74TBECW').toString(); // some string

// encode() also accepts a Uint8Array
CrockfordBase32.encode(new TextEncoder().encode('some string')); // EDQPTS90EDT74TBECW

// It will ignore hyphens
CrockfordBase32.decode('EDQPTS-90EDT7-4TBECW').toString(); // some string

// It will convert the letters I and L to 1, and O to 0
CrockfordBase32.decode('1P10E').toString('hex'); // 0d8207
CrockfordBase32.decode('IPLOE').toString('hex'); // 0d8207
CrockfordBase32.decode('iploe').toString('hex'); // 0d8207

// Encode and decode a number
CrockfordBase32.encode(822354); // 1J654
CrockfordBase32.decode('1J654', { asNumber: true }); // 822354n

// Or a bigint
CrockfordBase32.encode(275_789_480_204_545_813_933_268_697_807_617_179_845n); // SXXHYC0JSN77K601AW3K31P0RM
CrockfordBase32.decode('SXXHYC0JSN77K601AW3K31P0RM', { asNumber: true }); // 275789480204545813933268697807617179845n
```

## Variants

The default `crockford` variant follows Douglas Crockford's Base 32
algorithm. It treats binary input as a bit stream, reading from left to right
and padding remaining bits on the right.

The `ulid` variant uses ULID-compatible modulo-style encoding and decoding. It
treats the input as one integer, extracts base 32 digits with division and
remainder, and pads on the left. The [ULID spec][ulid-spec] only fixes the
alphabet; the modulo algorithm comes from the reference implementation's
[`encodeTime`][ulid-encode] function. For background on the two valid Base 32
interpretations ([RFC 4648][rfc-4648] vs. modulo), see [this
discussion][ulid-discussion].

[ulid-spec]: https://github.com/ulid/spec
[ulid-encode]: https://github.com/ulid/javascript/blob/master/lib/index.ts
[ulid-discussion]: https://github.com/ulid/spec/issues/73#issuecomment-1247445322
[rfc-4648]: https://www.rfc-editor.org/rfc/rfc4648

```javascript
const { CrockfordBase32 } = require('crockford-base32');

CrockfordBase32.encode(Buffer.from([0xff])); // ZW
CrockfordBase32.encode(Buffer.from([0xff]), { variant: 'ulid' }); // 7Z

CrockfordBase32.decode('01FZD39998855SS2YG4XP4T14P', {
  variant: 'ulid',
}).toString('hex'); // 017fda34a528414b9c8bd0276c4d0496

CrockfordBase32.decode('7Z', {
  variant: 'ulid',
  asNumber: true,
}); // 255n
```

The `ulid` variant only selects the ULID-compatible encoding algorithm. It does
not validate that input is a valid ULID, require 16-byte buffers or
26-character strings, generate ULIDs, validate timestamps, or enforce ULID
overflow rules.

Empty binary input encodes to the empty string, since it has no bits to
encode. Numeric zero is encoded as one zero byte, in both variants:

```javascript
CrockfordBase32.encode(Buffer.from([]), { variant: 'ulid' }); // ""
CrockfordBase32.decode('', { variant: 'ulid' }).length; // 0
CrockfordBase32.encode(0, { variant: 'ulid' }); // "00"
CrockfordBase32.encode(0); // "00"
```

### Migrating from 1.x

Version 2.0.0 changed the encoding algorithm to read from the leftmost bit per
the Crockford spec. If you were using this library to decode ULIDs and saw
different output after upgrading, pass `{ variant: 'ulid' }` to restore the
previous behaviour for ULID-encoded data.

## Checksums

Crockford's [check symbol](https://www.crockford.com/base32.html) is an
optional single character appended to an encoded string to detect
transcription errors. It is computed as `value mod 37` — one of 37
characters: the 32-symbol Base 32 alphabet plus `*`, `~`, `$`, `=`, and `U`
for values 32–36.

Opt in via `{ checksum: true }`:

```javascript
const { CrockfordBase32 } = require('crockford-base32');

CrockfordBase32.encode(Buffer.from([0xff]), { checksum: true }); // ZW~
CrockfordBase32.encode(255n, { checksum: true }); // ZW~

CrockfordBase32.decode('ZW~', { checksum: true }).toString('hex'); // ff
CrockfordBase32.decode('ZW~', { checksum: true, asNumber: true }); // 255n
```

When decoding checksummed input to catch transcription errors, pass
`strict: true` as well. Without it, a few single-character typos get past the
check symbol; see
[Catching every wrong-symbol typo](#catching-every-wrong-symbol-typo).

### What the check symbol covers

When the input's bit length isn't a multiple of 5, the encoder pads zero bits
on the right. The check symbol is computed from the **original value,
excluding those padding bits**, not from the value of the padded symbols. That
is why `0xff` encodes as `ZW~` (`255 mod 37 = 33`) rather than `ZWN`
(`ZW` as symbols is `1020`, and `1020 mod 37 = 21`).

Crockford's original page doesn't say which convention applies to padded
input. This library follows
[draft-crockford-davis-base32-for-humans-01][crockford-davis-draft]
(Crockford and Davis, April 2026). The draft specifies right-padding, and its
checksummed test vectors (`foobar` → `CSQPYRK1E86`, `test` → `EHJQ6X0V`,
`123456789` → `0XDWT58U`) only match the original-value convention. The
library's tests include all of the draft's vectors. The draft has since
expired and has no formal IETF standing, but it is the most authoritative
statement of the convention available.

[crockford-davis-draft]: https://datatracker.ietf.org/doc/html/draft-crockford-davis-base32-for-humans-01

### Catching every wrong-symbol typo

Because 37 is prime, changing any one character of an encoded value changes
`value mod 37`, so the check symbol no longer matches. That holds only while
the typo leaves the byte length alone. By default, `decode()` keeps non-zero
padding bits as an extra trailing byte (see
[Strict decoding](#strict-decoding)), so a typo in the last data character can
produce a different, longer value that matches the check symbol by chance:

```javascript
CrockfordBase32.encode(Buffer.from([0x01]), { checksum: true }); // 041

// '4' mistyped as 'B' sets the padding bits, adding a byte. 0x02c0 is 704,
// and 704 mod 37 = 1, the same as 0x01, so the check symbol still matches.
CrockfordBase32.decode('0B1', { checksum: true }).toString('hex'); // 02c0
```

`strict: true` rejects non-zero padding bits, so the byte length can't change
and every substitution of one symbol for another is caught:

```javascript
CrockfordBase32.decode('0B1', { checksum: true, strict: true }); // throws NonCanonicalInputError
CrockfordBase32.isValid('0B1', { checksum: true, strict: true }); // false
```

### Normalization

The same hyphen, case, and `I`/`L`/`O` normalization that applies to
unchecksummed input also applies to checksummed input, including the
trailing check symbol:

```javascript
CrockfordBase32.decode('ehjq6x-0v', { checksum: true }).toString(); // test

// L and O at the check position are auto-corrected to 1 and 0
CrockfordBase32.decode('1c8pal', { checksum: true, asNumber: true }); // 725349n
CrockfordBase32.decode('1fa84o', { checksum: true, asNumber: true }); // 775298n
```

When validation fails, `decode()` throws one of two exported error classes:

```javascript
const {
  CrockfordBase32,
  InvalidCheckSymbolError,
  InvalidChecksumError,
} = require('crockford-base32');

try {
  CrockfordBase32.decode('ZW!', { checksum: true });
} catch (err) {
  err instanceof InvalidCheckSymbolError; // true — '!' is not a valid check symbol
  err.character; // '!'
}

try {
  CrockfordBase32.decode('ZW0', { checksum: true });
} catch (err) {
  err instanceof InvalidChecksumError; // true — '0' is valid but does not match
}
```

`decode()` can't tell from the input whether a check symbol is present, so
`{ checksum: true }` is what requires one: the last character is always read
as the check symbol. Without it, a trailing alphabet character is decoded as
data, and a trailing `*`, `~`, `$`, `=`, or `U` is an invalid character.

For a yes/no check without try/catch, pass the same options to `isValid()`
(see [Validating and canonicalizing](#validating-and-canonicalizing)):

```javascript
CrockfordBase32.isValid('ZW~', { checksum: true }); // true
CrockfordBase32.isValid('ZW0', { checksum: true }); // false (mismatched checksum)
CrockfordBase32.isValid('ZW!', { checksum: true }); // false (invalid check symbol)
CrockfordBase32.isValid('', { checksum: true }); // false (empty input)
CrockfordBase32.isValid('ZW~'); // false ('~' is not data without checksum: true)
```

Checksums apply only to the default `crockford` variant. Passing
`{ variant: 'ulid', checksum: true }` is rejected at both the type level
and runtime — ULID's canonical form has no check symbol concept.

## Strict decoding

By default, `decode()` is lenient: it accepts strings that the encoder could
never have produced. When the leftover padding bits are non-zero, or a whole
character is left over, they are kept as an extra trailing byte instead of
being rejected. As a result, different strings can decode to the same bytes:

```javascript
CrockfordBase32.decode('ZZ').toString('hex'); // ffc0
CrockfordBase32.decode('ZZ00').toString('hex'); // ffc0 (what encode() produces)

CrockfordBase32.decode('000000').toString('hex'); // 00000000
CrockfordBase32.decode('0000000').toString('hex'); // 00000000 (what encode() produces)
```

If you use decoded values as identifiers or keys, that means two strings that
look different can collide. Pass `{ strict: true }` to accept only canonical
input, meaning exactly what `encode()` would produce for the decoded bytes,
aside from the usual case, hyphen, and `I`/`L`/`O` normalization.
Non-canonical input throws `NonCanonicalInputError`:

```javascript
const { CrockfordBase32, NonCanonicalInputError } = require('crockford-base32');

CrockfordBase32.decode('ZZ00', { strict: true }).toString('hex'); // ffc0

try {
  CrockfordBase32.decode('ZZ', { strict: true });
} catch (err) {
  err instanceof NonCanonicalInputError; // true — the padding bits are not zero
}

try {
  CrockfordBase32.decode('000000', { strict: true });
} catch (err) {
  err instanceof NonCanonicalInputError; // true — no byte length encodes to 6 characters
}
```

Strict mode only checks the encoded bits. Lowercase letters, hyphens, and
`I`/`L`/`O` are still normalized as usual, so `zz-00` and `ZZ00` both pass. To
use the strings themselves as keys, store the output of
[`canonicalize()`](#validating-and-canonicalizing).

Strict mode works with `asNumber` and `checksum`, and `isValid()` accepts it
too:

```javascript
CrockfordBase32.isValid('ZZK', { checksum: true }); // true ('ZZ' plus the check symbol for ff c0)
CrockfordBase32.isValid('ZZK', { checksum: true, strict: true }); // false
```

With `checksum`, strict mode also closes the gap described in
[Catching every wrong-symbol typo](#catching-every-wrong-symbol-typo).

Strict mode applies only to the default `crockford` variant. Passing
`{ variant: 'ulid', strict: ... }` is rejected at both the type level and
runtime.

Lenient decoding remains the default so that existing code keeps working.
Strict decoding may become the default in a future major version.

## Validating and canonicalizing

`isValid()` returns whether `decode()` would succeed with the same options,
without throwing:

```javascript
CrockfordBase32.isValid('MVJP-6D2Z'); // true
CrockfordBase32.isValid('MVJP-6D2U'); // false (U is not in the alphabet)
CrockfordBase32.isValid('ZZ', { strict: true }); // false
CrockfordBase32.isValid(undefined); // false
```

It takes the same options as `decode()` except `asNumber`, and `checksum` is
off by default, as in `decode()`. Malformed input, including non-string
values, returns `false`, so it is safe to call on untrusted input. Mistakes in
how the API is called, such as combining `checksum` with the `ulid` variant,
still throw.

`canonicalize()` returns the string `encode()` would produce for the bytes the
input decodes to. Two strings canonicalize to the same value exactly when they
decode to the same bytes, so use it before storing or comparing encoded
strings as keys:

```javascript
CrockfordBase32.canonicalize('mvjp-6d2z'); // 'MVJP6D2Z'
CrockfordBase32.canonicalize('ZZ'); // 'ZZ00' (lenient decode reads ff c0)
CrockfordBase32.canonicalize('ehjq6x-0v', { checksum: true }); // 'EHJQ6X0V'
CrockfordBase32.canonicalize('ZZ', { strict: true }); // throws NonCanonicalInputError
```

It takes `checksum` and `strict` and throws the same errors as `decode()`. It
supports only the default `crockford` variant: `{ variant: 'ulid' }` is
rejected at both the type level and runtime, because re-encoding through the
`ulid` variant does not preserve the input's length.

## Large data

`encode()` returns one string, and JavaScript engines cap string length
(about 512 MiB in V8, or roughly 320 MiB of input). For data that large, or
data that arrives in pieces, encode and decode a chunk at a time:

```javascript
const encoder = CrockfordBase32.createEncoder({ checksum: true });
let encoded = '';
for (const chunk of chunks) {
  encoded += encoder.update(chunk); // takes a Uint8Array, returns a string
}
encoded += encoder.finish(); // the last symbol and the check symbol

const decoder = CrockfordBase32.createDecoder({ checksum: true, strict: true });
const parts = [decoder.update('EDQPTS-90EDT7'), decoder.update('-4TBECW')];
parts.push(decoder.finish()); // validates the end of the input
```

Joining the pieces gives exactly what `encode()` and `decode()` return for the
whole input, and chunks can be cut anywhere. The encoder takes `checksum`; the
decoder takes `checksum` and `strict`. Both support only the default
`crockford` variant, since a ULID's padding depends on the input's total
length.

The decoder returns plain `Uint8Array`s rather than `Buffer`s. It throws the
same errors as `decode()`, as soon as it sees them, and
`InvalidCharacterError.index` counts from the start of the whole input. With
`checksum`, it holds back the last character it has seen until the next call,
because only the end of the input shows whether that character is the check
symbol. `finish()` resets the encoder or decoder for new input, and so does any
error.

Since nothing is held in memory but the current chunk, size is unlimited when
reading from and writing to streams. With Node.js streams:

```javascript
const fs = require('fs');
const { pipeline } = require('stream/promises');

await pipeline(
  fs.createReadStream('input.bin'),
  async function* (source) {
    const encoder = CrockfordBase32.createEncoder();
    for await (const chunk of source) yield encoder.update(chunk);
    yield encoder.finish();
  },
  fs.createWriteStream('input.b32'),
);

await pipeline(
  fs.createReadStream('input.b32', { encoding: 'utf8' }),
  async function* (source) {
    const decoder = CrockfordBase32.createDecoder();
    for await (const chunk of source) yield decoder.update(chunk);
    yield decoder.finish();
  },
  fs.createWriteStream('output.bin'),
);
```

Or with web streams, in browsers and Node.js 18 and later:

```javascript
const encoder = CrockfordBase32.createEncoder();
const encodeStream = new TransformStream({
  transform: (chunk, controller) => controller.enqueue(encoder.update(chunk)),
  flush: controller => controller.enqueue(encoder.finish()),
});

await file.stream().pipeThrough(encodeStream).pipeTo(destination);
```

## Errors

Every error `decode()` or `canonicalize()` throws for malformed input extends the exported
`CrockfordBase32Error`, so one `instanceof` check catches them all:

| Class                     | Thrown when                                                       |
| ------------------------- | ----------------------------------------------------------------- |
| `InvalidCharacterError`   | A character is not in the alphabet                                |
| `InvalidCheckSymbolError` | The last character is not a valid check symbol, or input is empty |
| `InvalidChecksumError`    | The check symbol does not match the value                         |
| `NonCanonicalInputError`  | Strict mode rejects non-canonical input                           |

`InvalidCharacterError` also reports which character was rejected and where it
appears in the original input, counting hyphens:

```javascript
const {
  CrockfordBase32,
  CrockfordBase32Error,
  InvalidCharacterError,
} = require('crockford-base32');

try {
  CrockfordBase32.decode('EDQPTS-90EDU7');
} catch (err) {
  err instanceof CrockfordBase32Error; // true
  err instanceof InvalidCharacterError; // true
  err.character; // 'U'
  err.index; // 11
}
```

`index` is a UTF-16 offset, so `input.slice(err.index)` starts with
`err.character`. A character is reported as typed, so `decode('zu')` reports
`'u'`.

`InvalidCheckSymbolError` also has `character`, the rejected check
symbol. It is `null` when the input is empty and there is no check symbol to
report.

Mistakes in how the API is called, such as passing a negative number to
`encode()` or combining `checksum` with the `ulid` variant, throw a plain
`Error` instead.
