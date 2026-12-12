import {
  BitPart,
  byteCaption,
  DataSymbol,
  describeSymbol,
  ExplainedSymbol,
  hexOf,
} from './describe';
import { explain, Explanation } from './explain';
import {
  fromHash,
  PlaygroundState,
  run,
  RunResult,
  snippet,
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
const explainerEl = document.getElementById('explainer') as HTMLElement;
const explainerNote = document.getElementById('explainer-note') as HTMLElement;
const explainerBody = document.getElementById('explainer-body') as HTMLElement;
const pickerLegend = document.getElementById('picker-legend') as HTMLElement;
const symbolsEl = document.getElementById('symbols') as HTMLElement;
const diagramEl = document.getElementById('diagram') as HTMLElement;
let explanationText = document.getElementById(
  'explanation-text',
) as HTMLElement;
const codeEl = document.getElementById('code') as HTMLElement;
const snippetEl = document.getElementById('snippet') as HTMLElement;
const snippetCopy = document.getElementById('snippet-copy') as HTMLElement;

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

// Lights the cell for the symbol being explained. Case is ignored, as it is
// when decoding. I, L, and O are kept as typed: their crossed-out cells show
// what they read as.
function renderAlphabet(
  state: PlaygroundState,
  symbol: ExplainedSymbol | null,
): void {
  const typed = symbol === null ? '' : symbol.typed.toUpperCase();
  for (const [ch, cell] of cellFor) {
    // U is never valid data, so it only lights as a check symbol.
    cell.classList.toggle('lit', ch === typed && ch !== 'U');
  }

  const checksum = state.checksum && state.variant === 'crockford';
  checkCellsEl.hidden = !checksum;
  for (const cell of Array.from(checkCellsEl.children)) {
    const glyph = cell.querySelector('.glyph')?.textContent;
    cell.classList.toggle('lit', symbol?.kind === 'check' && glyph === typed);
  }

  alphabetNote.textContent = checksum
    ? 'A check symbol (the value mod 37) is added at the end. It can be any symbol above, or one of * ~ $ = U for 32–36.'
    : 'Decoding ignores case and hyphens, and reads I and L as 1 and O as 0. U is never used.';
}

// ---- Symbol by symbol -------------------------------------------------

// Past this many symbols nobody steps through one at a time, and building a
// control for each would only slow typing down.
const MAX_EXPLAINED = 1024;

let explanation: Explanation | null = null;
let selected = 0;
let explainerKey = '';

function bitCells(bits: string, className: (index: number) => string) {
  return bits
    .split('')
    .map((bit, i) => el('span', { className: className(i) }, bit));
}

function byteBox(index: number, part: BitPart & { kind: 'byte' }): HTMLElement {
  const byte = (explanation as Explanation).bytes[index];
  const caption = byteCaption(byte);
  const end = part.start + part.bits.length;
  const label = el('div', { className: 'byte-label' }, `byte ${index + 1}`);
  if (caption !== null) label.append(' · ', el('b', {}, caption));
  return el(
    'div',
    { className: 'byte' },
    label,
    el(
      'div',
      { className: 'bits' },
      ...bitCells(byte.value.toString(2).padStart(8, '0'), i =>
        i >= part.start && i < end ? 'bit used' : 'bit',
      ),
    ),
    el('div', { className: 'byte-hex' }, hexOf(byte.value)),
  );
}

function paddingBox(bits: string, fate: string): HTMLElement {
  return el(
    'div',
    { className: 'byte' },
    el('div', { className: 'byte-label' }, 'padding'),
    el('div', { className: 'bits' }, ...bitCells(bits, () => 'bit pad')),
    el('div', { className: 'byte-hex' }, fate),
  );
}

function step(text: string): HTMLElement {
  return el('span', { className: 'step' }, text);
}

function dataDiagram(symbol: DataSymbol, mode: 'encode' | 'decode'): Node[] {
  const bytes = el(
    'div',
    { className: 'bytes' },
    ...symbol.parts.map(part =>
      part.kind === 'byte'
        ? byteBox(part.index, part)
        : paddingBox(part.bits, mode === 'encode' ? 'added' : 'dropped'),
    ),
  );
  // The symbol's own five bits, with any padding among them marked.
  const padded = symbol.parts.flatMap(part =>
    part.bits.split('').map(() => part.kind === 'padding'),
  );
  const group = el(
    'div',
    { className: 'bits' },
    ...bitCells(symbol.bits, i => (padded[i] ? 'bit pad' : 'bit used')),
  );
  const number = el('span', { className: 'number' }, String(symbol.value));
  const glyph = el('span', { className: 'glyph' }, symbol.typed);
  const arrow = el('div', { className: 'flow' }, '↓');
  return mode === 'encode'
    ? [
        bytes,
        arrow,
        el(
          'div',
          { className: 'group' },
          group,
          step('='),
          number,
          step('→'),
          glyph,
        ),
      ]
    : [
        el(
          'div',
          { className: 'group' },
          glyph,
          step('→'),
          number,
          step('='),
          group,
        ),
        arrow,
        bytes,
      ];
}

function checkDiagram(symbol: ExplainedSymbol, byteCount: number): Node[] {
  const bytes = byteCount === 1 ? '1 byte' : `${byteCount} bytes`;
  return [
    el(
      'div',
      { className: 'group' },
      step(`${bytes} as one number`),
      step('mod 37 ='),
      el('span', { className: 'number' }, String(symbol.value)),
      step('→'),
      el('span', { className: 'glyph' }, symbol.typed),
    ),
  ];
}

// `announce` is for a selection the reader made: it changes the text inside
// the live region so a screen reader speaks it. A re-render caused by typing
// swaps in a fresh region instead, which stays quiet and leaves the result
// as the only thing announced.
function showSymbol(state: PlaygroundState, announce: boolean): void {
  if (explanation === null || explanation.symbols.length === 0) {
    renderAlphabet(state, null);
    return;
  }
  const symbol = explanation.symbols[selected];
  diagramEl.replaceChildren(
    ...(symbol.kind === 'check'
      ? checkDiagram(symbol, explanation.bytes.length)
      : dataDiagram(symbol, state.mode)),
  );

  const text = describeSymbol(explanation, selected, state.mode);
  if (announce) {
    explanationText.textContent = text;
  } else {
    const fresh = el('p', { className: 'explanation-text', textContent: text });
    fresh.setAttribute('aria-live', 'polite');
    explanationText.replaceWith(fresh);
    explanationText = fresh;
  }
  renderAlphabet(state, symbol);
}

function symbolPicker(state: PlaygroundState, symbols: ExplainedSymbol[]) {
  const nodes: Node[] = [];
  let next = 0;
  symbols.forEach((symbol, i) => {
    // Decode input can hold hyphens, which sit between symbols unselectable.
    if (state.mode === 'decode') {
      for (; next < symbol.position; next++) {
        const gap = el(
          'span',
          { className: 'sym-gap' },
          state.input.charAt(next),
        );
        gap.setAttribute('aria-hidden', 'true');
        nodes.push(gap);
      }
      next = symbol.position + 1;
    }
    const radio = el('input', {
      type: 'radio',
      name: 'explained-symbol',
      value: String(i),
      checked: i === selected,
    });
    if (symbol.kind === 'check') {
      radio.setAttribute('aria-label', `${symbol.typed}, check symbol`);
    }
    nodes.push(
      el(
        'label',
        { className: symbol.kind === 'check' ? 'sym check' : 'sym' },
        radio,
        el('span', {}, symbol.typed),
      ),
    );
  });
  return nodes;
}

function renderExplainer(
  state: PlaygroundState,
  result: RunResult | null,
): void {
  const ok = result?.ok === true;
  const key = JSON.stringify([
    state.mode,
    state.variant,
    state.format,
    state.checksum,
    state.input,
    ok,
  ]);
  if (key === explainerKey) return;
  explainerKey = key;

  // Count the symbols the picker would show: hyphens in decode input aren't
  // symbols. Valid input is otherwise one symbol per character.
  const size = !result?.ok
    ? 0
    : result.mode === 'encode'
    ? result.output.length
    : state.input.replace(/-/g, '').length;
  const tooLong = size > MAX_EXPLAINED;
  explanation = ok && !tooLong ? explain(state) : null;
  const count = explanation === null ? 0 : explanation.symbols.length;

  explainerEl.hidden = !ok || (!tooLong && count === 0);
  explainerNote.hidden = !tooLong;
  explainerBody.hidden = count === 0;
  if (explanation === null || count === 0) {
    symbolsEl.replaceChildren();
    showSymbol(state, false);
    return;
  }

  selected = Math.min(selected, count - 1);
  pickerLegend.textContent =
    state.mode === 'encode'
      ? 'Pick a symbol to see which bits made it.'
      : 'Pick a symbol to see where its bits go.';
  symbolsEl.replaceChildren(...symbolPicker(state, explanation.symbols));
  showSymbol(state, false);
}

// ---- Code -------------------------------------------------------------

const IMPORT_LINE = "import { CrockfordBase32 } from 'crockford-base32';";
let snippetKey: string | null = '';

function renderSnippet(state: PlaygroundState): void {
  const code = snippet(state);
  if (code === snippetKey) return;
  snippetKey = code;
  codeEl.hidden = code === null;
  if (code === null) return;

  const text = `${IMPORT_LINE}\n\n${code};`;
  snippetEl.textContent = text;
  snippetCopy.replaceChildren(copyButton(text));
  // A long snippet scrolls inside its box, which then has to take focus for
  // the keyboard to scroll it.
  if (snippetEl.scrollHeight > snippetEl.clientHeight) {
    snippetEl.tabIndex = 0;
  } else {
    snippetEl.removeAttribute('tabindex');
  }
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
  renderExplainer(state, result);
  renderSnippet(state);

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
// The picker's radios sit outside the form, so they don't re-run the encoder.
symbolsEl.addEventListener('change', event => {
  selected = Number((event.target as HTMLInputElement).value);
  showSymbol(readForm(), true);
});
// Radios already move with the arrow keys; Home and End reach the ends of a
// long string.
symbolsEl.addEventListener('keydown', event => {
  if (event.key !== 'Home' && event.key !== 'End') return;
  const radios = symbolsEl.querySelectorAll<HTMLInputElement>('input');
  const target = radios[event.key === 'Home' ? 0 : radios.length - 1];
  event.preventDefault();
  target.focus();
  if (!target.checked) target.click();
});
window.addEventListener('hashchange', () => {
  writeForm(fromHash(location.hash));
  current = readForm();
  update();
});

update();
