// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const fs = require('fs');
const { promisify } = require('util');
const open = promisify(fs.open), stat = promisify(fs.fstat);
const read = promisify(fs.read), close = promisify(fs.close);
const { bytes, LIMIT } = require('./media');

const keys = { 3: 'TITLE', 5: 'ARTIST', 7: 'ALBUM', 16: 'COVER', 17: 'COVER_FILE', 18: 'COVER_ART' };
function text(value) {
    if (value && typeof value === 'object') value = value.stringValue;
    return typeof value === 'string' ? value.replace(/\0+$/, '').trim().slice(0, 512) : '';
}

function playing(v) {
    if (v && typeof v === 'object') v = v.playerState == null ? (v.name || v.value) : v.playerState;
    const state = String(v).toUpperCase().replace(/^PLAYER_STATE_/, '');
    if (/^(1|PLAY|PLAYING)$/.test(state)) return true;
    if (/^(2|3|STOP|STOPPED|PAUSE|PAUSED)$/.test(state)) return false;
    return null;
}

// 只读取当前曲目明确指定的车机封面。不能从整个目录中猜测哪一张属于前排。
function localFile(value) {
    const path = text(value).replace(/^file:\/\/(?:localhost)?/i, '');
    return /^\/tmp\/mediaramdisk_hu\/covers\/[a-z0-9_-][a-z0-9_.-]{0,254}$/i.test(path) ? path : '';
}

function itemOf(v) {
    const list = Array.isArray(v) ? v : v && (v.metadata || v.items);
    const fields = Object.create(null);
    if (Array.isArray(list)) {
        for (const e of list) {
            if (!e) continue;
            let k = e.key == null ? e.type : e.key;
            if (k && typeof k === 'object') k = k.name || k.value;
            const name = keys[k] || String(k).toUpperCase().replace(/^(?:METADATA_)?KEY_/, '');
            if (fields[name] == null) fields[name] = e.value == null ? e.stringValue : e.value;
        }
    } else if (v && typeof v === 'object') {
        fields.TITLE = v.title || v.TITLE;
        fields.ARTIST = v.artist || v.ARTIST;
        fields.ALBUM = v.album || v.ALBUM;
        fields.COVER_FILE = v.coverFile || v.COVER_FILE;
        fields.COVER_ART = v.coverArt || v.COVER_ART;
    }
    const title = text(fields.TITLE), artist = text(fields.ARTIST), album = text(fields.ALBUM);
    const cover = fields.COVER_FILE || fields.COVERFILE || fields.COVER;
    const file = localFile(cover);
    const data = bytes(fields.COVER_ART) || bytes(cover);
    // 有些播放器逐行更新标题，第二行一直是“曲名-歌手”。
    const song = /.+[-–—].+/.test(artist) ? artist : title + '\n' + artist;
    return { title, artist, album, song, file, data, blocked: !!text(cover) && !file };
}

function compact(s) {
    return s.replace(/[\s\0()（）\-–—·/]+/g, '').toLowerCase();
}

function matches(item, lines, active) {
    if (!item || active === false) return false;
    const title = compact(item.title), artist = compact(item.artist);
    const rows = lines.map(compact).filter(Boolean);
    if (!rows.length || (!title && !artist)) return active === true;
    if (title && (rows.includes(title) || rows.includes(title + artist) ||
        rows.includes(artist + title) || rows.join('') === title || rows.join('') === artist + title))
        return true;
    if (title && !artist && lines.some(s => compact(s.split(/[-–—]/)[0]) === title)) return true;
    // 第一行歌词可能比 CarPlay 快一拍，只接受能标识曲目的组合行。
    return !!artist && rows.includes(artist) && /[-–—]/.test(item.artist);
}

// 文件名会被播放器复用。检查打开的文件描述符，拒绝链接、过大文件和写到一半的图片。
async function readPhoto(file) {
    if (!file || localFile(file) !== file) throw Error('路径不支持');
    const fd = await open(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    try {
        const before = await stat(fd);
        if (!before.isFile() || !before.size || before.size > LIMIT) throw Error('文件大小异常');
        const data = Buffer.alloc(before.size);
        const result = await read(fd, data, 0, data.length, 0);
        const after = await stat(fd);
        if (result.bytesRead !== data.length || after.size !== before.size || +after.mtime !== +before.mtime)
            throw Error('封面正在更新');
        return { data, stamp: [file, after.ino, +after.mtime, after.size].join(':') };
    } finally {
        await close(fd);
    }
}

class CarPlay {
    constructor(readFile) {
        this.readFile = readFile || readPhoto;
        this.issue = '无曲目信息';
        this.sequence = 0;
    }

    metadata(v) {
        this.sequence++;
        const next = itemOf(v), prev = this.item;
        if (prev && next.song === prev.song && next.album === prev.album && next.file === prev.file &&
            next.blocked === prev.blocked && (next.data === prev.data ||
                (next.data && prev.data && next.data.equals(prev.data)))) {
            prev.title = next.title;
            return false;
        }
        this.item = next;
        this.issue = next.blocked ? '路径不支持' : next.file ? '等待文件' : '无封面';
        return true;
    }

    status(media) {
        if (this.active === false) return '未播放';
        if (this.item && !matches(this.item, media.lines, this.active)) return '曲目不符';
        return this.issue;
    }

    current(media) {
        const item = this.item;
        if (!matches(item, media.lines, this.active)) return null;
        if (item.data && !item.bad) return item;
        return item.photo || null;
    }

    async load(media) {
        const item = this.item, rev = media.revision;
        if (this.busy || !item || !item.file || this.current(media) || !matches(item, media.lines, this.active)) return;
        this.busy = true;
        try {
            const photo = await this.readFile(item.file);
            if (rev !== media.revision || item !== this.item || !matches(item, media.lines, this.active)) return;
            // 换曲通知可能比同名文件的更新更早到达。
            const last = this.last;
            if (last && photo.stamp === last.stamp && last.song !== item.song &&
                !(item.album && item.album === last.album && item.artist === last.artist)) {
                this.issue = '仍是上首封面';
                return;
            }
            this.last = { stamp: photo.stamp, song: item.song, album: item.album, artist: item.artist };
            item.photo = photo;
        } catch (err) {
            if (item === this.item) this.issue = err.code === 'ENOENT' ? '文件未就绪' :
                err.code === 'EACCES' ? '文件不可读' : '文件读取失败';
        } finally {
            this.busy = false;
        }
    }
}

module.exports = { CarPlay, playing, readPhoto, itemOf };
