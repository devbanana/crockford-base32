import { Buffer } from 'buffer';
import {
  CrockfordBase32,
  CrockfordBase32Decoder,
  CrockfordBase32Encoder,
  CrockfordBase32Error,
  InvalidCharacterError,
  InvalidCheckSymbolError,
  InvalidChecksumError,
  NonCanonicalInputError,
} from '..';

type Assert<T extends true> = T;
type IsAny<T> = 0 extends 1 & T ? true : false;
type IsExact<Actual, Expected> = IsAny<Actual> extends true
  ? false
  : [Actual] extends [Expected]
  ? [Expected] extends [Actual]
    ? true
    : false
  : false;

const payload = Buffer.from([0xff]);
declare const someBoolean: boolean;

const encodedDefault = CrockfordBase32.encode(payload);
const encodedChecksum = CrockfordBase32.encode(payload, { checksum: true });
const encodedNoChecksum = CrockfordBase32.encode(payload, { checksum: false });
const encodedCrockford = CrockfordBase32.encode(payload, {
  variant: 'crockford',
});
const encodedCrockfordChecksum = CrockfordBase32.encode(payload, {
  variant: 'crockford',
  checksum: true,
});
const encodedCrockfordNoChecksum = CrockfordBase32.encode(payload, {
  variant: 'crockford',
  checksum: false,
});
const encodedUlid = CrockfordBase32.encode(payload, { variant: 'ulid' });

type EncodeDefaultReturnsString = Assert<
  IsExact<typeof encodedDefault, string>
>;
type EncodeChecksumReturnsString = Assert<
  IsExact<typeof encodedChecksum, string>
>;
type EncodeNoChecksumReturnsString = Assert<
  IsExact<typeof encodedNoChecksum, string>
>;
type EncodeCrockfordReturnsString = Assert<
  IsExact<typeof encodedCrockford, string>
>;
type EncodeCrockfordChecksumReturnsString = Assert<
  IsExact<typeof encodedCrockfordChecksum, string>
>;
type EncodeCrockfordNoChecksumReturnsString = Assert<
  IsExact<typeof encodedCrockfordNoChecksum, string>
>;
type EncodeUlidReturnsString = Assert<IsExact<typeof encodedUlid, string>>;

const encodedNumber = CrockfordBase32.encode(255);
const encodedBigint = CrockfordBase32.encode(255n);

type EncodeNumberReturnsString = Assert<IsExact<typeof encodedNumber, string>>;
type EncodeBigintReturnsString = Assert<IsExact<typeof encodedBigint, string>>;

const bytes = new Uint8Array([0xff]);
const encodedUint8Array = CrockfordBase32.encode(bytes);
const encodedUint8ArrayChecksum = CrockfordBase32.encode(bytes, {
  checksum: true,
});
const encodedUint8ArrayUlid = CrockfordBase32.encode(bytes, {
  variant: 'ulid',
});

type EncodeUint8ArrayReturnsString = Assert<
  IsExact<typeof encodedUint8Array, string>
>;
type EncodeUint8ArrayChecksumReturnsString = Assert<
  IsExact<typeof encodedUint8ArrayChecksum, string>
>;
type EncodeUint8ArrayUlidReturnsString = Assert<
  IsExact<typeof encodedUint8ArrayUlid, string>
>;

// @ts-expect-error checksums are only valid for the crockford variant.
CrockfordBase32.encode(bytes, { variant: 'ulid', checksum: true });

// @ts-expect-error strings are not a supported input type.
CrockfordBase32.encode('ff');

// @ts-expect-error only byte arrays are supported, not other typed arrays.
CrockfordBase32.encode(new Uint16Array([0xff]));

// @ts-expect-error Uint8ClampedArray is not a Uint8Array.
CrockfordBase32.encode(new Uint8ClampedArray([0xff]));

// @ts-expect-error DataView is not a Uint8Array.
CrockfordBase32.encode(new DataView(new ArrayBuffer(1)));

// @ts-expect-error a raw ArrayBuffer is not a Uint8Array.
CrockfordBase32.encode(new ArrayBuffer(1));

// ULID rejects the checksum option entirely, whatever its value.
// @ts-expect-error checksums are only valid for the crockford variant.
CrockfordBase32.encode(payload, { variant: 'ulid', checksum: true });
// @ts-expect-error checksums are only valid for the crockford variant.
CrockfordBase32.encode(payload, { variant: 'ulid', checksum: false });
// @ts-expect-error checksums are only valid for the crockford variant.
CrockfordBase32.encode(payload, { variant: 'ulid', checksum: someBoolean });

const decodedDefault = CrockfordBase32.decode('ZW');
const decodedChecksum = CrockfordBase32.decode('ZW~', { checksum: true });
const decodedNoChecksum = CrockfordBase32.decode('ZW', { checksum: false });
const decodedCrockfordChecksum = CrockfordBase32.decode('ZW~', {
  variant: 'crockford',
  checksum: true,
});
const decodedCrockfordNoChecksum = CrockfordBase32.decode('ZW', {
  variant: 'crockford',
  checksum: false,
});
const decodedAsNumber = CrockfordBase32.decode('ZW', { asNumber: true });
const decodedChecksumAsNumber = CrockfordBase32.decode('ZW~', {
  checksum: true,
  asNumber: true,
});
const decodedCrockfordChecksumAsNumber = CrockfordBase32.decode('ZW~', {
  variant: 'crockford',
  checksum: true,
  asNumber: true,
});
const decodedUlid = CrockfordBase32.decode('7Z', { variant: 'ulid' });
const decodedUlidAsNumber = CrockfordBase32.decode('7Z', {
  variant: 'ulid',
  asNumber: true,
});
const decodedUlidAsBuffer = CrockfordBase32.decode('7Z', {
  variant: 'ulid',
  asNumber: false,
});

type DecodeDefaultReturnsBuffer = Assert<
  IsExact<typeof decodedDefault, Buffer>
>;
type DecodeChecksumReturnsBuffer = Assert<
  IsExact<typeof decodedChecksum, Buffer>
>;
type DecodeNoChecksumReturnsBuffer = Assert<
  IsExact<typeof decodedNoChecksum, Buffer>
>;
type DecodeCrockfordChecksumReturnsBuffer = Assert<
  IsExact<typeof decodedCrockfordChecksum, Buffer>
>;
type DecodeCrockfordNoChecksumReturnsBuffer = Assert<
  IsExact<typeof decodedCrockfordNoChecksum, Buffer>
>;
type DecodeAsNumberReturnsBigint = Assert<
  IsExact<typeof decodedAsNumber, bigint>
>;
type DecodeChecksumAsNumberReturnsBigint = Assert<
  IsExact<typeof decodedChecksumAsNumber, bigint>
>;
type DecodeCrockfordChecksumAsNumberReturnsBigint = Assert<
  IsExact<typeof decodedCrockfordChecksumAsNumber, bigint>
>;
type DecodeUlidReturnsBuffer = Assert<IsExact<typeof decodedUlid, Buffer>>;
type DecodeUlidAsNumberReturnsBigint = Assert<
  IsExact<typeof decodedUlidAsNumber, bigint>
>;
type DecodeUlidAsBufferReturnsBuffer = Assert<
  IsExact<typeof decodedUlidAsBuffer, Buffer>
>;

// @ts-expect-error checksums are only valid for the crockford variant.
CrockfordBase32.decode('ZW~', { variant: 'ulid', checksum: true });

// @ts-expect-error checksums are only valid for the crockford variant.
CrockfordBase32.decode('ZW~', {
  variant: 'ulid',
  checksum: true,
  asNumber: true,
});

// @ts-expect-error checksums are only valid for the crockford variant.
CrockfordBase32.decode('7Z', { variant: 'ulid', checksum: false });
// @ts-expect-error checksums are only valid for the crockford variant.
CrockfordBase32.decode('7Z', { variant: 'ulid', checksum: someBoolean });
// @ts-expect-error checksums are only valid for the crockford variant.
CrockfordBase32.decode('7Z', {
  variant: 'ulid',
  checksum: false,
  asNumber: true,
});
// @ts-expect-error checksums are only valid for the crockford variant.
CrockfordBase32.decode('7Z', {
  variant: 'ulid',
  checksum: someBoolean,
  asNumber: true,
});

// Strict mode is a decode-only option for the crockford variant.
const decodedStrict = CrockfordBase32.decode('ZW', { strict: true });
const decodedNotStrict = CrockfordBase32.decode('ZW', { strict: false });
const decodedStrictBoolean = CrockfordBase32.decode('ZW', {
  strict: someBoolean,
});
const decodedStrictAsNumber = CrockfordBase32.decode('ZW', {
  strict: true,
  asNumber: true,
});
const decodedStrictChecksum = CrockfordBase32.decode('ZW~', {
  strict: true,
  checksum: true,
});
const decodedStrictCrockfordChecksumAsNumber = CrockfordBase32.decode('ZW~', {
  variant: 'crockford',
  strict: true,
  checksum: true,
  asNumber: true,
});

type DecodeStrictReturnsBuffer = Assert<IsExact<typeof decodedStrict, Buffer>>;
type DecodeNotStrictReturnsBuffer = Assert<
  IsExact<typeof decodedNotStrict, Buffer>
>;
type DecodeStrictBooleanReturnsBuffer = Assert<
  IsExact<typeof decodedStrictBoolean, Buffer>
>;
type DecodeStrictAsNumberReturnsBigint = Assert<
  IsExact<typeof decodedStrictAsNumber, bigint>
>;
type DecodeStrictChecksumReturnsBuffer = Assert<
  IsExact<typeof decodedStrictChecksum, Buffer>
>;
type DecodeStrictCrockfordChecksumAsNumberReturnsBigint = Assert<
  IsExact<typeof decodedStrictCrockfordChecksumAsNumber, bigint>
>;

// @ts-expect-error strict mode is only valid for the crockford variant.
CrockfordBase32.decode('7Z', { variant: 'ulid', strict: true });
// @ts-expect-error strict mode is only valid for the crockford variant.
CrockfordBase32.decode('7Z', { variant: 'ulid', strict: false });
// @ts-expect-error strict mode is only valid for the crockford variant.
CrockfordBase32.decode('7Z', {
  variant: 'ulid',
  strict: true,
  asNumber: true,
});

// @ts-expect-error strict is a decode option, not an encode option.
CrockfordBase32.encode(payload, { strict: true });

// isValid() takes decode()'s options, minus asNumber, and returns a boolean.
const validDefault = CrockfordBase32.isValid('ZW');
const validEmptyOptions = CrockfordBase32.isValid('ZW', {});
const validChecksum = CrockfordBase32.isValid('ZW~', { checksum: true });
const validStrict = CrockfordBase32.isValid('ZW', { strict: true });
const validChecksumStrict = CrockfordBase32.isValid('ZW~', {
  checksum: someBoolean,
  strict: someBoolean,
});
const validCrockford = CrockfordBase32.isValid('ZW~', {
  variant: 'crockford',
  checksum: true,
  strict: true,
});
const validUlid = CrockfordBase32.isValid('7Z', { variant: 'ulid' });

// isValid() accepts untrusted input of any type, not just strings.
declare const untrusted: unknown;
const validUnknown = CrockfordBase32.isValid(untrusted);
const validUndefined = CrockfordBase32.isValid(undefined);
const validNumber = CrockfordBase32.isValid(42, { checksum: true });
type IsValidUnknownReturnsBoolean = Assert<
  IsExact<typeof validUnknown, boolean>
>;
type IsValidUndefinedReturnsBoolean = Assert<
  IsExact<typeof validUndefined, boolean>
>;
type IsValidNumberReturnsBoolean = Assert<IsExact<typeof validNumber, boolean>>;

type IsValidDefaultReturnsBoolean = Assert<
  IsExact<typeof validDefault, boolean>
>;
type IsValidEmptyOptionsReturnsBoolean = Assert<
  IsExact<typeof validEmptyOptions, boolean>
>;
type IsValidChecksumReturnsBoolean = Assert<
  IsExact<typeof validChecksum, boolean>
>;
type IsValidStrictReturnsBoolean = Assert<IsExact<typeof validStrict, boolean>>;
type IsValidChecksumStrictReturnsBoolean = Assert<
  IsExact<typeof validChecksumStrict, boolean>
>;
type IsValidCrockfordReturnsBoolean = Assert<
  IsExact<typeof validCrockford, boolean>
>;
type IsValidUlidReturnsBoolean = Assert<IsExact<typeof validUlid, boolean>>;

// @ts-expect-error checksums are only valid for the crockford variant.
CrockfordBase32.isValid('7Z', { variant: 'ulid', checksum: true });
// @ts-expect-error checksums are only valid for the crockford variant.
CrockfordBase32.isValid('7Z', { variant: 'ulid', checksum: false });
// @ts-expect-error strict mode is only valid for the crockford variant.
CrockfordBase32.isValid('7Z', { variant: 'ulid', strict: true });
// @ts-expect-error strict mode is only valid for the crockford variant.
CrockfordBase32.isValid('7Z', { variant: 'ulid', strict: false });
// @ts-expect-error isValid does not take asNumber.
CrockfordBase32.isValid('ZW', { asNumber: true });

// canonicalize() is crockford-only, takes checksum and strict, and returns a
// string.
const canonicalDefault = CrockfordBase32.canonicalize('zw');
const canonicalEmptyOptions = CrockfordBase32.canonicalize('zw', {});
const canonicalChecksum = CrockfordBase32.canonicalize('zw~', {
  checksum: true,
});
const canonicalStrict = CrockfordBase32.canonicalize('zw', { strict: true });
const canonicalCrockford = CrockfordBase32.canonicalize('zw~', {
  variant: 'crockford',
  checksum: someBoolean,
  strict: someBoolean,
});

type CanonicalizeDefaultReturnsString = Assert<
  IsExact<typeof canonicalDefault, string>
>;
type CanonicalizeEmptyOptionsReturnsString = Assert<
  IsExact<typeof canonicalEmptyOptions, string>
>;
type CanonicalizeChecksumReturnsString = Assert<
  IsExact<typeof canonicalChecksum, string>
>;
type CanonicalizeStrictReturnsString = Assert<
  IsExact<typeof canonicalStrict, string>
>;
type CanonicalizeCrockfordReturnsString = Assert<
  IsExact<typeof canonicalCrockford, string>
>;

// @ts-expect-error canonicalize does not support the ulid variant.
CrockfordBase32.canonicalize('7Z', { variant: 'ulid' });
// @ts-expect-error canonicalize does not take asNumber.
CrockfordBase32.canonicalize('ZW', { asNumber: true });

type CheckSymbolErrorIsError = Assert<
  InvalidCheckSymbolError extends Error ? true : false
>;
type ChecksumErrorIsError = Assert<
  InvalidChecksumError extends Error ? true : false
>;
type NonCanonicalInputErrorIsError = Assert<
  NonCanonicalInputError extends Error ? true : false
>;

type BaseErrorIsError = Assert<
  CrockfordBase32Error extends Error ? true : false
>;
type InvalidCharacterErrorIsBaseError = Assert<
  InvalidCharacterError extends CrockfordBase32Error ? true : false
>;
type CheckSymbolErrorIsBaseError = Assert<
  InvalidCheckSymbolError extends CrockfordBase32Error ? true : false
>;
type ChecksumErrorIsBaseError = Assert<
  InvalidChecksumError extends CrockfordBase32Error ? true : false
>;
type NonCanonicalInputErrorIsBaseError = Assert<
  NonCanonicalInputError extends CrockfordBase32Error ? true : false
>;
type InvalidCharacterErrorCharacterIsString = Assert<
  IsExact<InvalidCharacterError['character'], string>
>;
type InvalidCharacterErrorIndexIsNumber = Assert<
  IsExact<InvalidCharacterError['index'], number>
>;

declare const invalidCharacterError: InvalidCharacterError;
// @ts-expect-error character is readonly.
invalidCharacterError.character = 'x';
// @ts-expect-error index is readonly.
invalidCharacterError.index = 0;

type InvalidCheckSymbolErrorCharacterIsNullableString = Assert<
  IsExact<InvalidCheckSymbolError['character'], string | null>
>;

declare const invalidCheckSymbolError: InvalidCheckSymbolError;
// @ts-expect-error character is readonly.
invalidCheckSymbolError.character = 'x';

// The incremental encoder and decoder are crockford-only. The encoder takes
// Uint8Array chunks and returns strings; the decoder takes strings and returns
// plain Uint8Arrays (not Buffers), so the API carries over to the browser.
const encoder = CrockfordBase32.createEncoder();
const encoderChecksum = CrockfordBase32.createEncoder({ checksum: true });
const encoderCrockford = new CrockfordBase32Encoder({ variant: 'crockford' });
const encoderUpdate = encoder.update(new Uint8Array([0xff]));
const encoderUpdateBuffer = encoder.update(payload);
const encoderFinish = encoder.finish();

type CreateEncoderReturnsEncoder = Assert<
  IsExact<typeof encoder, CrockfordBase32Encoder>
>;
type CreateEncoderChecksumReturnsEncoder = Assert<
  IsExact<typeof encoderChecksum, CrockfordBase32Encoder>
>;
type EncoderConstructorReturnsEncoder = Assert<
  IsExact<typeof encoderCrockford, CrockfordBase32Encoder>
>;
type EncoderUpdateReturnsString = Assert<IsExact<typeof encoderUpdate, string>>;
type EncoderUpdateBufferReturnsString = Assert<
  IsExact<typeof encoderUpdateBuffer, string>
>;
type EncoderFinishReturnsString = Assert<IsExact<typeof encoderFinish, string>>;

// @ts-expect-error the encoder does not support the ulid variant.
CrockfordBase32.createEncoder({ variant: 'ulid' });
// @ts-expect-error the encoder has no strict option.
CrockfordBase32.createEncoder({ strict: true });
// @ts-expect-error the encoder takes bytes, not strings.
encoder.update('ff');
// @ts-expect-error the encoder takes bytes, not numbers.
encoder.update(255);

const decoder = CrockfordBase32.createDecoder();
const decoderStrict = CrockfordBase32.createDecoder({
  checksum: true,
  strict: true,
});
const decoderCrockford = new CrockfordBase32Decoder({ variant: 'crockford' });
const decoderUpdate = decoder.update('ZW');
const decoderFinish = decoder.finish();

type CreateDecoderReturnsDecoder = Assert<
  IsExact<typeof decoder, CrockfordBase32Decoder>
>;
type CreateDecoderStrictReturnsDecoder = Assert<
  IsExact<typeof decoderStrict, CrockfordBase32Decoder>
>;
type DecoderConstructorReturnsDecoder = Assert<
  IsExact<typeof decoderCrockford, CrockfordBase32Decoder>
>;
type DecoderUpdateReturnsUint8Array = Assert<
  IsExact<typeof decoderUpdate, Uint8Array>
>;
type DecoderFinishReturnsUint8Array = Assert<
  IsExact<typeof decoderFinish, Uint8Array>
>;

// @ts-expect-error the decoder does not support the ulid variant.
CrockfordBase32.createDecoder({ variant: 'ulid' });
// @ts-expect-error the decoder has no asNumber option.
CrockfordBase32.createDecoder({ asNumber: true });
// @ts-expect-error the decoder takes strings, not bytes.
decoder.update(payload);
