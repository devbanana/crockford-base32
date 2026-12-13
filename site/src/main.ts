import {
  BitTable,
  bitTable,
  characterName,
  Cursor,
  hexOf,
  Key,
  label as labelFor,
  move,
  Row,
  rowOrder,
  startCursor,
} from './explorer';
import {
  convertInput,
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
const clearEl = document.getElementById('clear') as HTMLButtonElement;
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
const explorerEl = document.getElementById('explorer') as HTMLElement;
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
  hex: '48 65 6C 6C 6F',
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

// Lights the cell for the symbol under the explorer's cursor. Case is ignored, as it is
// when decoding. I, L, and O are kept as typed: their crossed-out cells show
// what they read as.
function renderAlphabet(
  state: PlaygroundState,
  symbol: { kind: string; typed: string } | null,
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

// ---- Bit explorer -----------------------------------------------------

// Past this many symbols nobody walks the bits one by one, and rebuilding the
// rows would only slow typing down.
const MAX_SYMBOLS = 200;
// Symbol and byte boundaries meet every 40 bits (8 symbols, 5 bytes), so
// wrapping there never cuts an item in two.
const BLOCK = 40;
// Columns the check symbol takes after the last bit.
const CHECK_WIDTH = 3;
const ROW_NAMES: Record<Row, string> = {
  symbols: 'Symbols',
  bits: 'Bits',
  bytes: 'Bytes',
};
const ROW_HEIGHTS: Record<Row, string> = {
  symbols: '3rem',
  bits: '2.2rem',
  bytes: '3rem',
};
const KEYS = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
]);

let table: BitTable | null = null;
let tableState: PlaygroundState | null = null;
let cursor: Cursor = { row: 'bytes', bit: 0 };
let explorerKey = '';
const lists = new Map<Row, HTMLElement>();
// The option over each bit, per row. The check symbol sits one past the last
// bit.
const optionAt = new Map<Row, HTMLElement[]>();
// The option whose label currently says how the reader got there.
let movedTo: HTMLElement | null = null;

function clampCursor(t: BitTable, c: Cursor): Cursor {
  const last = t.bits.length - 1;
  const hasCheck = t.symbols[t.symbols.length - 1].kind === 'check';
  const max = c.row === 'symbols' && hasCheck ? last + 1 : last;
  return { row: c.row, bit: Math.min(c.bit, max) };
}

/** The character a byte belongs to, as shown on it: "H", "é 1/2". */
function byteCaption(char: { text: string; index: number; count: number }) {
  const name = characterName(char.text);
  return char.count === 1 ? name : `${name} ${char.index + 1}/${char.count}`;
}

function itemNode(
  className: string,
  face: string,
  detail: string | null = null,
): HTMLElement {
  const node = el('div', { className: `xi ${className}` }, el('b', {}, face));
  if (detail !== null) node.append(el('small', {}, detail));
  return node;
}

function buildExplorer(state: PlaygroundState, t: BitTable): void {
  const total = t.bits.length;
  // ULID lines the bits up with the right edge, so when they wrap, its short
  // block comes first.
  const offset =
    state.variant === 'ulid' && total > BLOCK
      ? (BLOCK - (total % BLOCK)) % BLOCK
      : 0;
  const end = offset + total;
  const hasCheck = t.symbols.some(s => s.kind === 'check');
  const checkColumn =
    (end % BLOCK) + CHECK_WIDTH <= BLOCK ? end : Math.ceil(end / BLOCK) * BLOCK;
  const blocks = Math.ceil(
    (hasCheck ? checkColumn + CHECK_WIDTH : end) / BLOCK,
  );
  const order = rowOrder(t.mode);
  const tracks = order.map(row => ROW_HEIGHTS[row]).join(' ');
  explorerEl.style.setProperty('--rows', `repeat(${blocks}, ${tracks} 0.9rem)`);
  // A single block is only as wide as what it holds, so short input doesn't
  // scroll into empty columns on a phone.
  const used = hasCheck ? checkColumn + CHECK_WIDTH : end;
  explorerEl.style.setProperty(
    '--columns',
    String(blocks === 1 ? used : BLOCK),
  );

  const gridRow = (row: Row, column: number) =>
    String(Math.floor(column / BLOCK) * 4 + order.indexOf(row) + 1);
  const place = (node: HTMLElement, row: Row, column: number, span: number) => {
    node.style.gridColumn = `${(column % BLOCK) + 2} / span ${span}`;
    node.style.gridRow = gridRow(row, column);
  };

  // Row names for every block, for the eye only: each list box has its own.
  const names = el('div', {});
  names.setAttribute('aria-hidden', 'true');
  for (let block = 0; block < blocks; block++) {
    for (const row of order) {
      const name = el('span', { className: 'row-name' }, ROW_NAMES[row]);
      name.style.gridColumn = '1';
      name.style.gridRow = gridRow(row, block * BLOCK);
      names.append(name);
    }
  }

  // Bytes alternate tints, and their bits share them.
  const tintAt: string[] = [];
  t.bytes
    .filter(b => b.kind === 'byte')
    .forEach((b, i) => {
      for (let bit = b.start; bit < b.start + b.length; bit++) {
        tintAt[bit] = i % 2 === 0 ? 'tint-a' : 'tint-b';
      }
    });
  const symbolStarts = new Set(
    t.symbols.filter(s => s.kind === 'symbol').map(s => s.start),
  );

  lists.clear();
  optionAt.clear();
  movedTo = null;
  const layers: HTMLElement[] = [names];
  for (const row of order) {
    const list = el('div', { id: `x-${row}`, tabIndex: -1 });
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-orientation', 'horizontal');
    list.setAttribute('aria-label', ROW_NAMES[row]);
    const at: HTMLElement[] = [];
    const add = (node: HTMLElement, start: number, length: number) => {
      node.id = `x-${row}-${list.childElementCount}`;
      node.setAttribute('role', 'option');
      node.dataset.row = row;
      node.dataset.bit = String(start);
      node.dataset.length = String(length);
      node.setAttribute('aria-label', labelFor(t, { row, bit: start }));
      list.append(node);
      for (let bit = start; bit < start + Math.max(length, 1); bit++) {
        at[bit] = node;
      }
    };

    if (row === 'bits') {
      t.bits.forEach((bit, i) => {
        const classes = ['bit'];
        if (bit.kind === 'padding') classes.push('pad');
        else if (bit.kind === 'fill') classes.push('fill');
        else classes.push(tintAt[i]);
        if (symbolStarts.has(i) && (offset + i) % BLOCK !== 0) {
          classes.push('first');
        }
        const node = el('div', { className: `xi ${classes.join(' ')}` });
        node.textContent = String(bit.value);
        place(node, row, offset + i, 1);
        add(node, i, 1);
      });
    } else if (row === 'symbols') {
      for (const s of t.symbols) {
        let node: HTMLElement;
        if (s.kind === 'fill') {
          node = itemNode('fill', s.length >= 3 ? 'fill' : '');
          place(node, row, offset + s.start, s.length);
        } else if (s.kind === 'check') {
          node = itemNode('check', s.typed);
          place(node, row, checkColumn, CHECK_WIDTH);
        } else {
          node = itemNode(
            s.hyphenBefore ? 'hyphen' : '',
            s.typed,
            String(s.value),
          );
          place(node, row, offset + s.start, s.length);
        }
        add(node, s.start, s.length);
      }
    } else {
      for (const b of t.bytes) {
        const node =
          b.kind === 'padding'
            ? itemNode('pad', b.length >= 2 ? 'pad' : '')
            : b.char === null
            ? itemNode(tintAt[b.start], hexOf(b.value))
            : itemNode(tintAt[b.start], byteCaption(b.char), hexOf(b.value));
        place(node, row, offset + b.start, b.length);
        add(node, b.start, b.length);
      }
    }
    layers.push(list);
    lists.set(row, list);
    optionAt.set(row, at);
  }
  explorerEl.replaceChildren(...layers);
}

function optionOver(row: Row, bit: number): HTMLElement {
  const at = optionAt.get(row) as HTMLElement[];
  return at[Math.min(bit, at.length - 1)];
}

// Points every row at the item over the cursor's bit, marks what the current
// item shares bits with, and lights its symbol in the alphabet. `spoken`
// replaces the current item's label with what a move should say.
function syncExplorer(focus: boolean, spoken?: string): void {
  const t = table as BitTable;
  if (movedTo !== null) {
    movedTo.setAttribute(
      'aria-label',
      labelFor(t, {
        row: movedTo.dataset.row as Row,
        bit: Number(movedTo.dataset.bit),
      }),
    );
    movedTo = null;
  }
  const current = optionOver(cursor.row, cursor.bit);
  if (spoken !== undefined) {
    current.setAttribute('aria-label', spoken);
    movedTo = current;
  }
  for (const [row, list] of lists) {
    list.tabIndex = row === cursor.row ? 0 : -1;
    list.setAttribute('aria-activedescendant', optionOver(row, cursor.bit).id);
  }

  for (const node of Array.from(explorerEl.querySelectorAll('.cur, .rel'))) {
    node.classList.remove('cur', 'rel');
  }
  const start = Number(current.dataset.bit);
  const length = Number(current.dataset.length);
  const related = new Set<HTMLElement>();
  if (length === 0) {
    // The check symbol is worked out from all of the bytes, not padding.
    for (const node of Array.from(
      (lists.get('bytes') as HTMLElement).querySelectorAll<HTMLElement>(
        '.xi:not(.pad)',
      ),
    )) {
      related.add(node);
    }
  } else {
    for (const row of lists.keys()) {
      for (let bit = start; bit < start + length; bit++) {
        related.add(optionOver(row, bit));
      }
    }
  }
  related.delete(current);
  for (const node of related) node.classList.add('rel');
  current.classList.add('cur');

  if (focus) {
    const list = lists.get(cursor.row) as HTMLElement;
    if (document.activeElement !== list) list.focus();
    current.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  const symbol = t.symbols.find(s =>
    s.length === 0
      ? cursor.bit === s.start && cursor.row === 'symbols'
      : cursor.bit >= s.start && cursor.bit < s.start + s.length,
  );
  renderAlphabet(
    tableState as PlaygroundState,
    symbol === undefined || symbol.kind === 'fill' ? null : symbol,
  );
}

function renderExplorer(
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
  if (key === explorerKey) return;
  explorerKey = key;

  // Hyphens in decode input aren't symbols.
  const symbols = !result?.ok
    ? 0
    : result.mode === 'encode'
    ? result.output.length
    : state.input.replace(/-/g, '').length;
  const tooLong = symbols > MAX_SYMBOLS;
  const previous = table;
  table = ok && !tooLong ? bitTable(state) : null;
  tableState = state;
  explainerEl.hidden = !ok || (!tooLong && table === null);
  explainerNote.hidden = !tooLong;
  explainerBody.hidden = table === null;
  if (table === null) {
    explorerEl.replaceChildren();
    lists.clear();
    optionAt.clear();
    movedTo = null;
    renderAlphabet(state, null);
    return;
  }
  // Keep the reader's place while they type; start on the input row again
  // when the direction flips.
  cursor =
    previous === null || previous.mode !== table.mode
      ? startCursor(table)
      : clampCursor(table, cursor);
  buildExplorer(state, table);
  syncExplorer(false);
}

let audio: AudioContext | null = null;
let lastBump = 0;

// A short sine blip, `delay` seconds from now.
function tone(frequency: number, delay: number, length: number): void {
  try {
    if (audio === null) audio = new AudioContext();
    if (audio.state === 'suspended') void audio.resume();
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    const at = audio.currentTime + delay;
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.22, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + length);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(at);
    oscillator.stop(at + length + 0.01);
  } catch {
    // No audio: stay silent, as a native list does.
  }
}

// The end of a row is a high tone, above the boundary clicks: a low one was
// lost under VoiceOver's speech. Spoken, the message queued behind the item
// still being read; as an assertive live region it was often not read at all.
function bump(): void {
  const now = performance.now();
  if (now - lastBump < 150) return;
  lastBump = now;
  tone(2100, 0, 0.08);
}

// Stepping along the bits, a high click marks a new symbol and a lower one a
// new byte (padding and fill count as their own), so the boundaries can be
// heard as well as read.
function boundaryClicks(from: number, to: number): void {
  let delay = 0;
  if (optionOver('symbols', from) !== optionOver('symbols', to)) {
    tone(1400, 0, 0.05);
    delay = 0.07;
  }
  if (optionOver('bytes', from) !== optionOver('bytes', to)) {
    tone(700, delay, 0.05);
  }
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
  renderExplorer(state, result);
  renderSnippet(state);
  clearEl.hidden = state.input === '';

  const hash = toHash(state).replace(/^#/, '');
  const url =
    hash === defaultHash ? location.pathname + location.search : `#${hash}`;
  history.replaceState(null, '', url);
}

const defaultHash = toHash(fromHash('')).replace(/^#/, '');

function utf8Hex(text: string): string {
  return Array.from(new TextEncoder().encode(text), byte =>
    byte.toString(16).toUpperCase().padStart(2, '0'),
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
    if (format === 'hex')
      inputEl.value = result.hex.replace(/(..)(?!$)/g, '$1 ');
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
  // Switching format keeps the same bytes when the new format can show them.
  if (target.name === 'format')
    inputEl.value = convertInput(
      current.input,
      current.format,
      readForm().format,
    );
  current = readForm();
  update();
});
// Deleting through the editing commands keeps the cleared text on the undo
// stack, so Command-Z brings it back. The input event it fires runs update().
clearEl.addEventListener('click', () => {
  inputEl.focus();
  inputEl.select();
  if (!document.execCommand('delete')) {
    inputEl.value = '';
    current = readForm();
    update();
  }
});
// Base32 strings are one line; Enter shouldn't add a character that can't decode.
inputEl.addEventListener('keydown', event => {
  if (event.key === 'Enter' && readForm().mode === 'decode')
    event.preventDefault();
});
explorerEl.addEventListener('keydown', event => {
  if (table === null || !KEYS.has(event.key)) return;
  // Command is the Mac way to reach the ends: Left and Right go to the ends of
  // the row, Up and Down to the top and bottom rows.
  if (event.altKey || event.ctrlKey) return;
  event.preventDefault();
  const moved = move(table, cursor, event.key as Key, {
    meta: event.metaKey,
  });
  if ('edge' in moved) {
    bump();
    return;
  }
  if (
    cursor.row === 'bits' &&
    (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
  ) {
    boundaryClicks(cursor.bit, moved.cursor.bit);
  }
  cursor = moved.cursor;
  syncExplorer(true, moved.label);
});
explorerEl.addEventListener('click', event => {
  const option = (event.target as HTMLElement).closest<HTMLElement>(
    '[role="option"]',
  );
  if (option === null || table === null) return;
  cursor = { row: option.dataset.row as Row, bit: Number(option.dataset.bit) };
  syncExplorer(true);
});
window.addEventListener('hashchange', () => {
  writeForm(fromHash(location.hash));
  current = readForm();
  update();
});

update();
