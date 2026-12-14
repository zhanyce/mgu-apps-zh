'use strict';

/*
 * The wrapper's screen: a Park To Play library on the head-unit display,
 * drawn with mgu-render draw ops (no HMI widgets, so the same code works
 * with any renderer that speaks the protocol).
 *
 * `draw(ops, state)` writes one frame: the browser — search field, cartridge
 * rows, the picked cartridge, and the on-screen keyboard the controller types
 * on when search is open. `state` carries the screen size, the font atlas,
 * the parked flag, what the audio output is doing and the library view from
 * `library.js`; nothing here touches the network, the clock or the SDK, so it
 * can be drawn on its own (tools/preview.mjs does).
 */

const font = require('./font.js');
const theme = require('./theme.js');

const ATLAS_ID = 1;

/* The browser's geometry, in the 1440x540 design space. */
const SEARCH = { x: theme.PAD, y: theme.TOP_BAR + 20, w: 800, h: 56 };
const LIST = { x: theme.PAD, y: SEARCH.y + SEARCH.h + 16, w: 800, rowH: 60, gap: 8 };
const DETAIL = { x: 848, y: SEARCH.y, w: 1440 - 848 - theme.PAD, h: 236 };
const HELP = { x: DETAIL.x, y: DETAIL.y + DETAIL.h + 12, w: DETAIL.w, h: 148 };

/** Lays `text` out as glyph quads, left to right, at `scale`. */
function drawText(ops, atlas, text, x, y, scale, colour) {
  const value = font.normalise(text);
  const cells = [];
  let cursor = x;
  for (let i = 0; i < value.length; i += 1) {
    const glyph = atlas.glyphs[value[i]];
    if (glyph && value[i] !== ' ') {
      cells.push({
        x: cursor,
        y,
        w: font.GLYPH_W * scale,
        h: font.GLYPH_H * scale,
        u0: glyph.u0,
        v0: glyph.v0,
        u1: glyph.u1,
        v1: glyph.v1
      });
    }
    cursor += font.CELL_W * scale;
  }
  if (cells.length) ops.glyphs(ATLAS_ID, colour, cells);
  return cursor;
}

function drawTextCentred(ops, atlas, text, centreX, y, scale, colour) {
  const width = font.measure(text, scale);
  return drawText(ops, atlas, text, centreX - (width / 2), y, scale, colour);
}

function drawLabel(ops, atlas, text, x, y, colour) {
  return drawText(ops, atlas, text, x, y, 1, colour);
}

/** A pill: rounded background with centred text, sized to the text. */
function drawPill(ops, atlas, text, rightX, y, scale, background, foreground) {
  const pad = 10 * scale;
  const textWidth = font.measure(text, scale);
  const height = (font.GLYPH_H * scale) + (8 * scale);
  const width = textWidth + (pad * 2);
  const x = rightX - width;
  ops.rrect(x, y, width, height, height / 2, background);
  drawText(ops, atlas, text, x + pad, y + (4 * scale), scale, foreground);
  return { x, width, height };
}

/** Shortens `text` to `max` characters, keeping the tail (a search as typed). */
function tail(text, max) {
  const value = String(text || '');
  return value.length > max ? value.slice(value.length - max) : value;
}

/** Trims a path to the end that says where the cartridge is. */
function tailPath(path, max) {
  const value = String(path || '');
  return value.length > max ? '...' + value.slice(value.length - (max - 3)) : value;
}

function drawTopBar(ops, atlas, state) {
  const c = theme.colour;
  const width = state.width || theme.SCREEN.width;
  ops.rect(0, 0, width, theme.TOP_BAR, c.panel);
  ops.rect(0, theme.TOP_BAR - 1, width, 1, c.line);
  ops.rrect(theme.PAD, 16, 24, 24, 8, c.accent);
  drawText(ops, atlas, 'P', theme.PAD + 6, 20, 2, c.white);
  drawText(ops, atlas, 'PARK TO PLAY', theme.PAD + 40, 20, 2, c.text);
  drawLabel(ops, atlas, "- 驾驶员7人（MGU）", theme.PAD + 40, 40, c.textDim);

  const parked = state.parked !== false;
  drawPill(ops, atlas, state.controller || 'NO CONTROLLER', width - theme.PAD - 150, 15, 1, c.panelSoft, c.textDim);
  drawPill(ops, atlas, parked ? 'PARKED' : 'IN GEAR', width - theme.PAD, 15, 1, parked ? c.parkSoft : c.accentSoft, parked ? c.park : c.warn);
}

/** The filter field: the query, the caret while typing, and where the pick is. */
function drawSearchBox(ops, atlas, library) {
  const c = theme.colour;
  const box = SEARCH;
  ops.card(box.x, box.y, box.w, box.h, 12, [
    { at: 0, colour: c.panelSoft },
    { at: 1, colour: c.panel }
  ]);
  if (library.keyboard) ops.rstroke(box.x, box.y, box.w, box.h, 12, 2, c.accent);
  else ops.rstroke(box.x, box.y, box.w, box.h, 12, 1, c.line);
  drawLabel(ops, atlas, 'SEARCH', box.x + 18, box.y + 9, c.accent);

  const shown = tail(library.query, 44);
  if (shown) drawText(ops, atlas, shown + (library.keyboard ? '_' : ''), box.x + 18, box.y + 26, 2, c.text);
  else drawText(ops, atlas, library.keyboard ? '_' : "· 控制器的持有", box.x + 18, box.y + 26, 2, c.textDim);

  drawPill(ops, atlas, `${library.position} OF ${library.count}`, box.x + box.w - 14, box.y + 18, 1, c.panelSoft, c.textDim);
}

/** One cartridge row: its initial, title, size and mapper, and how to open it. */
function drawRow(ops, atlas, row, x, y, w, h, parked) {
  const c = theme.colour;
  const item = row.item || {};
  if (row.selected) {
    ops.card(x, y, w, h, 14, [
      { at: 0, colour: c.accentSoft },
      { at: 1, colour: c.panelSoft }
    ]);
    ops.rstroke(x, y, w, h, 14, 2, c.accent);
  } else {
    ops.card(x, y, w, h, 14, [
      { at: 0, colour: c.panelSoft },
      { at: 1, colour: c.panel }
    ]);
  }

  const boxSize = h - 20;
  ops.rrect(x + 14, y + 10, boxSize, boxSize, 10, row.selected ? c.accent : c.accentSoft);
  const glyphScale = 3;
  drawTextCentred(
    ops,
    atlas,
    String(item.title || '?').slice(0, 1),
    x + 14 + (boxSize / 2),
    y + 10 + ((boxSize - (font.GLYPH_H * glyphScale)) / 2),
    glyphScale,
    row.selected ? c.white : c.accent
  );

  const textX = x + 18 + boxSize;
  drawText(ops, atlas, String(item.title || 'CARTRIDGE').slice(0, 34), textX, y + 12, 2, row.selected ? c.white : c.text);
  drawLabel(ops, atlas, item.meta || '', textX, y + 34, c.textDim);
  if (row.selected) {
    drawPill(
      ops,
      atlas,
      parked ? 'PUSH TO PLAY' : 'PARK TO PLAY',
      x + w - 14,
      y + 18,
      1,
      parked ? c.parkSoft : c.accentSoft,
      parked ? c.park : c.textDim
    );
  }
}

/** The picked cartridge's details, or why there is nothing to pick. */
function drawDetails(ops, atlas, library, parked) {
  const c = theme.colour;
  const box = DETAIL;
  ops.card(box.x, box.y, box.w, box.h, 16, [
    { at: 0, colour: c.panelSoft },
    { at: 1, colour: c.panel }
  ]);
  drawLabel(ops, atlas, 'SELECTED', box.x + 20, box.y + 18, c.accent);

  const item = library.selected;
  if (!item) {
    drawText(ops, atlas, 'NO CARTRIDGE', box.x + 20, box.y + 44, 3, c.textDim);
    const reason = library.query ? `NOTHING MATCHES ${tail(library.query, 24)}` : 'PLUG IN THE USB DRIVE';
    drawLabel(ops, atlas, reason, box.x + 20, box.y + 84, c.textDim);
    drawLabel(ops, atlas, "戴尔去迪迪特清除显示所有", box.x + 20, box.y + 104, c.textDim);
    return;
  }

  drawText(ops, atlas, String(item.title || 'CARTRIDGE').slice(0, 28), box.x + 20, box.y + 42, 3, c.text);
  drawLabel(ops, atlas, item.meta || '', box.x + 20, box.y + 80, c.textDim);
  drawLabel(ops, atlas, tailPath(item.file || '', 78), box.x + 20, box.y + 98, c.textDim);

  const label = parked ? 'PUSH THE CONTROLLER TO PLAY' : 'SHIFT TO P FOR GAMEPLAY';
  ops.rrect(box.x + 20, box.y + box.h - 68, font.measure(label, 2) + 44, 46, 12, parked ? c.accent : c.panel);
  drawText(ops, atlas, label, box.x + 42, box.y + box.h - 54, 2, parked ? c.white : c.textDim);
}

/** The controller's cheat sheet, and the audio output. */
function drawHelp(ops, atlas, state) {
  const c = theme.colour;
  const box = HELP;
  const audio = state.audio || 'SOUND OFF';
  ops.card(box.x, box.y, box.w, box.h, 16, [
    { at: 0, colour: c.panelSoft },
    { at: 1, colour: c.panel }
  ]);
  drawLabel(ops, atlas, 'HOW TO BROWSE', box.x + 20, box.y + 16, c.accent);
  drawLabel(ops, atlas, "将名单撕开", box.x + 20, box.y + 38, c.textDim);
  drawLabel(ops, atlas, "握住控制器:搜索", box.x + 20, box.y + 54, c.textDim);
  drawLabel(ops, atlas, "推:打开包装的卡车", box.x + 20, box.y + 70, c.textDim);
  drawLabel(ops, atlas, "单筿杠", box.x + 20, box.y + 86, c.textDim);
  drawLabel(ops, atlas, `AUDIO OUTPUT: ${audio}`, box.x + 20, box.y + 110, audio === 'SOUND' ? c.park : c.warn);
}

/** The controller's keyboard: seven cells a row, the focused one lit. */
function drawKeyboard(ops, atlas, library) {
  const c = theme.colour;
  const keys = library.keys;
  const focus = library.focus;
  const gap = 8;
  const rowGap = 7;
  const cellW = Math.floor((LIST.w - (gap * 6)) / 7);
  const cellH = 44;
  const top = LIST.y;

  for (let row = 0; row < keys.length; row += 1) {
    for (let col = 0; col < keys[row].length; col += 1) {
      const key = keys[row][col];
      const x = LIST.x + (col * (cellW + gap));
      const y = top + (row * (cellH + rowGap));
      const focused = focus.row === row && focus.col === col;
      const action = key.length > 1;
      ops.rrect(x, y, cellW, cellH, 10, focused ? c.accent : action ? c.accentSoft : c.panelSoft);
      if (focused) ops.rstroke(x, y, cellW, cellH, 10, 2, c.white);
      drawTextCentred(
        ops,
        atlas,
        key,
        x + (cellW / 2),
        y + ((cellH - (font.GLYPH_H * 2)) / 2),
        action ? 1 : 2,
        focused ? c.white : action ? c.accent : c.text
      );
    }
  }

  drawLabel(
    ops,
    atlas,
    "行动 · 推:类型 · 关闭关键项目",
    LIST.x,
    top + (keys.length * (cellH + rowGap)) + 6,
    c.textDim
  );
}

/**
 * One frame.
 *
 * state: { width, height, atlas, parked, controller, fps, audio,
 *          library: { query, count, total, rows, selected, position,
 *                      keyboard, focus, keys } }
 */
function draw(ops, state) {
  const c = theme.colour;
  const width = state.width || theme.SCREEN.width;
  const height = state.height || theme.SCREEN.height;
  const atlas = state.atlas;
  const parked = state.parked !== false;
  const library = state.library || {
    query: '',
    count: 0,
    total: 0,
    rows: [],
    selected: null,
    position: 0,
    keyboard: false,
    focus: { row: 0, col: 0 },
    keys: require('./library.js').KEYS
  };

  ops.clear(c.bg);
  drawTopBar(ops, atlas, state);
  drawSearchBox(ops, atlas, library);

  if (library.keyboard) {
    drawKeyboard(ops, atlas, library);
  } else if (!library.rows.length) {
    ops.card(LIST.x, LIST.y, LIST.w, 120, 14, [
      { at: 0, colour: c.panelSoft },
      { at: 1, colour: c.panel }
    ]);
    drawText(ops, atlas, "没有奶酪材料", LIST.x + 24, LIST.y + 26, 2, c.textDim);
    drawLabel(
      ops,
      atlas,
      library.query ? "保持控制器并清除搜索" : "装满了炸弹,然后把药放回去",
      LIST.x + 24,
      LIST.y + 58,
      c.textDim
    );
  } else {
    library.rows.forEach((row, index) => {
      drawRow(ops, atlas, row, LIST.x, LIST.y + (index * (LIST.rowH + LIST.gap)), LIST.w, LIST.rowH, parked);
    });
  }

  drawDetails(ops, atlas, library, parked);
  drawHelp(ops, atlas, state);

  const footerY = height - theme.FOOTER;
  ops.rect(0, footerY, width, theme.FOOTER, c.panel);
  ops.rect(0, footerY, width, 1, c.line);
  drawLabel(ops, atlas, "车辆BUS 机车", theme.PAD, footerY + 16, c.textDim);
  drawPill(ops, atlas, 'P', theme.PAD + 176, footerY + 8, 1, c.parkSoft, c.park);
  drawLabel(ops, atlas, parked ? "朴 - 游戏ENBALED" : "内部工程", theme.PAD + 220, footerY + 16, parked ? c.park : c.warn);
  const audio = state.audio || 'SOUND OFF';
  const fpsPill = drawPill(ops, atlas, `${Math.round(state.fps || 0)} FPS`, width - theme.PAD, footerY + 8, 1, c.panelSoft, c.textDim);
  drawPill(
    ops,
    atlas,
    audio,
    fpsPill.x - 12,
    footerY + 8,
    1,
    c.panelSoft,
    audio === 'SOUND' ? c.park : c.warn
  );

  return ops;
}

/*
 * The game: the NES picture in the middle of the screen, integer-scaled so a
 * 256x240 frame has square pixels and no blur, with the title, the pad's held
 * buttons and the audio output around it. `state` carries `imageId`, the
 * pixmap the app has uploaded, and the buttons it is holding.
 */
function drawGame(ops, state) {
  const c = theme.colour;
  const width = state.width || theme.SCREEN.width;
  const height = state.height || theme.SCREEN.height;
  const atlas = state.atlas;
  const scale = Math.max(1, Math.floor(Math.min((width - 64) / 256, (height - theme.TOP_BAR - theme.FOOTER - 24) / 240)));
  const w = 256 * scale;
  const h = 240 * scale;
  const x = Math.round((width - w) / 2);
  const y = theme.TOP_BAR + Math.round((height - theme.TOP_BAR - theme.FOOTER - h) / 2);

  ops.clear(c.bg);
  ops.rrect(x - 10, y - 10, w + 20, h + 20, 14, c.panel);
  ops.image(x, y, w, h, 0, state.imageId || 1);

  ops.rect(0, 0, width, theme.TOP_BAR, c.panel);
  ops.rect(0, theme.TOP_BAR - 1, width, 1, c.line);
  ops.rrect(theme.PAD, 16, 24, 24, 8, c.accent);
  drawText(ops, atlas, 'P', theme.PAD + 6, 20, 2, c.white);
  drawText(ops, atlas, String(state.title || 'CARTRIDGE'), theme.PAD + 40, 20, 2, c.text);
  drawPill(ops, atlas, `${Math.round(state.fps || 0)} FPS`, width - theme.PAD, 15, 1, c.panelSoft, c.textDim);

  const footerY = height - theme.FOOTER;
  ops.rect(0, footerY, width, theme.FOOTER, c.panel);
  ops.rect(0, footerY, width, 1, c.line);
  drawLabel(ops, atlas, "TIT: D-PAD + PUSH: A → TIT+PUSH: B → HOLD:START → KNOB: SELECT ) 互联网档案馆的存档,存档日期2011-03-02.", theme.PAD, footerY + 16, c.textDim);

  const audio = state.audio || 'SOUND OFF';
  const audioPill = drawPill(
    ops,
    atlas,
    audio,
    width - theme.PAD,
    footerY + 8,
    1,
    c.panelSoft,
    audio === 'SOUND' ? c.park : c.warn
  );
  drawPill(
    ops,
    atlas,
    state.buttons && state.buttons.length ? state.buttons.join(' ') : 'READY',
    audioPill.x - 12,
    footerY + 8,
    1,
    c.panelSoft,
    c.textDim
  );

  return ops;
}

module.exports = { draw, drawGame, drawText, drawTextCentred, drawLabel, drawPill, ATLAS_ID, SEARCH, LIST, DETAIL, HELP };
