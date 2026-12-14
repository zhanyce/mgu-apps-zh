'use strict';

/*
 * The library, on the car: what is on the drive, which row is picked, the
 * filter and the keyboard the controller types on.
 *
 * The head unit has no text field and no keyboard, so search is an on-screen
 * key grid the iDrive controller moves over (tilt or knob) and presses. This
 * module is only the state behind that screen — no drawing, no files — so the
 * behaviour is testable without a daemon or a car.
 */

/* 7 x 6 cells: A-Z, 0-9, a dash and a dot, then the four actions. */
const KEYS = [
  ['A', 'B', 'C', 'D', 'E', 'F', 'G'],
  ['H', 'I', 'J', 'K', 'L', 'M', 'N'],
  ['O', 'P', 'Q', 'R', 'S', 'T', 'U'],
  ['V', 'W', 'X', 'Y', 'Z', '0', '1'],
  ['2', '3', '4', '5', '6', '7', '8'],
  ['9', '-', '.', 'SPACE', 'DEL', 'CLEAR', 'DONE']
];

const ACTION = { SPACE: 'SPACE', DEL: 'DEL', CLEAR: 'CLEAR', DONE: 'DONE' };

/** `SUPER  mario` and `super mario` are the same search. */
function words(query) {
  return String(query || '')
    .toUpperCase()
    .split(/\s+/)
    .filter(Boolean);
}

class Library {
  /** options: { items, rows } — `rows` is how many the screen shows. */
  constructor(options) {
    const opts = options || {};
    this.items = Array.isArray(opts.items) ? opts.items.slice() : [];
    this.rows = opts.rows || 5;
    this.query = '';
    this.selected = 0;
    this.first = 0;
    this.keyboard = false;
    this.keyRow = 0;
    this.keyCol = 0;
  }

  setItems(items) {
    this.items = Array.isArray(items) ? items.slice() : [];
    this.selected = 0;
    this.first = 0;
    return this;
  }

  /** Everything the query matches, in the order the scan found it (by title). */
  get results() {
    const terms = words(this.query);
    if (!terms.length) return this.items.slice();
    return this.items.filter((item) => {
      const haystack = String((item && item.title) || '') + ' ' + String((item && item.file) || '');
      const upper = haystack.toUpperCase();
      for (let i = 0; i < terms.length; i += 1) {
        if (upper.indexOf(terms[i]) < 0) return false;
      }
      return true;
    });
  }

  get count() {
    return this.results.length;
  }

  /** The picked cartridge, or null when the filter matches nothing. */
  current() {
    return this.results[this.selected] || null;
  }

  /** Moves the pick by `delta` rows, keeping it inside the results and the window. */
  move(delta) {
    const count = this.count;
    if (!count) {
      this.selected = 0;
      this.first = 0;
      return null;
    }
    this.selected = Math.max(0, Math.min(count - 1, this.selected + delta));
    this._reveal();
    return this.current();
  }

  select(index) {
    const count = this.count;
    this.selected = Math.max(0, Math.min(Math.max(0, count - 1), index || 0));
    this._reveal();
    return this.current();
  }

  _reveal() {
    if (this.selected < this.first) this.first = this.selected;
    if (this.selected >= this.first + this.rows) this.first = this.selected - this.rows + 1;
    if (this.first < 0) this.first = 0;
  }

  /** The rows the screen draws: `[{ item, selected }]`. */
  visible() {
    const page = this.results.slice(this.first, this.first + this.rows);
    return page.map((item, index) => ({
      item: item,
      index: this.first + index,
      selected: this.first + index === this.selected
    }));
  }

  setQuery(value) {
    this.query = String(value == null ? '' : value).toUpperCase();
    this.selected = 0;
    this.first = 0;
    return this;
  }

  type(char) {
    return this.setQuery(this.query + char);
  }

  backspace() {
    return this.setQuery(this.query.slice(0, -1));
  }

  clearQuery() {
    return this.setQuery('');
  }

  openKeyboard() {
    this.keyboard = true;
    return this;
  }

  closeKeyboard() {
    this.keyboard = false;
    return this;
  }

  toggleKeyboard() {
    this.keyboard = !this.keyboard;
    return this;
  }

  /** The cell the controller is on. */
  focus() {
    const row = KEYS[this.keyRow] || KEYS[0];
    return { row: this.keyRow, col: this.keyCol, key: row[this.keyCol] };
  }

  /** Moves across the key grid, wrapping at its edges. */
  moveFocus(dx, dy) {
    if (dy) this.keyRow = (this.keyRow + dy + KEYS.length) % KEYS.length;
    if (dx) {
      const width = KEYS[this.keyRow].length;
      this.keyCol = (this.keyCol + dx + width) % width;
    }
    if (this.keyCol >= KEYS[this.keyRow].length) this.keyCol = KEYS[this.keyRow].length - 1;
    return this.focus();
  }

  /**
   * Presses the focused cell: a letter appends, SPACE appends a space, DEL
   * deletes the last character, CLEAR empties the query and DONE closes the
   * keyboard keeping the filter. Returns the action ('typed' for a letter).
   */
  pressKey() {
    const key = KEYS[this.keyRow][this.keyCol];
    if (key === 'DEL') {
      this.backspace();
      return 'DEL';
    }
    if (key === 'CLEAR') {
      this.clearQuery();
      return 'CLEAR';
    }
    if (key === 'SPACE') {
      this.type(' ');
      return 'SPACE';
    }
    if (key === 'DONE') {
      this.closeKeyboard();
      return 'DONE';
    }
    this.type(key);
    return 'typed';
  }

  /** For the screen: the filter, the page and the selected cartridge. */
  view() {
    return {
      query: this.query,
      count: this.count,
      total: this.items.length,
      rows: this.visible(),
      selected: this.current(),
      position: this.count ? this.selected + 1 : 0,
      first: this.first,
      keyboard: this.keyboard,
      focus: this.focus(),
      keys: KEYS
    };
  }
}

Library.KEYS = KEYS;
Library.ACTION = ACTION;
Library.words = words;

module.exports = Library;
