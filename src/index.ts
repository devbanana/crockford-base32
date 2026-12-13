import { Buffer } from 'buffer';

const characters = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
// Matches any character outside ASCII; see the normalization in decode().
const nonAscii = /[^\x00-\x7f]/;
const extraCheckSymbols = '*~$=U';
const checkSymbols = characters + extraCheckSymbols;
// Character codes, so encode() can write output bytes without string work.
const alphabet = Buffer.from(characters, 'latin1');
const checkAlphabet = Buffer.from(checkSymbols, 'latin1');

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
type EncoderOptions = {
  variant?: 'crockford';
  checksum?: boolean;
};
type DecoderOptions = {
  variant?: 'crockford';
  checksum?: boolean;
  strict?: boolean;
};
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

const typedArrayLength = Object.getOwnPropertyDescriptor(
  Object.getPrototypeOf(Uint8Array.prototype) as object,
  'length',
) as { get: (this: Uint8Array) => number };

/**
 * Normalizes input for decoding:
 * 1. Translate ASCII letters to uppercase
 * 2. Translate I, L, and O to valid base 32 characters
 * 3. Remove all hyphens
 *
 * Every step but the last maps one UTF-16 unit to one unit, so a unit's
 * position in the result maps back to the original by skipping hyphens.
 * Callers walk the result by unit, not by code point: removing a hyphen can
 * put two lone surrogates side by side, and iterating by code point would
 * pair them. Any surrogate unit is invalid, so the walk stops at the first
 * one and the error is built from the original.
 */
function normalize(original: string): string {
  // For all-ASCII input, toUpperCase() touches only a-z, and the native
  // call is far faster than a regex callback. Anything with non-ASCII
  // characters takes the slow path so that characters Unicode would
  // case-fold into the alphabet (ß, ı, ſ) stay as typed and get rejected.
  const upper = nonAscii.test(original)
    ? original.replace(/[a-z]+/g, letters => letters.toUpperCase())
    : original.toUpperCase();
  return upper.replace(/O/g, '0').replace(/[IL]/g, '1').replace(/-+/g, '');
}

/** Maps a unit position in the hyphen-free input back to `original`. */
function originalIndex(original: string, position: number): number {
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

/**
 * Builds the error for the invalid unit at `position` in the normalized
 * (hyphen-free) input, reporting the character as it appears in
 * `original`. `offset` is the UTF-16 offset of `original` in the whole
 * input. Only the throw path pays for mapping the position back.
 */
function invalidCharacter(
  original: string,
  position: number,
  offset = 0,
): InvalidCharacterError {
  const index = originalIndex(original, position);
  // The walk stops at the first surrogate unit, so a valid pair is always
  // reached at its high half and codePointAt returns it whole. A lone
  // surrogate comes back alone.
  const character = String.fromCodePoint(original.codePointAt(index) as number);
  return new InvalidCharacterError(character, offset + index);
}

/** What an encode carries from one chunk of input to the next. */
interface EncoderState {
  readonly checksum: boolean;
  /** Bits read but not yet written, the low `bitsRead` bits of `bits`. */
  bitsRead: number;
  bits: number;
  /** The input so far as a big-endian integer, mod 37. */
  acc: number;
}

function encoderState(checksum: boolean): EncoderState {
  return { checksum, bitsRead: 0, bits: 0, acc: 0 };
}

/**
 * Encodes the first `length` bytes of `bytes`, leaving bits that do not fill
 * a symbol in `state`. With `final`, also writes those bits, zero-padded,
 * and the check symbol.
 */
function encodeChunk(
  state: EncoderState,
  bytes: Uint8Array,
  length: number,
  final: boolean,
): string {
  // The output length is known up front, so write character codes straight
  // into a preallocated buffer. Growing an array with push() fails past
  // ~112M entries in V8 (about 67 MiB of input).
  const totalBits = state.bitsRead + length * 8;
  const symbols = final ? Math.ceil(totalBits / 5) : Math.floor(totalBits / 5);
  const output = Buffer.allocUnsafe(
    symbols + (final && state.checksum ? 1 : 0),
  );
  let position = 0;
  let bitsRead = state.bitsRead;
  let bits = state.bits;

  for (let index = 0; index < length; index++) {
    // Add current byte to start of buffer
    bits = (bits << 8) | bytes[index];
    bitsRead += 8;

    while (bitsRead >= 5) {
      output[position++] = alphabet[(bits >>> (bitsRead - 5)) & 0x1f];
      bitsRead -= 5;
    }
  }

  if (state.checksum) {
    // Fold byte-by-byte to avoid materializing a bigint; acc stays < 37 so
    // (acc * 256 + byte) fits comfortably in a JS number.
    let acc = state.acc;
    for (let index = 0; index < length; index++) {
      acc = (acc * 256 + bytes[index]) % 37;
    }
    state.acc = acc;
  }

  if (final) {
    if (bitsRead > 0) {
      output[position++] = alphabet[(bits << (5 - bitsRead)) & 0x1f];
    }
    if (state.checksum) {
      output[position] = checkAlphabet[state.acc];
    }
  }

  state.bitsRead = bitsRead;
  state.bits = bits & 0x0f;
  return output.toString('latin1');
}

/** What a decode carries from one chunk of input to the next. */
interface DecoderState {
  readonly checksum: boolean;
  readonly strict: boolean;
  /** Bits of the next byte, left-aligned in `bits`. */
  bitsRead: number;
  bits: number;
  /** The output so far as a big-endian integer, mod 37. */
  acc: number;
  /** UTF-16 offset of `carry` in the whole input. */
  offset: number;
  /** Input held back to be decoded with the next chunk. */
  carry: string;
}

function decoderState(checksum: boolean, strict: boolean): DecoderState {
  return {
    checksum,
    strict,
    bitsRead: 0,
    bits: 0,
    acc: 0,
    offset: 0,
    carry: '',
  };
}

/**
 * Decodes `original` (whose normalized form is `normalized`), leaving bits
 * that do not fill a byte in `state`. Without `final`, input that only the
 * end of the input can settle is kept in `state.carry` instead. With
 * `final`, also validates the end of the input and the check symbol.
 */
function decodeChunk<T extends Uint8Array>(
  state: DecoderState,
  original: string,
  normalized: string,
  final: boolean,
  allocate: (size: number) => T,
): T {
  let dataLength = normalized.length;
  let cut = original.length;
  let providedCheck: string | null = null;

  if (!final) {
    if (state.checksum) {
      // The last character might be the check symbol, which only the end of
      // the input can tell. Hold it back, with any hyphens after it. If it is
      // the low half of a surrogate pair, hold back the high half too, so an
      // astral check symbol is reported whole.
      let last = original.length - 1;
      while (last >= 0 && original.charAt(last) === '-') {
        last--;
      }
      if (last >= 0) {
        cut = last;
        dataLength--;
        if (
          /[\uDC00-\uDFFF]/.test(original.charAt(last)) &&
          /[\uD800-\uDBFF]/.test(original.charAt(last - 1))
        ) {
          cut--;
          dataLength--;
        }
      }
    } else if (/[\uD800-\uDBFF]/.test(original.charAt(cut - 1))) {
      // A high surrogate at the end may pair with the next chunk. It is
      // invalid either way; holding it back reports the character whole.
      cut--;
      dataLength--;
    }
  } else if (state.checksum) {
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
      const index = originalIndex(original, dataLength - 1);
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

  // Every 8 bits of input make a byte. At the end, a trailing partial byte
  // gets a slot too, though it is only kept if it carries data (see below).
  // Writing into a preallocated buffer avoids the array growth limit that
  // push() hits.
  const totalBits = state.bitsRead + dataLength * 5;
  const output = allocate(
    final ? Math.ceil(totalBits / 8) : Math.floor(totalBits / 8),
  );
  let written = 0;
  let bitsRead = state.bitsRead;
  let bits = state.bits;

  for (let position = 0; position < dataLength; position++) {
    const byte = characters.indexOf(normalized.charAt(position));
    if (byte === -1) {
      throw invalidCharacter(original, position, state.offset);
    }

    bitsRead += 5;

    if (bitsRead >= 8) {
      bitsRead -= 8;
      output[written++] = bits | (byte >> bitsRead);
      bits = (byte << (8 - bitsRead)) & 0xff;
    } else {
      bits |= byte << (8 - bitsRead);
    }
  }

  if (final) {
    // The encoder never leaves a whole character unpaired and always zeroes
    // its padding bits, so anything else could not have come from it.
    if (state.strict && (bitsRead >= 5 || bits !== 0)) {
      throw new NonCanonicalInputError(
        bitsRead >= 5
          ? 'Non-canonical input: invalid data length'
          : 'Non-canonical input: padding bits are not zero',
      );
    }

    if (bitsRead > 0) {
      // Fill the trailing slot either way, so no uninitialized memory is
      // left in the allocation. When it is dropped below, bits is zero.
      output[written] = bits;
      // Keep a trailing partial byte when it carries data: either bits are
      // non-zero, or a whole character (>= 5 bits) went unpaired and so
      // cannot be canonical zero padding.
      if (bits > 0 || bitsRead >= 5) {
        written++;
      }
    }
  }

  if (state.checksum) {
    let acc = state.acc;
    for (let index = 0; index < written; index++) {
      acc = (acc * 256 + output[index]) % 37;
    }
    state.acc = acc;

    if (providedCheck !== null) {
      const computedCheck = checkSymbols.charAt(acc);
      if (providedCheck !== computedCheck) {
        throw new InvalidChecksumError(
          `Checksum mismatch: expected '${computedCheck}' but found '${providedCheck}'`,
        );
      }
    }
  }

  state.bitsRead = bitsRead;
  state.bits = bits;
  state.offset += cut;
  state.carry = original.slice(cut);

  return written === output.length
    ? output
    : (output.subarray(0, written) as T);
}

/**
 * Encodes bytes to Crockford Base32 a chunk at a time, for data too large to
 * hold, or to encode, all at once. Concatenating what {@link update} and
 * {@link finish} return gives exactly what `CrockfordBase32.encode()` returns
 * for all the chunks joined together. Only the crockford variant is
 * supported: a ULID's leading padding depends on the total input length.
 *
 * {@link finish} resets the encoder, so it can then encode new input. So does
 * any error.
 */
export class CrockfordBase32Encoder {
  private readonly checksum: boolean;
  private state: EncoderState;

  constructor(options?: EncoderOptions) {
    // The type forbids this; guard for callers that bypass it.
    if ((options?.variant as string | undefined) === 'ulid') {
      throw new Error(
        'Incremental encoding is not supported with the ulid variant',
      );
    }
    this.checksum = options?.checksum ?? false;
    this.state = encoderState(this.checksum);
  }

  /**
   * Encodes the next chunk of input. Returns the symbols it completes, which
   * can be empty: up to four bits wait for the next chunk.
   */
  update(chunk: Uint8Array): string {
    // See CrockfordBase32.encode() on why this is not instanceof.
    if (typedArrayName(chunk) !== 'Uint8Array') {
      this.reset();
      throw new TypeError('Input must be a Uint8Array');
    }
    // The intrinsic getter cannot be overridden by a subclass.
    return encodeChunk(
      this.state,
      chunk,
      typedArrayLength.get.call(chunk),
      false,
    );
  }

  /**
   * Ends the input. Returns the last symbol, if bits are left over, and the
   * check symbol when `checksum` is set.
   */
  finish(): string {
    const output = encodeChunk(this.state, new Uint8Array(0), 0, true);
    this.reset();
    return output;
  }

  private reset(): void {
    this.state = encoderState(this.checksum);
  }
}

/**
 * Decodes Crockford Base32 a chunk at a time, for input too large to hold,
 * or to decode, all at once. Chunks may split the input anywhere, even
 * between the halves of a surrogate pair. Concatenating what {@link update}
 * and {@link finish} return gives the bytes `CrockfordBase32.decode()`
 * returns for all the chunks joined together. Only the crockford variant is
 * supported.
 *
 * Errors are the same as `decode()`'s, and `InvalidCharacterError.index`
 * counts from the start of the whole input. Each error is thrown by the call
 * that first sees it, so input with more than one problem may report a
 * different one than `decode()` would. With `checksum`, the last character
 * seen is held back until the next call, since only the end of the input
 * shows whether it is the check symbol.
 *
 * {@link finish} resets the decoder, so it can then decode new input. So does
 * any error.
 */
export class CrockfordBase32Decoder {
  private readonly checksum: boolean;
  private readonly strict: boolean;
  private state: DecoderState;

  constructor(options?: DecoderOptions) {
    // The type forbids this; guard for callers that bypass it.
    if ((options?.variant as string | undefined) === 'ulid') {
      throw new Error(
        'Incremental decoding is not supported with the ulid variant',
      );
    }
    this.checksum = options?.checksum ?? false;
    this.strict = options?.strict ?? false;
    this.state = decoderState(this.checksum, this.strict);
  }

  /**
   * Decodes the next chunk of input. Returns the bytes it completes, which
   * can be empty: bits that do not fill a byte wait for the next chunk.
   */
  update(chunk: string): Uint8Array {
    if (typeof chunk !== 'string') {
      this.reset();
      throw new TypeError('Input must be a string');
    }
    return this.decode(chunk, false);
  }

  /** Ends the input, validating it, and returns any remaining bytes. */
  finish(): Uint8Array {
    const output = this.decode('', true);
    this.reset();
    return output;
  }

  private decode(chunk: string, final: boolean): Uint8Array {
    const original = this.state.carry + chunk;
    try {
      return decodeChunk(
        this.state,
        original,
        normalize(original),
        final,
        size => new Uint8Array(size),
      );
    } catch (error) {
      this.reset();
      throw error;
    }
  }

  private reset(): void {
    this.state = decoderState(this.checksum, this.strict);
  }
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

    return encodeChunk(encoderState(checksum), bytes, bytes.length, true);
  }

  /** Returns an encoder that takes its input a chunk at a time. */
  static createEncoder(options?: EncoderOptions): CrockfordBase32Encoder {
    return new CrockfordBase32Encoder(options);
  }

  /** Returns a decoder that takes its input a chunk at a time. */
  static createDecoder(options?: DecoderOptions): CrockfordBase32Decoder {
    return new CrockfordBase32Decoder(options);
  }

  static decode(input: string, options: DecodeAsNumberOptions): bigint;
  static decode(input: string, options?: DecodeAsBufferOptions): Buffer;
  static decode(
    input: string,
    options?: DecodeAsNumberOptions | DecodeAsBufferOptions,
  ): bigint | Buffer {
    const original = input;
    const normalized = normalize(original);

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

    const bytes = decodeChunk(
      decoderState(checksum, options?.strict === true),
      original,
      normalized,
      true,
      size => Buffer.allocUnsafe(size),
    );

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

    // ULID variant uses modulo-based encoding (right-to-left, padding left)
    // Convert buffer to bigint
    let value = 0n;
    for (const byte of input) {
      value = (value << 8n) | BigInt(byte);
    }

    // Use repeated division by 32 to extract base32 digits
    const output: string[] = [];
    while (value > 0n) {
      const remainder = Number(value % 32n);
      output.unshift(characters.charAt(remainder));
      value /= 32n;
    }

    // Pad to the expected length based on input size
    // Each base32 character encodes 5 bits, so n bytes = n*8 bits
    // require ceil(n*8/5) characters
    const expectedLength = Math.ceil((input.length * 8) / 5);

    return output.join('').padStart(expectedLength, '0');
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

    // ULID variant uses modulo-based decoding (reverse of encoding)
    // Treat the base32 string as a number in base 32
    let value = 0n;

    for (let position = 0; position < input.length; position++) {
      const digit = characters.indexOf(input.charAt(position));
      if (digit === -1) {
        throw invalidCharacter(original, position);
      }
      value = value * 32n + BigInt(digit);
    }

    // Calculate expected output length based on input string length
    // Each base32 character represents 5 bits, so n characters = n*5 bits
    // We use floor because the encoder may have added padding characters
    // to reach the expected length, creating extra bits we should ignore
    const expectedBytes = Math.floor((input.length * 5) / 8);

    // Convert bigint to byte array
    const output: number[] = [];
    let temp = value;
    while (temp > 0n) {
      output.unshift(Number(temp & 0xffn));
      temp >>= 8n;
    }

    // For all-zero input the bigint loop emits no bytes, so seed one zero
    // byte. The padding loop below then extends to expectedBytes when needed
    // (e.g. "0000" -> two bytes); single-character "0" decodes to one byte
    // even though expectedBytes is 0.
    if (value === 0n) {
      output.push(0);
    }

    // Pad with leading zeros to match expected length
    while (output.length < expectedBytes) {
      output.unshift(0);
    }

    const bytes = Buffer.from(output);

    if (options?.asNumber === true) {
      return this.asNumber(bytes);
    }

    return bytes;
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

    const bytes = [];

    while (input > 0n) {
      bytes.unshift(Number(input & 0xffn));
      input >>= 8n;
    }

    // Zero is one zero byte, matching Buffer.from([0x00])
    return Buffer.from(bytes.length === 0 ? [0] : bytes);
  }

  private static asNumber(bytes: Buffer): bigint {
    // BigInt parses hex in linear time; shifting byte by byte is quadratic.
    return bytes.length === 0 ? 0n : BigInt(`0x${bytes.toString('hex')}`);
  }
}
