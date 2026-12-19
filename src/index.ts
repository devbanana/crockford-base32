import { Buffer } from 'buffer';

const characters = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
// Matches any character outside ASCII; see the normalization in decode().
const nonAscii = /[^\x00-\x7f]/;
const extraCheckSymbols = '*~$=U';
const checkSymbols = characters + extraCheckSymbols;
// Character codes, so encode() can write output bytes without string work.
const alphabet = Buffer.from(characters, 'latin1');
const checkAlphabet = Buffer.from(checkSymbols, 'latin1');
// The longest hex string parseHex() passes to BigInt() in one piece.
const hexChunkLength = 1024;

type VariantWithChecksum =
  | { variant?: 'crockford'; checksum?: boolean }
  | { variant: 'ulid'; checksum?: never };

type EncodeOptions = VariantWithChecksum;
type VariantWithChecksumAndStrict =
  | { variant?: 'crockford'; checksum?: boolean; strict?: boolean }
  | { variant: 'ulid'; checksum?: never; strict?: never };

type DecodeAsNumberOptions = {
  asNumber: true;
} & VariantWithChecksumAndStrict;
type DecodeAsBufferOptions = {
  asNumber?: false;
} & VariantWithChecksumAndStrict;
type CanonicalizeOptions = {
  variant?: 'crockford';
  checksum?: boolean;
  strict?: boolean;
};

/** Base class of every error thrown for malformed decode input. */
export class CrockfordBase32Error extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CrockfordBase32Error';
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, this.constructor);
    }
  }
}

export class InvalidCharacterError extends CrockfordBase32Error {
  /**
   * @param character The offending character, reported whole.
   * @param index Its UTF-16 offset in the original input string.
   */
  constructor(readonly character: string, readonly index: number) {
    super(`Invalid base 32 character found in string: ${character}`);
    this.name = 'InvalidCharacterError';
  }
}

export class InvalidCheckSymbolError extends CrockfordBase32Error {
  /**
   * @param message Human-readable description.
   * @param character The rejected check symbol, reported whole, or null
   *   when the input had none.
   */
  constructor(message: string, readonly character: string | null = null) {
    super(message);
    this.name = 'InvalidCheckSymbolError';
  }
}

export class NonCanonicalInputError extends CrockfordBase32Error {
  constructor(message: string) {
    super(message);
    this.name = 'NonCanonicalInputError';
  }
}

export class InvalidChecksumError extends CrockfordBase32Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidChecksumError';
  }
}

const typedArrayTag = Object.getOwnPropertyDescriptor(
  Object.getPrototypeOf(Uint8Array.prototype) as object,
  Symbol.toStringTag,
) as { get: (this: unknown) => string | undefined };

// The %TypedArray% tag getter reads the internal element type, so it ignores
// overridden tags and returns undefined for anything that is not a typed array.
function typedArrayName(value: unknown): string | undefined {
  return typedArrayTag.get.call(value);
}

/**
 * An implementation of the Crockford Base32 algorithm.
 *
 * Spec: https://www.crockford.com/base32.html
 */
export class CrockfordBase32 {
  static encode(
    input: Uint8Array | number | bigint,
    options?: EncodeOptions,
  ): string {
    // Buffer is a Uint8Array subclass, so this branch handles both. Copying
    // into a Buffer leaves the caller's bytes untouched and gives the rest
    // of the encoder a single type to work with.
    // instanceof fails for Uint8Arrays from other realms (vm contexts,
    // iframes), so ask the typed array internals for the element type instead.
    let bytes: Buffer;
    if (typedArrayName(input) === 'Uint8Array') {
      bytes = Buffer.from(input as Uint8Array);
    } else if (typeof input === 'number' || typeof input === 'bigint') {
      bytes = this.createBuffer(input);
    } else {
      throw new TypeError('Input must be a Uint8Array, number, or bigint');
    }

    const variant = options?.variant ?? 'crockford';
    const checksum = options?.checksum ?? false;

    if (variant === 'ulid') {
      if (options?.checksum !== undefined) {
        throw new Error('Checksums are not supported with the ulid variant');
      }
      return this.encodeUlid(bytes);
    }

    const length = bytes.length;
    const output = Buffer.allocUnsafe(
      Math.ceil((length * 8) / 5) + (checksum ? 1 : 0),
    );
    const position = this.writeSymbols(bytes, 0, output);

    if (checksum) {
      output[position] = checkAlphabet[this.checksumValue(bytes, length)];
    }

    // Every byte is an ASCII character code, so any ASCII-compatible encoding
    // gives the same string. utf8 is as fast as latin1 in Node, and about four
    // times faster in the buffer polyfill the playground bundles, which
    // builds latin1 strings one character at a time.
    return output.toString('utf8');
  }

  /**
   * Writes the character codes for `bytes` into `output`, reading them as a
   * stream of bits, 5 at a time, most significant first. `leadingBits` zero
   * bits are read before the first byte, and the stream is padded with zero
   * bits at the end to a whole symbol. Returns the number of symbols written.
   */
  private static writeSymbols(
    bytes: Buffer,
    leadingBits: number,
    output: Buffer,
  ): number {
    // The output length is known up front, so callers preallocate it. Growing
    // an array with push() fails past ~112M entries in V8 (about 67 MiB of
    // input).
    let position = 0;
    let bitsRead = leadingBits;
    let buffer = 0;

    for (let index = 0; index < bytes.length; index++) {
      // Add current byte to start of buffer
      buffer = (buffer << 8) | bytes[index];
      bitsRead += 8;

      while (bitsRead >= 5) {
        output[position++] = alphabet[(buffer >>> (bitsRead - 5)) & 0x1f];
        bitsRead -= 5;
      }
    }

    if (bitsRead > 0) {
      output[position++] = alphabet[(buffer << (5 - bitsRead)) & 0x1f];
    }

    return position;
  }

  /**
   * Returns the check value of the first `length` bytes read as a big-endian
   * integer (excluding encoding padding bits), as an index into the check
   * symbol alphabet.
   */
  private static checksumValue(bytes: Uint8Array, length: number): number {
    // Fold byte-by-byte to avoid materializing a bigint; acc stays < 37 so
    // (acc * 256 + byte) fits comfortably in a JS number.
    let acc = 0;
    for (let index = 0; index < length; index++) {
      acc = (acc * 256 + bytes[index]) % 37;
    }

    return acc;
  }

  static decode(input: string, options: DecodeAsNumberOptions): bigint;
  static decode(input: string, options?: DecodeAsBufferOptions): Buffer;
  static decode(
    input: string,
    options?: DecodeAsNumberOptions | DecodeAsBufferOptions,
  ): bigint | Buffer {
    // 1. Translate ASCII letters to uppercase
    // 2. Translate I, L, and O to valid base 32 characters
    // 3. Remove all hyphens
    // Every step but the last maps one UTF-16 unit to one unit, so a unit's
    // position in `normalized` maps back to `original` by skipping hyphens.
    // Callers walk `normalized` by unit, not by code point: removing a hyphen
    // can put two lone surrogates side by side, and iterating by code point
    // would pair them. Any surrogate unit is invalid, so the walk stops at
    // the first one and the error is built from `original`.
    const original = input;
    // For all-ASCII input, toUpperCase() touches only a-z, and the native
    // call is far faster than a regex callback. Anything with non-ASCII
    // characters takes the slow path so that characters Unicode would
    // case-fold into the alphabet (ß, ı, ſ) stay as typed and get rejected.
    const upper = nonAscii.test(original)
      ? original.replace(/[a-z]+/g, letters => letters.toUpperCase())
      : original.toUpperCase();
    const normalized = upper
      .replace(/O/g, '0')
      .replace(/[IL]/g, '1')
      .replace(/-+/g, '');

    const variant = options?.variant ?? 'crockford';
    const checksum = options?.checksum ?? false;

    if (variant === 'ulid') {
      if (options?.checksum !== undefined) {
        throw new Error('Checksums are not supported with the ulid variant');
      }
      if (options?.strict !== undefined) {
        throw new Error('Strict mode is not supported with the ulid variant');
      }
      return this.decodeUlid(normalized, original, options);
    }

    let providedCheck: string | null = null;
    let dataLength = normalized.length;
    if (checksum) {
      if (dataLength === 0) {
        throw new InvalidCheckSymbolError(
          'Cannot validate checksum: input is empty',
        );
      }

      const last = normalized.charAt(dataLength - 1);
      if (checkSymbols.indexOf(last) === -1) {
        // Report the whole character as typed: an astral character whose
        // halves are adjacent in the original input, never two halves that
        // only met when a hyphen was removed.
        const index = this.originalIndex(original, dataLength - 1);
        const start =
          /[\uDC00-\uDFFF]/.test(original.charAt(index)) &&
          /[\uD800-\uDBFF]/.test(original.charAt(index - 1))
            ? index - 1
            : index;
        const character = original.slice(start, index + 1);
        throw new InvalidCheckSymbolError(
          `Invalid check symbol: ${character}`,
          character,
        );
      }

      providedCheck = last;
      dataLength--;
    }

    // Every 8 bits of input make a byte; a trailing partial byte gets a slot
    // too, though it is only kept if it carries data (see below).
    const output = Buffer.allocUnsafe(Math.ceil((dataLength * 5) / 8));
    const read = this.readSymbols(normalized, original, dataLength, 0, output);
    const { bitsRead, buffer } = read;
    let { written } = read;

    // The encoder never leaves a whole character unpaired and always zeroes
    // its padding bits, so anything else could not have come from it.
    if (options?.strict === true && (bitsRead >= 5 || buffer !== 0)) {
      throw new NonCanonicalInputError(
        bitsRead >= 5
          ? 'Non-canonical input: invalid data length'
          : 'Non-canonical input: padding bits are not zero',
      );
    }

    if (bitsRead > 0) {
      // Fill the trailing slot either way, so no uninitialized memory is left
      // in the allocation. When it is dropped below, buffer is zero.
      output[written] = buffer;
      // Keep a trailing partial byte when it carries data: either bits are
      // non-zero, or a whole character (>= 5 bits) went unpaired and so
      // cannot be canonical zero padding.
      if (buffer > 0 || bitsRead >= 5) {
        written++;
      }
    }

    if (providedCheck !== null) {
      const computedCheck = checkSymbols.charAt(
        this.checksumValue(output, written),
      );
      if (providedCheck !== computedCheck) {
        throw new InvalidChecksumError(
          `Checksum mismatch: expected '${computedCheck}' but found '${providedCheck}'`,
        );
      }
    }

    const bytes =
      written === output.length ? output : output.subarray(0, written);

    if (options?.asNumber === true) {
      return this.asNumber(bytes);
    }

    return bytes;
  }

  /**
   * Returns whether {@link decode} would succeed with the same options.
   * Malformed input, including non-string input, yields false and never
   * throws. API misuse (such as `checksum` with the ulid variant) still throws
   * a plain Error.
   *
   * Use {@link decode} if you need typed errors.
   */
  static isValid(
    input: unknown,
    options?: VariantWithChecksumAndStrict,
  ): boolean {
    if (typeof input !== 'string') {
      return false;
    }

    try {
      this.decode(input, options);
      return true;
    } catch (error) {
      if (error instanceof CrockfordBase32Error) {
        return false;
      }
      throw error;
    }
  }

  /**
   * Returns the string {@link encode} would produce for the bytes `input`
   * decodes to: upper-cased, aliases and hyphens resolved, padding bits
   * zeroed. Throws the same errors as {@link decode} for malformed input.
   */
  static canonicalize(input: string, options?: CanonicalizeOptions): string {
    // The type forbids this; guard for callers that bypass it.
    if ((options?.variant as string | undefined) === 'ulid') {
      throw new Error('Canonicalizing is not supported with the ulid variant');
    }

    // Pass only these options: a shared options object may also carry
    // asNumber, which would decode to a bigint and drop leading zero bytes.
    const checksum = options?.checksum;
    const bytes = this.decode(input, { checksum, strict: options?.strict });
    return this.encode(bytes, { checksum });
  }

  private static encodeUlid(input: Buffer): string {
    // Keep empty binary input empty so Buffer round-trips do not become 0x00.
    if (input.length === 0) {
      return '';
    }

    // The ULID variant writes the input as one big-endian number in
    // ceil(n * 8 / 5) symbols. That is the same bit stream as the Crockford
    // variant, with the zero padding at the front instead of the end.
    const bits = input.length * 8;
    const output = Buffer.allocUnsafe(Math.ceil(bits / 5));
    this.writeSymbols(input, (5 - (bits % 5)) % 5, output);
    // ASCII only; see encode() for why utf8.
    return output.toString('utf8');
  }

  private static decodeUlid(
    input: string,
    original: string,
    options?: DecodeAsNumberOptions | DecodeAsBufferOptions,
  ): bigint | Buffer {
    // Empty encoded data represents no bytes; asNumber has no empty numeric
    // value, so return the same numeric zero used by other empty decodes.
    if (input.length === 0) {
      return options?.asNumber === true ? 0n : Buffer.from([]);
    }

    // The symbols hold one big-endian number, so its bits are right-aligned:
    // the (n * 5) mod 8 bits that do not fill a whole byte come first, as a
    // partial leading byte. Start that far into the first byte; the stream
    // then ends on a byte boundary, filling every slot.
    const bits = input.length * 5;
    const leadingBits = bits % 8;
    const output = Buffer.allocUnsafe(Math.ceil(bits / 8));
    this.readSymbols(
      input,
      original,
      input.length,
      (8 - leadingBits) % 8,
      output,
    );

    // A partial leading byte of zero bits is padding, so drop it, unless it is
    // the only byte: "0" decodes to one zero byte. Non-zero bits there are
    // data and stay as an extra leading byte ("ZZ" decodes to 03 FF).
    const bytes =
      leadingBits > 0 && output[0] === 0 && output.length > 1
        ? output.subarray(1)
        : output;

    if (options?.asNumber === true) {
      return this.asNumber(bytes);
    }

    return bytes;
  }

  /**
   * Reads the first `length` symbols of the normalized input as a stream of
   * bits, after `leadingBits` zero bits, and writes each whole byte into
   * `output`, most significant bit first. Returns the number of bytes
   * written, plus the bits of any trailing partial byte.
   */
  private static readSymbols(
    input: string,
    original: string,
    length: number,
    leadingBits: number,
    output: Buffer,
  ): { written: number; bitsRead: number; buffer: number } {
    // Callers preallocate output: growing an array with push() fails past
    // ~112M entries in V8.
    let written = 0;
    let bitsRead = leadingBits;
    let buffer = 0;

    for (let position = 0; position < length; position++) {
      const byte = characters.indexOf(input.charAt(position));
      if (byte === -1) {
        throw this.invalidCharacter(original, position);
      }

      bitsRead += 5;

      if (bitsRead >= 8) {
        bitsRead -= 8;
        output[written++] = buffer | (byte >> bitsRead);
        buffer = (byte << (8 - bitsRead)) & 0xff;
      } else {
        buffer |= byte << (8 - bitsRead);
      }
    }

    return { written, bitsRead, buffer };
  }

  /**
   * Builds the error for the invalid unit at `position` in the normalized
   * (hyphen-free) input, reporting the character as it appears in
   * `original`. Only the throw path pays for mapping the position back.
   */
  private static invalidCharacter(
    original: string,
    position: number,
  ): InvalidCharacterError {
    const index = this.originalIndex(original, position);
    // The walk stops at the first surrogate unit, so a valid pair is always
    // reached at its high half and codePointAt returns it whole. A lone
    // surrogate comes back alone.
    const character = String.fromCodePoint(
      original.codePointAt(index) as number,
    );
    return new InvalidCharacterError(character, index);
  }

  /** Maps a unit position in the hyphen-free input back to `original`. */
  private static originalIndex(original: string, position: number): number {
    let remaining = position;
    for (let index = 0; ; index++) {
      if (original.charAt(index) !== '-') {
        if (remaining === 0) {
          return index;
        }
        remaining--;
      }
    }
  }

  private static createBuffer(input: number | bigint): Buffer {
    if (typeof input === 'number') {
      if (!Number.isSafeInteger(input)) {
        throw new Error('Input must be a safe integer');
      }

      input = BigInt(input);
    }

    if (input < 0n) {
      throw new Error('Input cannot be a negative number');
    }

    // Convert once through hex: shifting off one byte at a time copies the
    // remaining number on every step, which is quadratic. Zero becomes "00",
    // one zero byte, matching Buffer.from([0x00]).
    const hex = input.toString(16);
    return Buffer.from(hex.length % 2 === 0 ? hex : `0${hex}`, 'hex');
  }

  private static asNumber(bytes: Buffer): bigint {
    return bytes.length === 0 ? 0n : this.parseHex(bytes.toString('hex'));
  }

  /**
   * Parses a non-empty hex string as a bigint in O(n log n) time. Shifting
   * in one byte at a time is quadratic, since every step copies the growing
   * number, and so is BigInt() on a long hex string before Node 18. Splitting
   * in halves keeps each parse short and each join a single shift.
   */
  private static parseHex(hex: string): bigint {
    if (hex.length <= hexChunkLength) {
      return BigInt(`0x${hex}`);
    }

    const split = hex.length >> 1;
    const high = this.parseHex(hex.slice(0, split));
    const low = this.parseHex(hex.slice(split));
    return (high << BigInt((hex.length - split) * 4)) | low;
  }
}
