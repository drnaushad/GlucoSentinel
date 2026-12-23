#!/usr/bin/env node
/* One file that opens by double-click on a computer or phone, offline: node scripts/bundle.js → GlucoSentinel.html */
const fs = require('fs'), path = require('path'), app = path.join(__dirname, '../app');
const build = () => fs.readFileSync(path.join(app, 'index.html'), 'utf8').replace(/<script src="([\w.-]+)"><\/script>/g, (_, f) => `<script>${fs.readFileSync(path.join(app, f), 'utf8').replace(/<\/script/gi, '<\\/script')}</script>`);
if (require.main === module) { const out = path.join(__dirname, '../GlucoSentinel.html'); fs.writeFileSync(out, build()); console.log(out, `${Math.round(fs.statSync(out).size / 1024)} kB`); }
module.exports = build;
