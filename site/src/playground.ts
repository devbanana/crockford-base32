import { Buffer } from 'buffer';
import {
  CrockfordBase32,
  CrockfordBase32Error,
  InvalidCharacterError,
} from '../../src/index';

export type PlaygroundState = {
  mode: 'encode' | 'decode';
  variant: 'crockford' | 'ulid';
  format: 'text' | 'hex' | 'number' | 'file';
  /** Where decoding reads its Base32 from. */
  source: 'text' | 'file';
  input: string;
  file: { name: string; bytes: Uint8Array } | null;
  checksum: boolean;
  strict: boolean;
};

export type RunResult =
  | { ok: true; mode: 'encode'; output: string }
  | {
      ok: true;
      mode: 'decode';
      hex: string;
      text: string | null;
      number: string | null;
      byteLength: number;
      canonical: string | null;
    }
  | {
      ok: false;
      name: string | null;
      message: string;
      highlight?: { start: number; end: number };
    };

export const defaultState: PlaygroundState = {
  mode: 'encode',
  variant: 'crockford',
  format: 'text',
  source: 'text',
  input: '',
  file: null,
  checksum: false,
  strict: false,
};

// The root tsconfig has no DOM lib; declare just the browser globals used here.
declare class TextDecoder {
  constructor(label: string, options: { fatal: boolean; ignoreBOM: boolean });
  decode(input: Uint8Array): string;
}
declare class URLSearchParams {
  constructor(init: string | Record<string, string>);
  get(name: string): string | null;
  set(name: string, value: string): void;
  toString(): string;
}

type InputError = { error: string };

const MAX_BINARY_BYTES = 10 * 1024 * 1024;
// A decimal integer for more bytes than this is unreadable and slow to compute.
const MAX_NUMBER_BYTES = 1024;

const MAX_DECODE_FILE_BYTES = 20 * 1024 * 1024;

const fileTooLarge = 'Files over 10 MiB are not supported';
const decodeFileTooLarge = 'Files over 20 MiB are not supported';
const fileNotText =
  'This file is binary and does not contain valid Base32 text to decode.';

/** The chosen file, but only while the file format is selected. */
function selectedFile(state: PlaygroundState): PlaygroundState['file'] {
  return state.format === 'file' ? state.file : null;
}

// Tab, newline, and carriage return are the only control characters text may hold.
// eslint-disable-next-line no-control-regex
const controlCharacters = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

function parseInput(
  state: PlaygroundState,
): Buffer | bigint | InputError | null {
  const { format, input } = state;

  if (format === 'file') {
    const { file } = state;
    if (file === null) {
      return null;
    }
    return file.bytes.length > MAX_BINARY_BYTES
      ? { error: fileTooLarge }
      : Buffer.from(file.bytes);
  }

  if (format === 'text') {
    return input === '' ? null : Buffer.from(input, 'utf8');
  }

  if (format === 'number') {
    const trimmed = input.trim();
    if (trimmed === '') {
      return null;
    }
    if (!/^\d+$/.test(trimmed)) {
      return { error: 'Enter a non-negative decimal integer' };
    }
    return BigInt(trimmed);
  }

  const hex = input.replace(/\s+/g, '').replace(/^0x/i, '');
  if (hex === '') {
    return null;
  }
  if (!/^[0-9a-f]+$/i.test(hex)) {
    return { error: 'Hex input may only contain 0-9 and a-f' };
  }
  if (hex.length % 2 !== 0) {
    return { error: 'Hex input needs an even number of digits' };
  }
  return Buffer.from(hex, 'hex');
}

/** Parsed input as bytes: an integer as its fewest big-endian bytes. */
function bytesOf(parsed: Buffer | bigint): Buffer {
  if (typeof parsed !== 'bigint') {
    return parsed;
  }
  const hex = parsed.toString(16);
  return Buffer.from(hex.length % 2 === 0 ? hex : `0${hex}`, 'hex');
}

/**
 * Rewrites the input in another format so the encoded output stays the same.
 * Returns '' when the bytes cannot be shown exactly in the new format.
 */
export function convertInput(
  input: string,
  from: PlaygroundState['format'],
  to: PlaygroundState['format'],
): string {
  if (from === to) {
    return input;
  }

  const parsed = parseInput({ ...defaultState, format: from, input });
  if (parsed === null || (typeof parsed === 'object' && 'error' in parsed)) {
    return '';
  }
  const bytes = bytesOf(parsed);

  return formatBytes(bytes, to);
}

// Larger files are not worth rewriting into the input box.
const MAX_CONVERTED_BYTES = 100 * 1024;

/**
 * Shows a file's bytes as input in another format so the encoded output stays
 * the same. Returns '' when the bytes cannot be shown exactly or are too large.
 */
export function convertFile(
  bytes: Uint8Array,
  to: PlaygroundState['format'],
): string {
  return bytes.length > MAX_CONVERTED_BYTES
    ? ''
    : formatBytes(Buffer.from(bytes), to);
}

export function spacedHex(hex: string): string {
  return hex.replace(/(..)(?!$)/g, '$1 ');
}

function formatBytes(bytes: Buffer, to: PlaygroundState['format']): string {
  if (bytes.length === 0 || to === 'file') {
    return '';
  }
  if (to === 'hex') {
    return spacedHex(bytes.toString('hex').toUpperCase());
  }
  if (to === 'number') {
    // A leading zero byte would be lost, changing the encoded output.
    return bytes.length > MAX_NUMBER_BYTES ||
      (bytes.length > 1 && bytes[0] === 0)
      ? ''
      : BigInt(`0x${bytes.toString('hex')}`).toString();
  }
  const text = decodeText(bytes);
  return text === null || text.includes('\r') ? '' : text;
}

function encode(state: PlaygroundState): RunResult | null {
  const parsed = parseInput(state);
  if (parsed === null) {
    return null;
  }
  if (typeof parsed === 'object' && 'error' in parsed) {
    return { ok: false, name: null, message: parsed.error };
  }

  const output =
    state.variant === 'ulid'
      ? CrockfordBase32.encode(parsed, { variant: 'ulid' })
      : CrockfordBase32.encode(parsed, { checksum: state.checksum });
  return { ok: true, mode: 'encode', output };
}

function decodeText(bytes: Buffer): string | null {
  try {
    const text = new TextDecoder('utf-8', {
      fatal: true,
      ignoreBOM: true,
    }).decode(bytes);
    return controlCharacters.test(text) ? null : text;
  } catch {
    return null;
  }
}

/** A file's text without its byte order mark, or an error if it is not text. */
function readFileText(
  file: NonNullable<PlaygroundState['file']>,
): { text: string } | InputError {
  if (file.bytes.length > MAX_DECODE_FILE_BYTES) {
    return { error: decodeFileTooLarge };
  }
  try {
    const text = new TextDecoder('utf-8', {
      fatal: true,
      ignoreBOM: false,
    }).decode(file.bytes);
    return { text };
  } catch {
    return { error: fileNotText };
  }
}

function readSource(
  state: PlaygroundState,
): { text: string } | InputError | null {
  if (state.source === 'text') {
    return { text: state.input };
  }
  return state.file === null ? null : readFileText(state.file);
}

/** The text being decoded, as the user sees it: typed, or read from the file. */
export function sourceText(state: PlaygroundState): string | null {
  const source = readSource(state);
  return source === null || 'error' in source ? null : source.text;
}

/** The Base32 to decode: a file's text has its surrounding whitespace trimmed. */
export function decodeInput(state: PlaygroundState): string | null {
  const text = sourceText(state);
  return text !== null && state.source === 'file' ? text.trim() : text;
}

function decode(state: PlaygroundState): RunResult | null {
  const source = readSource(state);
  if (source === null) {
    return null;
  }
  if ('error' in source) {
    return { ok: false, name: null, message: source.error };
  }
  const fromFile = state.source === 'file';
  const input = fromFile ? source.text.trim() : source.text;
  if (!fromFile && input === '') {
    return null;
  }

  const ulid = state.variant === 'ulid';
  try {
    const bytes = ulid
      ? CrockfordBase32.decode(input, { variant: 'ulid' })
      : CrockfordBase32.decode(input, {
          checksum: state.checksum,
          strict: state.strict,
        });
    if (fromFile && bytes.length > MAX_BINARY_BYTES) {
      return {
        ok: false,
        name: null,
        message: `This file decodes to ${bytes.length.toLocaleString()} bytes. The limit is 10 MiB (${MAX_BINARY_BYTES.toLocaleString()} bytes).`,
      };
    }
    const hex = bytes.toString('hex').toUpperCase();
    const canonical = ulid
      ? input
      : CrockfordBase32.canonicalize(input, {
          checksum: state.checksum,
        });
    return {
      ok: true,
      mode: 'decode',
      hex,
      text: decodeText(bytes),
      number:
        bytes.length <= MAX_NUMBER_BYTES
          ? BigInt(`0x0${hex}`).toString()
          : null,
      byteLength: bytes.length,
      canonical: canonical === input ? null : canonical,
    };
  } catch (e) {
    // decode() and canonicalize() throw only CrockfordBase32Errors here: the
    // options always match the variant and the input is always a string.
    const error = e as CrockfordBase32Error;
    if (!(error instanceof InvalidCharacterError)) {
      return { ok: false, name: error.name, message: error.message };
    }
    // A file's text was trimmed, so positions shift by the leading whitespace.
    const start = fromFile
      ? source.text.length - source.text.trimStart().length + error.index
      : error.index;
    return {
      ok: false,
      name: error.name,
      message: error.message,
      highlight: { start, end: start + error.character.length },
    };
  }
}

/** Count Unicode code points up to a UTF-16 boundary without copying the prefix. */
export function characterCount(text: string, end = text.length): number {
  let count = 0;
  for (let i = 0; i < end; i++) {
    if ((text.codePointAt(i) as number) > 0xffff) i++;
    count++;
  }
  return count;
}

const EXCERPT_CONTEXT = 20;

/**
 * The part of the input around an error: up to 20 whole characters on each
 * side, with an ellipsis where text was cut, and the 1-based character position.
 */
export function errorExcerpt(
  input: string,
  highlight: { start: number; end: number },
): { before: string; mark: string; after: string; position: number } {
  // A CRLF line break is one character: mark it whole.
  const end =
    input.slice(highlight.start, highlight.end) === '\r' &&
    input[highlight.end] === '\n'
      ? highlight.end + 1
      : highlight.end;
  // Two UTF-16 units per code point suffice even when the whole excerpt is astral.
  const window = 2 * EXCERPT_CONTEXT;
  const before = Array.from(
    input.slice(Math.max(0, highlight.start - window), highlight.start),
  )
    .slice(-EXCERPT_CONTEXT)
    .join('');
  const after = Array.from(input.slice(end, end + window))
    .slice(0, EXCERPT_CONTEXT)
    .join('');
  return {
    before: before.length < highlight.start ? `…${before}` : before,
    mark: input.slice(highlight.start, end),
    after: end + after.length < input.length ? `${after}…` : after,
    position: characterCount(input, highlight.start) + 1,
  };
}

/** The name a Base32 file was most likely made from, or decoded.bin. */
function decodedName(name: string): string {
  const encoded = /^(.+)\.b32\.txt$/i.exec(name);
  if (encoded !== null) {
    return encoded[1];
  }
  // Without .b32, keep the name only if it still has an extension.
  const text = /^(.+)\.txt$/i.exec(name);
  return text !== null && text[1].lastIndexOf('.') > 0
    ? text[1]
    : 'decoded.bin';
}

/** The file name offered when saving the output. */
export function downloadName(state: PlaygroundState): string {
  if (state.mode === 'decode') {
    return state.source === 'file' && state.file !== null
      ? decodedName(state.file.name)
      : 'decoded.bin';
  }
  const file = selectedFile(state);
  return file === null ? 'encoded.txt' : `${file.name}.b32.txt`;
}

/** Runs the playground, or returns null while there is nothing to process. */
export function run(state: PlaygroundState): RunResult | null {
  return state.mode === 'encode' ? encode(state) : decode(state);
}

function quote(text: string): string {
  const escaped = text.replace(
    // eslint-disable-next-line no-control-regex
    /[\\'\u0000-\u001F\u007F\u2028\u2029]/g,
    character => {
      switch (character) {
        case '\\':
        case "'":
          return `\\${character}`;
        case '\n':
          return '\\n';
        case '\r':
          return '\\r';
        case '\t':
          return '\\t';
        default:
          return `\\u${character
            .charCodeAt(0)
            .toString(16)
            .toUpperCase()
            .padStart(4, '0')}`;
      }
    },
  );
  return `'${escaped}'`;
}

/** The library call that does what the playground is showing, or null. */
export function snippet(state: PlaygroundState): string | null {
  const ulid = state.variant === 'ulid';
  const options: string[] = [];
  if (ulid) {
    options.push("variant: 'ulid'");
  } else {
    if (state.checksum) options.push('checksum: true');
    if (state.strict && state.mode === 'decode') options.push('strict: true');
  }
  const suffix = options.length > 0 ? `, { ${options.join(', ')} }` : '';

  if (state.mode === 'decode') {
    const input = decodeInput(state);
    if (input === null || (state.source === 'text' && input === '')) {
      return null;
    }
    const argument =
      state.source === 'file'
        ? `fs.readFileSync(${quote(
            (state.file as { name: string }).name,
          )}, 'utf8').trim()`
        : quote(input);
    return `CrockfordBase32.decode(${argument}${suffix})`;
  }

  const parsed = parseInput(state);
  if (parsed === null || (typeof parsed === 'object' && 'error' in parsed)) {
    return null;
  }
  let argument: string;
  if (state.format === 'file') {
    argument = `fs.readFileSync(${quote(
      (state.file as { name: string }).name,
    )})`;
  } else if (typeof parsed === 'bigint') {
    argument =
      parsed <= BigInt(Number.MAX_SAFE_INTEGER)
        ? parsed.toString()
        : `${parsed.toString()}n`;
  } else if (state.format === 'hex') {
    argument = `Buffer.from(${quote(
      parsed.toString('hex').toUpperCase(),
    )}, 'hex')`;
  } else {
    argument = `Buffer.from(${quote(state.input)})`;
  }
  return `CrockfordBase32.encode(${argument}${suffix})`;
}

/** Whether the input box is out of use because a file is the input. */
function hiddenInput(state: PlaygroundState): boolean {
  return state.mode === 'encode'
    ? state.format === 'file'
    : state.source === 'file';
}

// Past this, a link is too long to share in chat or email. (The hash never
// reaches the server, so server URL limits don't apply.)
const MAX_HASH_LENGTH = 8192;

export function toHash(state: PlaygroundState): string {
  const build = (input: string): string => {
    const params = new URLSearchParams({
      mode: state.mode,
      variant: state.variant,
      format: state.format,
      input,
    });
    if (state.source !== defaultState.source) {
      params.set('source', state.source);
    }
    if (state.checksum) {
      params.set('checksum', '1');
    }
    if (state.strict) {
      params.set('strict', '1');
    }
    return params.toString();
  };

  const hash = build(hiddenInput(state) ? '' : state.input);
  // Keep the settings and drop the input when it would make the hash too long.
  return hash.length > MAX_HASH_LENGTH ? build('') : hash;
}

function choice<T extends string>(
  value: string | null,
  allowed: readonly T[],
  fallback: T,
): T {
  return allowed.find(option => option === value) ?? fallback;
}

export function fromHash(hash: string): PlaygroundState {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const format = choice(
    params.get('format'),
    ['text', 'hex', 'number', 'file'],
    defaultState.format,
  );
  const mode = choice(
    params.get('mode'),
    ['encode', 'decode'],
    defaultState.mode,
  );
  const source = choice(
    params.get('source'),
    ['text', 'file'],
    defaultState.source,
  );
  return {
    mode,
    variant: choice(
      params.get('variant'),
      ['crockford', 'ulid'],
      defaultState.variant,
    ),
    format,
    source,
    input: hiddenInput({ ...defaultState, mode, format, source })
      ? ''
      : params.get('input') ?? defaultState.input,
    file: null,
    checksum: params.get('checksum') === '1',
    strict: params.get('strict') === '1',
  };
}

// Longer bytes are loaded as a file instead of being shown as hex.
const MAX_HEX_BYTES = 125;

/**
 * The state after switching mode, carrying a successful result across so that
 * switching back is one click. Without a result, only the file source is kept.
 */
export function switchMode(
  state: PlaygroundState,
  result: RunResult | null,
): PlaygroundState {
  if (state.mode === 'encode') {
    const toFile = state.format === 'file';
    const next: PlaygroundState = {
      ...state,
      mode: 'decode',
      source: toFile ? 'file' : 'text',
      input: '',
      file: null,
    };
    if (result === null || !result.ok || result.mode !== 'encode') {
      return next;
    }
    return toFile
      ? {
          ...next,
          file: {
            name: downloadName(state),
            bytes: Uint8Array.from(Buffer.from(result.output)),
          },
        }
      : { ...next, input: result.output };
  }

  const fromFile = state.source === 'file';
  const next: PlaygroundState = {
    ...state,
    mode: 'encode',
    format: fromFile ? 'file' : state.format,
    input: '',
    file: null,
  };
  if (result === null || !result.ok || result.mode !== 'decode') {
    return next;
  }
  const bytes = Buffer.from(result.hex, 'hex');
  const asFile = {
    ...next,
    format: 'file' as const,
    file: { name: downloadName(state), bytes: Uint8Array.from(bytes) },
  };
  if (fromFile) {
    return asFile;
  }
  const text = formatBytes(bytes, 'text');
  if (text !== '') {
    return { ...next, format: 'text', input: text };
  }
  return bytes.length <= MAX_HEX_BYTES
    ? { ...next, format: 'hex', input: formatBytes(bytes, 'hex') }
    : asFile;
}

/**
 * The state after choosing another input format. Typed input is rewritten so
 * the encoded output stays the same; a chosen file is kept for coming back.
 */
export function switchFormat(
  state: PlaygroundState,
  format: PlaygroundState['format'],
): PlaygroundState {
  if (format === state.format) {
    return state;
  }
  if (format !== 'file') {
    return {
      ...state,
      format,
      input:
        state.format === 'file'
          ? state.file === null
            ? ''
            : convertFile(state.file.bytes, format)
          : convertInput(state.input, state.format, format),
    };
  }

  const next: PlaygroundState = { ...state, format, input: '' };
  const parsed = parseInput(state);
  if (parsed === null || (typeof parsed === 'object' && 'error' in parsed)) {
    return next;
  }
  const bytes = bytesOf(parsed);
  if (state.file !== null && bytes.equals(state.file.bytes)) {
    return next;
  }
  return {
    ...next,
    file: {
      name: state.format === 'text' ? 'input.txt' : 'input.bin',
      bytes: Uint8Array.from(bytes),
    },
  };
}

/** Names a whitespace or invisible character, or null if it can be seen. */
export function whitespaceName(text: string): string | null {
  if (text === '\t') return 'tab';
  if (text === '\uFEFF') return 'byte order mark';
  if (text === '\u00A0') return 'non-breaking space';
  if (/^(?:\r\n|[\n\r\u2028\u2029])$/.test(text)) return 'line break';
  if (/^\s$/.test(text)) return 'space';
  return null;
}
