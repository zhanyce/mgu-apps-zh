'use strict';

/**
 * Paint static segmented gauge tracks as an ordinary cluster image. The live
 * shader only paints the value; this image keeps each dial legible at zero
 * and when a renderer drops an effect layer.
 */
const { Canvas } = require('./canvas');

function paint(widget, colour) {
    const canvas = new Canvas(widget.w, widget.h);
    (widget.arcs || []).forEach((arc) => {
        const count = Math.max(1, Math.min(120, Math.floor(arc.segments || 40)));
        const sweep = Number(arc.sweep) || 0;
        const step = sweep / count;
        const gap = Math.max(0, Math.min(step * 0.8, Number(arc.gap) || 1));
        const width = Math.max(1, Number(arc.width) || 12);
        const radius = Math.max(width, Number(arc.r) || 0);
        // Canvas and the cluster ARC shader both measure clockwise from 12 o'clock.
        const canvasStart = Number(arc.start);
        const arcColour = arc.color || colour;
        for (let i = 0; i < count; i++) {
            const start = canvasStart + i * step + gap / 2;
            const end = canvasStart + (i + 1) * step - gap / 2;
            if (end > start) canvas.arc(arc.cx, arc.cy, radius - width / 2, radius + width / 2, start, end, arcColour, { round: true });
        }
    });
    return Buffer.from(canvas.d);
}

module.exports = { paint };
