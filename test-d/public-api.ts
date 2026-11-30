import { Buffer } from 'buffer';
import {
  CrockfordBase32,
  CrockfordBase32Error,
  InvalidCharacterError,
  InvalidChecksumCharacterError,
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

const verified = CrockfordBase32.verify('ZW~');
type VerifyReturnsBoolean = Assert<IsExact<typeof verified, boolean>>;

const verifiedStrict = CrockfordBase32.verify('ZW~', { strict: true });
const verifiedNotStrict = CrockfordBase32.verify('ZW~', { strict: false });
const verifiedEmptyOptions = CrockfordBase32.verify('ZW~', {});
type VerifyStrictReturnsBoolean = Assert<
  IsExact<typeof verifiedStrict, boolean>
>;
type VerifyNotStrictReturnsBoolean = Assert<
  IsExact<typeof verifiedNotStrict, boolean>
>;
type VerifyEmptyOptionsReturnsBoolean = Assert<
  IsExact<typeof verifiedEmptyOptions, boolean>
>;

// verify() always checks the checksum on the crockford variant; strict is
// its only option.
// @ts-expect-error verify does not take a variant.
CrockfordBase32.verify('ZW~', { variant: 'ulid' });
// @ts-expect-error verify does not take a checksum option.
CrockfordBase32.verify('ZW~', { checksum: false });
// @ts-expect-error verify does not take asNumber.
CrockfordBase32.verify('ZW~', { asNumber: true });

type ChecksumCharacterErrorIsError = Assert<
  InvalidChecksumCharacterError extends Error ? true : false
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
type ChecksumCharacterErrorIsBaseError = Assert<
  InvalidChecksumCharacterError extends CrockfordBase32Error ? true : false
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

type InvalidChecksumCharacterErrorCharacterIsNullableString = Assert<
  IsExact<InvalidChecksumCharacterError['character'], string | null>
>;

declare const invalidChecksumCharacterError: InvalidChecksumCharacterError;
// @ts-expect-error character is readonly.
invalidChecksumCharacterError.character = 'x';
