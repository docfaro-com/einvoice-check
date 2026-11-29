#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { DOMParser } from '@xmldom/xmldom';
import { checkInvoice, readInvoice, validateEn16931 } from 'eu-einvoice-reader';

const HELP = `einvoice-check <file.xml> [more files] [--lang de|en|fr] [--json] [--strict]

Reads an e-invoice XML (XRechnung UBL/CII, ZUGFeRD / Factur-X XML, Peppol BIS, FatturaPA,
Facturae, KSeF), prints a summary and the EN 16931 / XRechnung rule findings.

  --lang    language of messages (default: en)
  --json    machine-readable output
  --strict  also fail (exit 1) on warnings
Exit code: 0 = no errors, 1 = errors found, 2 = file could not be read.
This is a pre-check. It does not replace the official KoSIT validator.
Online version, nothing uploaded: https://docfaro.com`;

const args = process.argv.slice(2);
if (args.length === 0 || args.includes('-h') || args.includes('--help')) {
  console.log(HELP);
  process.exit(args.length === 0 ? 2 : 0);
}
const flag = (n) => args.includes(n);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const lang = opt('--lang', 'en');
const asJson = flag('--json');
const strict = flag('--strict');
const files = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--lang');

const parser = new DOMParser({ onError: () => {} });
let worst = 0;
const out = [];

for (const file of files) {
  let bytes;
  try { bytes = await readFile(file); } catch (e) { console.error(`${file}: ${e.message}`); worst = 2; continue; }
  let res;
  try { res = readInvoice(bytes, { parser }); } catch (e) { console.error(`${file}: not a readable e-invoice (${e.message})`); worst = 2; continue; }
  const entry = { file, format: res.format, summary: {}, findings: [] };
  if (res.format === 'ubl' || res.format === 'cii') {
    const i = res.invoice;
    entry.summary = { standard: res.profile?.standard, profile: res.profile?.profile, number: i.number, issueDate: i.issueDate, seller: i.seller?.name, buyer: i.buyer?.name, currency: i.currency, payable: i.totals?.payable, lines: i.lines?.length };
    const rep = validateEn16931(bytes, { parser, lang });
    entry.findings = rep.findings.filter((f) => f.status !== 'pass').map((f) => ({ rule: f.rule, term: f.term, severity: f.severity, status: f.status, message: f.message, fix: f.fix, url: /^B[RT]-/i.test(f.rule || '') ? `https://docfaro.com/rules/${f.rule.toLowerCase()}/` : undefined }));
  } else {
    entry.findings = checkInvoice(res, lang).filter((c) => c.status !== 'pass').map((c) => ({ rule: c.rule, severity: c.status, status: c.status, message: c.message }));
  }
  const errors = entry.findings.filter((f) => f.severity === 'error' || f.status === 'fail').length;
  const warns = entry.findings.length - errors;
  entry.errors = errors; entry.warnings = warns;
  if (errors > 0) worst = Math.max(worst, 1); else if (strict && warns > 0) worst = Math.max(worst, 1);
  out.push(entry);
}

if (asJson) console.log(JSON.stringify(out, null, 2));
else for (const e of out) {
  console.log(`${e.file}  [${e.format}]`);
  for (const [k, v] of Object.entries(e.summary)) if (v !== undefined && v !== '') console.log(`  ${k}: ${v}`);
  if (e.findings.length === 0) console.log('  no findings');
  for (const f of e.findings) { console.log(`  ${(f.severity || f.status).toUpperCase().padEnd(7)} ${f.rule}  ${f.message}`); if (f.fix) console.log(`          fix: ${f.fix}`); if (/^B[RT]-/i.test(f.rule || '')) console.log(`          more: https://docfaro.com/rules/${f.rule.toLowerCase()}/`); }
  console.log(`  ${e.errors} error(s), ${e.warnings} warning(s)`);
}
process.exit(worst);
