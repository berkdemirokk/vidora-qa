// Deterministic test artwork, no customer data. Single, well-separated package on a plain backdrop.
import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
mkdirSync('evidence',{recursive:true});
const inputs = {};
for (const [label, start, stop] of [['SKY','#317db4','#163e69'],['EMBER','#e36d42','#902914']]) {
  const svg = `<svg width="1280" height="1600" xmlns="http://www.w3.org/2000/svg">
    <defs><linearGradient id="tone"><stop stop-color="${stop}"/><stop offset=".35" stop-color="${start}"/><stop offset=".94" stop-color="${stop}"/></linearGradient></defs>
    <rect width="1280" height="1600" fill="#faf9f7"/>
    <rect x="428" y="194" width="424" height="255" rx="36" fill="#272631"/>
    <rect x="346" y="404" width="588" height="990" rx="90" fill="url(#tone)"/>
    <rect x="410" y="649" width="460" height="395" rx="9" fill="#fff7ed"/>
    <g text-anchor="middle" fill="#141210" font-family="sans-serif">
      <text x="640" y="744" font-size="38" letter-spacing="7">STUDIO</text>
      <text x="640" y="892" font-size="99" font-weight="bold">${label}</text>
      <text x="640" y="981" font-size="35">QA · 50 ml</text>
    </g>
  </svg>`;
  const jpeg=await sharp(Buffer.from(svg)).jpeg({quality:95}).toBuffer();
  const {width,height,format}=await sharp(jpeg).metadata();
  assert.equal(format,'jpeg'); assert.equal(width,1280); assert.equal(height,1600);
  inputs[label]=createHash('sha256').update(jpeg).digest('hex');
  writeFileSync('evidence/'+label+'.jpg',jpeg);
}
assert.notEqual(inputs.SKY,inputs.EMBER);
writeFileSync('evidence/inputs.json',JSON.stringify(inputs,null,2));
