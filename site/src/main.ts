import {
  fromHash,
  PlaygroundState,
  run,
  RunResult,
  toHash,
} from './playground';

const SYMBOLS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CHECK_SYMBOLS = '*~$=U';
// Letters left out of the alphabet, and what decoding reads them as.
const EXCLUDED: Record<string, string> = { I: '1', L: '1', O: '0', U: '' };

const form = document.getElementById('form') as HTMLFormElement;
const inputEl = document.getElementById('input') as HTMLTextAreaElement;
const inputLabel = document.getElementById('input-label') as HTMLLabelElement;
const resultEl = document.getElementById('result') as HTMLElement;
const hintEl = document.getElementById('hint') as HTMLElement;
const formatGroup = document.getElementById('format-group') as HTMLElement;
const strictSwitch = document.getElementById('strict-switch') as HTMLElement;
const cellsEl = document.getElementById('cells') as HTMLOListElement;
const checkCellsEl = document.getElementById('check-cells') as HTMLOListElement;
const alphabetNote = document.getElementById('alphabet-note') as HTMLElement;

const radios = (name: string) =>
  Array.from(form.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`));
const checkbox = (name: string) =>
  form.querySelector<HTMLInputElement>(
    `input[name="${name}"]`,
  ) as HTMLInputElement;

const PLACEHOLDERS = {
  text: 'Hello',
  hex: '48 65 6c 6c 6f',
  number: '310939249775',
  decode: '91JP-RV3F',
};
const LABELS = {
  text: 'Text to encode',
  hex: 'Hex bytes to encode',
  number: 'Integer to encode',
  decode: 'Base32 string to decode',
};

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

// ---- Alphabet ---------------------------------------------------------

const cellFor = new Map<string, HTMLLIElement>();

function buildAlphabet(): void {
  for (const ch of '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
    const excluded = ch in EXCLUDED;
    const value = excluded
      ? EXCLUDED[ch] === ''
        ? 'unused'
        : `reads as ${EXCLUDED[ch]}`
      : String(SYMBOLS.indexOf(ch));
    const cell = el(
      'li',
      {
        className: excluded ? 'cell excluded' : 'cell',
        title: excluded ? `${ch} ${value}` : `${ch} = ${value}`,
      },
      el('span', { className: 'glyph' }, ch),
      el(
        'span',
        { className: 'value' },
        excluded ? EXCLUDED[ch] || '–' : value,
      ),
    );
    cellFor.set(ch, cell);
    cellsEl.append(cell);
  }
  CHECK_SYMBOLS.split('').forEach((ch, i) => {
    checkCellsEl.append(
      el(
        'li',
        { className: 'cell', title: `${ch} = ${32 + i} (check symbol only)` },
        el('span', { className: 'glyph' }, ch),
        el('span', { className: 'value' }, String(32 + i)),
      ),
    );
  });
}

function litSymbols(state: PlaygroundState, result: RunResult | null): string {
  if (!result || !result.ok) return '';
  if (result.mode === 'encode') {
    // A trailing check symbol isn't part of the data alphabet.
    return state.checksum && state.variant === 'crockford'
      ? result.output.slice(0, -1)
      : result.output;
  }
  const typed = typedSymbols(state.input);
  return state.checksum && state.variant === 'crockford'
    ? typed.slice(0, -1)
    : typed;
}

// Decoding ignores case and hyphens, so the grid does too. I, L, and O are
// kept as typed: their crossed-out cells show what they read as.
function typedSymbols(input: string): string {
  return input.toUpperCase().replace(/-/g, '');
}

function renderAlphabet(
  state: PlaygroundState,
  result: RunResult | null,
): void {
  const lit = new Set(litSymbols(state, result));
  for (const [ch, cell] of cellFor) {
    // U is never valid data, so it only lights as a check symbol.
    cell.classList.toggle('lit', lit.has(ch) && ch !== 'U');
  }

  const checksum = state.checksum && state.variant === 'crockford';
  checkCellsEl.hidden = !checksum;
  let checkSymbol = '';
  if (checksum && result?.ok) {
    checkSymbol =
      result.mode === 'encode'
        ? result.output.slice(-1)
        : typedSymbols(state.input).slice(-1);
  }
  for (const cell of Array.from(checkCellsEl.children)) {
    const glyph = cell.querySelector('.glyph')?.textContent;
    cell.classList.toggle('lit', glyph === checkSymbol);
  }
  // A check symbol in the 0–31 range is an ordinary alphabet symbol, or one of
  // the crossed-out aliases for one.
  if (checkSymbol !== '' && checkSymbol !== 'U') {
    cellFor.get(checkSymbol)?.classList.add('lit');
  }

  alphabetNote.textContent = checksum
    ? 'A check symbol (the value mod 37) is added at the end. It can be any symbol above, or one of * ~ $ = U for 32–36.'
    : 'Decoding ignores case and hyphens, and reads I and L as 1 and O as 0. U is never used.';
}

// ---- State <-> form ---------------------------------------------------

function readForm(): PlaygroundState {
  const pick = <T extends string>(name: string) =>
    radios(name).find(r => r.checked)?.value as T;
  return {
    mode: pick('mode'),
    variant: pick('variant'),
    format: pick('format'),
    input: inputEl.value,
    checksum: checkbox('checksum').checked,
    strict: checkbox('strict').checked,
  };
}

function writeForm(state: PlaygroundState): void {
  for (const name of ['mode', 'variant', 'format'] as const) {
    for (const r of radios(name)) r.checked = r.value === state[name];
  }
  checkbox('checksum').checked = state.checksum;
  checkbox('strict').checked = state.strict;
  inputEl.value = state.input;
}

// ---- Rendering --------------------------------------------------------

// navigator.clipboard only exists in secure contexts (HTTPS, localhost), so
// fall back to the older selection-based copy elsewhere.
async function copyText(text: string): Promise<void> {
  if (navigator.clipboard) {
    await navigator.clipboard.writeText(text);
    return;
  }
  // Selecting the scratch textarea moves focus; put it back afterwards, or
  // keyboard users are left at the end of the page.
  const previous = document.activeElement as HTMLElement | null;
  const scratch = el('textarea', { value: text, readOnly: true });
  scratch.style.position = 'fixed';
  scratch.style.opacity = '0';
  document.body.append(scratch);
  scratch.select();
  const copied = document.execCommand('copy');
  scratch.remove();
  previous?.focus();
  if (!copied) throw new Error('Copy was refused');
}

function copyButton(text: string): HTMLButtonElement {
  const button = el('button', { type: 'button', textContent: 'Copy' });
  let reset: number | undefined;
  button.addEventListener('click', () => {
    const show = (label: string) => {
      button.textContent = label;
      window.clearTimeout(reset);
      reset = window.setTimeout(() => (button.textContent = 'Copy'), 1500);
    };
    copyText(text).then(
      () => show('Copied'),
      () => show("Couldn't copy"),
    );
  });
  return button;
}

function fact(term: string, value: string | null, absent = ''): Node[] {
  const dd =
    value === null
      ? el('dd', { className: 'absent' }, absent)
      : el(
          'dd',
          {},
          value === '' ? el('span', { className: 'absent' }, '(empty)') : value,
        );
  return [el('dt', {}, term), dd];
}

let renderedKey = '';

function renderResult(state: PlaygroundState, result: RunResult | null): void {
  // Leave the DOM alone when nothing visible changed, so a re-run can't swap
  // out the Copy button mid-click.
  const key = JSON.stringify([state.mode, state.input, result]);
  if (key === renderedKey) return;
  renderedKey = key;
  resultEl.replaceChildren();

  if (result === null) {
    resultEl.append(
      el(
        'p',
        { className: 'empty' },
        state.mode === 'encode'
          ? 'Type something above to see it encoded.'
          : 'Type or paste a Base32 string above to decode it.',
      ),
    );
    return;
  }

  if (!result.ok) {
    const box = el(
      'div',
      { className: 'error' },
      el('h2', {}, result.name ?? "Can't read this input"),
      el('p', {}, result.message),
    );
    if (result.highlight) {
      const { start, end } = result.highlight;
      box.append(
        el(
          'p',
          { className: 'echo' },
          state.input.slice(0, start),
          el('mark', {}, state.input.slice(start, end)),
          state.input.slice(end),
        ),
      );
    }
    resultEl.append(box);
    return;
  }

  if (result.mode === 'encode') {
    resultEl.append(
      el(
        'div',
        { className: 'encoded' },
        el('output', {}, result.output),
        copyButton(result.output),
      ),
    );
    return;
  }

  const bytes = `${result.byteLength} ${
    result.byteLength === 1 ? 'byte' : 'bytes'
  }`;
  resultEl.append(
    el(
      'dl',
      { className: 'facts' },
      ...fact('Hex', result.hex.replace(/(..)(?!$)/g, '$1 ')),
      ...fact('Text', result.text, 'Not printable UTF-8'),
      ...fact('Integer', result.number),
      ...fact('Length', bytes),
      ...(result.canonical === null
        ? []
        : fact('Canonical form', result.canonical)),
    ),
  );
}

function renderControls(state: PlaygroundState): void {
  const encode = state.mode === 'encode';
  const ulid = state.variant === 'ulid';
  formatGroup.hidden = !encode;
  strictSwitch.hidden = encode;
  checkbox('checksum').disabled = ulid;
  checkbox('strict').disabled = ulid;

  const key = encode ? state.format : 'decode';
  inputLabel.textContent = LABELS[key];
  inputEl.placeholder = PLACEHOLDERS[key];

  const hints: string[] = [];
  if (ulid) {
    hints.push(
      'ULID uses the bit layout of ULID identifiers, padding at the front instead of the end. Checksum and strict mode only apply to Crockford.',
    );
  } else if (!encode && state.strict) {
    hints.push(
      'Strict mode accepts only exactly what encode would produce, apart from case, hyphens, and I/L/O.',
    );
  }
  hintEl.textContent = hints.join(' ');
  hintEl.hidden = hints.length === 0;
}

let lastResult: RunResult | null = null;

function update(): void {
  const state = readForm();
  const result = run(state);
  lastResult = result;
  renderControls(state);
  renderResult(state, result);
  renderAlphabet(state, result);

  const hash = toHash(state).replace(/^#/, '');
  const url =
    hash === defaultHash ? location.pathname + location.search : `#${hash}`;
  history.replaceState(null, '', url);
}

const defaultHash = toHash(fromHash('')).replace(/^#/, '');

function utf8Hex(text: string): string {
  return Array.from(new TextEncoder().encode(text), byte =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

// Switching mode carries a successful result across, so a round trip is one click.
function onModeChange(previous: PlaygroundState): void {
  const result = lastResult;
  if (result?.ok && result.mode === 'encode') {
    inputEl.value = result.output;
  } else if (result?.ok && result.mode === 'decode') {
    // The textarea turns CR and CRLF into LF, and TextDecoder drops a leading
    // BOM, so the text shown may not re-encode to the same bytes. Use it only
    // when it does; hex always round-trips.
    let format: 'text' | 'hex' = 'hex';
    if (result.text !== null && result.text !== '') {
      inputEl.value = result.text;
      if (utf8Hex(inputEl.value) === result.hex) format = 'text';
    }
    if (format === 'hex') inputEl.value = result.hex;
    for (const r of radios('format')) r.checked = r.value === format;
  } else if (previous.input !== '') {
    inputEl.value = '';
  }
}

// ---- Wiring -----------------------------------------------------------

buildAlphabet();
writeForm(fromHash(location.hash));

let current = readForm();
form.addEventListener('input', event => {
  const target = event.target as HTMLInputElement;
  if (target.name === 'mode') onModeChange(current);
  current = readForm();
  update();
});
// Base32 strings are one line; Enter shouldn't add a character that can't decode.
inputEl.addEventListener('keydown', event => {
  if (event.key === 'Enter' && readForm().mode === 'decode')
    event.preventDefault();
});
window.addEventListener('hashchange', () => {
  writeForm(fromHash(location.hash));
  current = readForm();
  update();
});

update();
