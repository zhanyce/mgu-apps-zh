// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const mgu = require('./kit/mgu');
const app = require('./controller');
mgu.run({ start: ctx => app.start(ctx) });
