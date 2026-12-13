# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

This is a TypeScript implementation of Douglas Crockford's Base 32 encoding algorithm (https://www.crockford.com/base32.html). The library provides encoding and decoding capabilities for Buffers, Uint8Arrays, numbers, and bigints. (Uint8Array is accepted by `encode()` only; `decode()` returns a Buffer.) It supports Crockford's optional check symbol, a strict canonical-only decode mode, and a ULID-compatible variant.

The repository also holds a browser playground in `site/`, published to GitHub Pages. It is not part of the npm package (see [Playground](#playground)).

## Development Commands

### Build
```bash
npm run build
```
Compiles TypeScript to JavaScript in the `lib/` directory using the TypeScript compiler.

### Testing
```bash
npm test                # Run Jest unit tests
npm run test:cov        # Run tests with coverage report
npm run test:types      # Build, then type-check test-d/ against the published lib/index.d.ts
```

The project uses Jest with ts-jest preset. Public type contracts (overloads, variant/checksum rules) are asserted at compile time in `test-d/public-api.ts`; add assertions there when changing the public API types. Coverage thresholds are set to 100% for branches, functions, lines, and statements. Jest also runs the playground's specs in `site/src/`, and they count toward the same thresholds.

To run a single test file:
```bash
npx jest src/index.spec.ts
```

To run a specific test by name:
```bash
npx jest -t "test name pattern"
```

### Linting and Formatting
```bash
npm run lint            # Run ESLint with auto-fix on src/ and site/src/
npm run format          # Format src/, site/src/, and site/index.html with Prettier
```

ESLint is configured with TypeScript-specific rules and Prettier integration. The parser uses `tsconfig.eslint.json` for type-aware linting: it covers `src/` and `site/src/` and adds the DOM types the playground needs. `test-d/` is left out, as its type assertions are unused by design.

## Code Architecture

### Single-Class Design
The implementation lives in `src/index.ts`: a static class `CrockfordBase32` plus exported error classes. Public methods:

- `encode(input: Uint8Array | number | bigint, options?: { variant?, checksum? }): string` - Encodes to a Base32 string (Buffer is accepted as a Uint8Array subclass)
- `decode(input: string, options?: { variant?, checksum?, strict?, asNumber? }): Buffer | bigint` - Decodes to a Buffer, or a bigint with `asNumber: true`
- `isValid(input: unknown, options?: { variant?, checksum?, strict? }): boolean` - Whether `decode()` would succeed with the same options. Returns `false` for `CrockfordBase32Error`s and non-string input; rethrows anything else (API misuse)
- `canonicalize(input: string, options?: { checksum?, strict? }): string` - `encode(decode(input))`: the canonical string for the decoded bytes. Crockford-only; `ulid` is a type error and throws
- `createEncoder(options?: { checksum? }): CrockfordBase32Encoder` and `createDecoder(options?: { checksum?, strict? }): CrockfordBase32Decoder` - incremental encoding and decoding for data too large for one string. `update(chunk)` returns the output the chunk completes; `finish()` returns the rest, validates the end of the input, and resets. The encoder takes `Uint8Array` and returns strings; the decoder takes strings and returns plain `Uint8Array`s (not Buffers, with v3's browser support in mind). Crockford-only; `ulid` is a type error and throws

Options:
- `variant`: `'crockford'` (default) or `'ulid'` (ULID-compatible modulo-style algorithm). `checksum` and `strict` are crockford-only: combining either with `ulid` is a type error and throws at runtime, even when set to `false`.
- `checksum`: append (encode) or require and validate (decode) Crockford's check symbol, `value mod 37`, where `value` excludes the right-padding zero bits. Check symbols use the alphabet plus `*~$=U`.
- `strict` (decode only): accept only canonical input, exactly what `encode()` would produce aside from the usual case, hyphen, and `I`/`L`/`O` normalization. Rejects non-zero padding bits and impossible lengths.

### Algorithm Details

**Shared core**: `encode()` and `decode()` (crockford variant) and the incremental encoder and decoder all run on the module-level `encodeChunk()` and `decodeChunk()`, which carry partial bits, the running checksum, and the input offset in a state object between chunks. `encode()`/`decode()` are a single chunk with `final: true`. Without `final`, `decodeChunk()` holds back input only the end can settle (with `checksum`, the last non-hyphen character, plus its high surrogate if it is a low surrogate; without, a trailing high surrogate) in `state.carry`. Tests in `src/incremental.spec.ts` check that every way of splitting the input matches `encode()`/`decode()`, errors included.

**Encoding**: Processes input as a stream of bits, reading 5 bits at a time and mapping to the 32-character alphabet (`0123456789ABCDEFGHJKMNPQRSTVWXYZ`). Note that the alphabet excludes I, L, O, and U to avoid confusion.

**Decoding** normalizes input before decoding:
- Upper-cases ASCII `a`-`z` only. Non-ASCII characters that Unicode would case-fold into the alphabet (`ß`, `ı`, `ſ`) are rejected, not folded.
- Translates `I` and `L` to `1`, and `O` to `0`
- Removes hyphens (allows formatted input like `EDQPTS-90EDT7-4TBECW`)

### Errors
Every error thrown for malformed decode input extends the exported `CrockfordBase32Error`:
- `InvalidCharacterError` - a character outside the alphabet. Exposes `character` (as typed, astral characters whole) and `index` (UTF-16 offset into the original input, counting hyphens).
- `InvalidCheckSymbolError` - the last character is not a valid check symbol, or the input is empty. Exposes `character` (`null` for empty input).
- `InvalidChecksumError` - the check symbol does not match.
- `NonCanonicalInputError` - strict mode rejected the input.

API misuse (negative or unsafe numbers passed to `encode()`, `checksum`/`strict` with `ulid`) throws a plain `Error`, not a `CrockfordBase32Error`. Passing `encode()` anything other than a `Uint8Array`, `number`, or `bigint` (including other typed arrays, `DataView`, and `ArrayBuffer`) throws a `TypeError`.

`encode()` detects byte input with the `%TypedArray%.prototype[Symbol.toStringTag]` getter rather than `instanceof`, so Uint8Arrays from other realms (Node `vm` contexts, iframes) are accepted and spoofed `Symbol.toStringTag` values are ignored.

### TypeScript Configuration
- Targets Node 14 (extends `@tsconfig/node14`)
- Strict mode enabled
- Generates declaration files for type definitions
- Output directory: `./lib`

## Important Implementation Notes

1. **Bit Order**: The implementation processes bits from left to right (most significant first), following the Crockford specification. This was corrected in v2.0.0.

2. **Leading Zeros**: The encoder preserves leading zeros in the output (e.g., `Buffer.from([0, 0, 0xa9])` encodes to `000AJ`). The `stripLeadingZeros` option was removed in v2.0.0.

3. **Zero and Empty Input**: Numeric zero (`0`, `0n`) encodes as one zero byte (`"00"`) in both variants. Empty binary input encodes to `""`, and decoding `""` yields an empty Buffer or `0n`.

4. **Type Overloads**: `decode` uses overloads so the return type follows `asNumber`. Union option types make `checksum`/`strict` with `variant: 'ulid'` a compile error.

5. **Buffer Immutability**: The encode method copies input Buffers and Uint8Arrays into a new Buffer to avoid modifying the original.

6. **Error Path Cost**: Keep the decode hot path fast. Work that only error reporting needs (such as mapping a position back to the original input) belongs on the throw path.

## Playground

`site/` is an interactive page for encoding and decoding in the browser, deployed to GitHub Pages by `.github/workflows/pages.yml` when a release tag is pushed, so it always matches the published package. It imports the library from `src/` directly.

```bash
npm run site:build      # Type-check site/ and bundle it with esbuild into site/dist/
npm run site:serve      # Build, then serve site/dist/ on http://localhost:8032
```

- `site/src/playground.ts` - Pure logic: running encode/decode for a `PlaygroundState`, converting input between formats, URL hash state, code snippets, and download names. Fully unit-tested in `playground.spec.ts`. It uses the `buffer` package, so it runs in the browser and under Jest alike.
- `site/src/explorer.ts` - The bit explorer: the symbol, bit, and byte rows, their screen reader labels, and keyboard movement. Tested in `explorer.spec.ts`.
- `site/src/main.ts` - DOM glue only, with no tests. Keep logic out of it: put anything testable in `playground.ts` or `explorer.ts` and call it from here.
- `site/index.html` - Markup and CSS.

Behavior worth knowing before changing it:
- Switching mode or input format never changes the encoded output: input is rewritten in the new format, carried across as an in-memory file, or cleared when that isn't possible.
- Files stay out of the URL. Typed input goes in the hash until the hash would pass 8192 characters, after which only the settings are recorded.
- Limits: 10 MiB of binary data (files to encode, decoded output), 20 MiB of Base32 files to decode. Long results show a preview; Copy and Download always get the whole value. The bit explorer covers up to 200 symbols.
- The page is built to work with screen readers (VoiceOver is the reference). The explorer is three list boxes using `aria-activedescendant`; row ends and item boundaries are signalled with short tones rather than live regions. Check changes with a screen reader, not only visually.
