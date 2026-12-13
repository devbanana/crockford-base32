# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- A [browser playground](https://devbanana.github.io/crockford-base32/),
  linked from the README, for encoding and decoding text, hex, integers,
  and files with every option, with a code snippet for each result and a
  keyboard- and screen-reader-friendly view of how symbols map to bits
  and bytes. It is published to GitHub Pages with each release and is not
  part of the npm package.
- `createEncoder()` and `createDecoder()` static methods, returning the new
  exported `CrockfordBase32Encoder` and `CrockfordBase32Decoder` classes, for
  encoding and decoding a chunk at a time. Their `update()` methods take the
  next chunk and return the output it completes; `finish()` returns the rest
  and validates the end of the input. Concatenated, the output is exactly what
  `encode()` and `decode()` return for the whole input, and chunks may be cut
  anywhere. This lifts the size limit for data read from and written to
  streams, where `encode()` is capped by the maximum string length (about
  320 MiB of input in V8). The encoder takes `Uint8Array` chunks and returns
  strings; the decoder takes strings and returns plain `Uint8Array`s, not
  `Buffer`s. The encoder takes `checksum`, and the decoder `checksum` and
  `strict`. Both support only the `crockford` variant: `{ variant: 'ulid' }`
  is rejected at both the type level and runtime. `finish()` and any error
  reset them for new input.

### Fixed

- `encode()` no longer throws `RangeError: Invalid array length` for inputs
  larger than about 67 MiB ([#17](https://github.com/devbanana/crockford-base32/issues/17)).
  It now writes into a preallocated buffer instead of growing an array, so
  the only limit is V8's maximum string length (about 320 MiB of input).
  `decode()` gets the same treatment, and decoding with `asNumber` is now
  linear rather than quadratic in the input length.

## [2.2.0] - 2026-12-01

### Added

- `checksum` option on `encode()` and `decode()` for appending and
  validating Crockford's optional check symbol. The check symbol is one
  character (`value mod 37`) appended to the encoded string, where `value`
  is the original input, not counting the zero bits added as padding (so
  `0xff` encodes as `ZW~`). This follows the test vectors in
  [draft-crockford-davis-base32-for-humans-01](https://datatracker.ietf.org/doc/html/draft-crockford-davis-base32-for-humans-01).
  Defaults to
  `false`; passing `checksum` with `{ variant: 'ulid' }` (even `false`) is
  rejected at both the type level and runtime since ULID has no checksum
  concept.
- `strict` option on `decode()` that accepts only canonical input, meaning
  exactly what `encode()` would produce for the decoded bytes, aside from the
  usual case, hyphen, and `I`/`L`/`O` normalization. Input with
  non-zero padding bits (e.g. `ZZ`) or an impossible length (e.g. `000000`)
  throws the new exported `NonCanonicalInputError` instead of decoding to an
  extra trailing byte. Defaults to `false`, so existing lenient behaviour is
  unchanged. Passing `strict` with `{ variant: 'ulid' }` is rejected at both
  the type level and runtime.
- `isValid(input, options?)` static method that returns whether `decode()`
  would succeed with the same options (`variant`, `checksum`, `strict`),
  without throwing. Malformed input, including non-string values, returns
  `false`; API misuse such as `checksum` with `{ variant: 'ulid' }` still
  throws.
- `canonicalize(input, options?)` static method that returns the string
  `encode()` would produce for the bytes `input` decodes to. Two strings
  canonicalize to the same value exactly when they decode to the same bytes.
  Takes `checksum` and `strict`, and throws the same errors as `decode()`.
  The `ulid` variant is rejected at both the type level and runtime.
- Exported `InvalidCheckSymbolError` and `InvalidChecksumError`
  classes for `instanceof` discrimination of `decode()` checksum failures.
  `InvalidCheckSymbolError` exposes the rejected check `character`,
  or `null` when the input is empty.
- `encode()` now accepts a `Uint8Array` in addition to `Buffer`, `number`,
  or `bigint`. The input is copied, so the caller's bytes are never
  modified. `decode()` still returns a `Buffer`.
- Exported `InvalidCharacterError`, thrown by `decode()` for a character
  outside the alphabet. It exposes the offending `character` and its
  `index` (a UTF-16 offset into the original input, so hyphens are
  counted). The message is unchanged.
- Exported `CrockfordBase32Error`, the base class of every error thrown for
  malformed input (`InvalidCharacterError`, `InvalidCheckSymbolError`,
  `InvalidChecksumError`, `NonCanonicalInputError`). Errors for API misuse,
  such as a negative number passed to `encode()`, remain plain `Error`s.

### Changed

- An invalid lowercase letter is now reported as typed: `decode('zu')`
  throws `Invalid base 32 character found in string: u` (previously `U`).
- `encode(0)` and `encode(0n)` now return `"00"` (previously `""`), in both
  the default and `ulid` variants. Numeric zero is now encoded as one zero
  byte, the same as `encode(Buffer.from([0x00]))`. With a checksum, this
  makes `encode(0, { checksum: true })` return `"000"` (previously `"0"`).
  Decoding `""` still returns `0n` with `asNumber: true`, so values stored
  by earlier versions still decode. Empty `Buffer` and `Uint8Array` input
  still encodes to `""`.

### Fixed

- `encode()` now rejects unsafe `number` inputs (above
  `Number.MAX_SAFE_INTEGER`, fractional, `NaN`, or `Infinity`) with a
  clear error instead of silently encoding a float-rounded value. Pass a
  `bigint` for values larger than `Number.MAX_SAFE_INTEGER`.
- `encode()` now accepts a `Uint8Array` created in another JavaScript realm
  (a Node `vm` context, an iframe). Previously it failed the `instanceof`
  check and was silently mis-encoded (`[1, 2]` gave `"00"` instead of
  `"0410"`) or threw a confusing BigInt `TypeError`.
- `encode()` now throws a `TypeError` for inputs that are not a
  `Uint8Array`, `number`, or `bigint`. Previously other typed arrays
  (`Uint8ClampedArray`, `Uint16Array`), `DataView`, `ArrayBuffer`, and
  array-likes were silently encoded as garbage (usually `"00"`).
- `decode()` now rejects non-ASCII characters that Unicode
  case-folding would turn into valid symbols (e.g. `ß` → `SS`, `ı` → `I`,
  `ſ` → `S`). Previously `decode('ß')` returned `<Buffer ce 40>` instead
  of throwing.
- With `checksum: true`, an emoji or other astral character in the check
  symbol position is now reported whole in the
  `InvalidCheckSymbolError` message. Previously the message showed
  only its trailing half (a lone surrogate).

## [2.1.0] - 2026-04-25

### Added

- `variant` option on `encode()` and `decode()` for selecting the encoding
  algorithm. The default `crockford` variant is unchanged. The new `ulid`
  variant uses the ULID-compatible modulo-style algorithm, restoring the
  encoding/decoding behaviour expected by ULID consumers that broke in 2.0.0.

### Changed

- `decode()`'s `asNumber: false` option is now optional, so passing only
  `{ variant: 'ulid' }` type-checks without also specifying `asNumber`.

### Fixed

- `decode()` no longer drops a trailing all-zero partial byte, so
  non-canonical inputs like `'0'` and `'000'` decode without losing a byte.

## [2.0.0]: 2023-07-24

### Fixed

- Read and encode input from leftmost bits first per [the spec](https://www.crockford.com/base32.html)

### Removed

- Removed `stripLeadingZeros` option

## [1.1.0] - 2021-10-27

### Added

- Ability to strip leading zeros from encoded value
- Ability to strip leading zeros from decoded value
- Ability to decode to a `bigint` instead of `string`
- `encode()` now accepts a `bigint` in addition to `Buffer` or `number`
- Ignore hyphens when decoding

### Fixed

- Copy input buffer so it is not modified

## [1.0.1] - 2021-10-25

### Added

- Created README

## [1.0.0] - 2021-10-24

### Added

- Ability to encode an input buffer to base 32
- Ability to encode a number to base 32
- Ability to decode a base 32 string to a buffer

[unreleased]: https://github.com/devbanana/crockford-base32/compare/2.2.0...HEAD
[2.2.0]: https://github.com/devbanana/crockford-base32/compare/2.1.0...2.2.0
[2.1.0]: https://github.com/devbanana/crockford-base32/compare/2.0.0...2.1.0
[2.0.0]: https://github.com/devbanana/crockford-base32/compare/1.1.0...2.0.0
[1.1.0]: https://github.com/devbanana/crockford-base32/compare/1.0.1...1.1.0
[1.0.1]: https://github.com/devbanana/crockford-base32/compare/1.0.0...1.0.1
[1.0.0]: https://github.com/devbanana/crockford-base32/releases/tag/1.0.0
