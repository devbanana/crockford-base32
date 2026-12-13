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

const MAX_FILE_BYTES = 10 * 1024 * 1024;
// A decimal integer for more bytes than this is unreadable and slow to compute.
const MAX_NUMBER_BYTES = 1024;

const fileTooLarge = 'Files over 10 MB are not supported';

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
    if (file === null || file.bytes.length === 0) {
      return null;
    }
    return file.bytes.length > MAX_FILE_BYTES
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
  let bytes: Buffer;
  if (typeof parsed === 'bigint') {
    const hex = parsed.toString(16);
    bytes = Buffer.from(hex.length % 2 === 0 ? hex : `0${hex}`, 'hex');
  } else {
    bytes = parsed;
  }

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

function formatBytes(bytes: Buffer, to: PlaygroundState['format']): string {
  if (bytes.length === 0 || to === 'file') {
    return '';
  }
  if (to === 'hex') {
    return (bytes.toString('hex').toUpperCase().match(/../g) ?? []).join(' ');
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

function decode(state: PlaygroundState): RunResult | null {
  const { input } = state;
  if (input === '') {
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
    return error instanceof InvalidCharacterError
      ? {
          ok: false,
          name: error.name,
          message: error.message,
          highlight: {
            start: error.index,
            end: error.index + error.character.length,
          },
        }
      : { ok: false, name: error.name, message: error.message };
  }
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
  const before = Array.from(input.slice(0, highlight.start));
  const after = Array.from(input.slice(highlight.end));
  const keptBefore = before.slice(-EXCERPT_CONTEXT).join('');
  const keptAfter = after.slice(0, EXCERPT_CONTEXT).join('');
  return {
    before: before.length > EXCERPT_CONTEXT ? `…${keptBefore}` : keptBefore,
    mark: input.slice(highlight.start, highlight.end),
    after: after.length > EXCERPT_CONTEXT ? `${keptAfter}…` : keptAfter,
    position: before.length + 1,
  };
}

/** The file name offered when saving the output. */
export function downloadName(state: PlaygroundState): string {
  if (state.mode === 'decode') {
    return 'decoded.bin';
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
    return state.input === ''
      ? null
      : `CrockfordBase32.decode(${quote(state.input)}${suffix})`;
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

export function toHash(state: PlaygroundState): string {
  const params = new URLSearchParams({
    mode: state.mode,
    variant: state.variant,
    format: state.format,
    input:
      state.mode === 'encode' && state.format === 'file' ? '' : state.input,
  });
  if (state.checksum) {
    params.set('checksum', '1');
  }
  if (state.strict) {
    params.set('strict', '1');
  }
  return params.toString();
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
  return {
    mode,
    variant: choice(
      params.get('variant'),
      ['crockford', 'ulid'],
      defaultState.variant,
    ),
    format,
    input:
      mode === 'encode' && format === 'file'
        ? ''
        : params.get('input') ?? defaultState.input,
    file: null,
    checksum: params.get('checksum') === '1',
    strict: params.get('strict') === '1',
  };
}
