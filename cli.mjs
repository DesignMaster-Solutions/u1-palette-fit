#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { fit, planText, remap3mf } from './palette_fit.mjs';

const args = process.argv.slice(2);
const o = args.indexOf('--out'), out = o >= 0 ? args[o + 1] : null;
const [model, spools] = args.filter((a, i) => a !== '--json' && (o < 0 || (i !== o && i !== o + 1)));
if (!model || !spools || (o >= 0 && !out)) { console.error('usage: node cli.mjs model.3mf spools.txt [--json] [--out model_u1.3mf]'); process.exit(2); }
const bytes = readFileSync(model);
const result = await fit(bytes, readFileSync(spools, 'utf8')).catch((e) => { console.error(`${model}: ${e.message}`); process.exit(1); });
console.log(args.includes('--json') ? JSON.stringify(result, null, 2) : planText(result));
if (out) {
  const w = await remap3mf(bytes, result).catch((e) => { console.error(`${model}: ${e.message}`); process.exit(1); });
  writeFileSync(out, w);
  console.error(`wrote ${out}: ${result.plan.length} filaments, one per slot`);
}
