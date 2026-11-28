import test from 'node:test';
import assert from 'node:assert/strict';
import {csvText,safeFilename} from '../src/export-data.js';
test('CSV preserves Korean, comma, quote, line break and UTF8 BOM',()=>{
  assert.equal(csvText([['이름','가사'],['나래','say "hi",\n다음 줄']]),'\uFEFF"이름","가사"\r\n"나래","say ""hi"",\n다음 줄"');
});
test('CSV neutralizes spreadsheet formulas, including leading whitespace',()=>{
  const output=csvText([['=IMPORTXML("x")',' +1','@SUM(1)','-1','safe']]);
  assert.match(output,/"'=IMPORTXML/); assert.match(output,/"' \+1"/); assert.match(output,/"'@SUM/);assert.match(output,/"'-1"/);
});
test('download filenames remove directory characters',()=>assert.equal(safeFilename('3/4반:가사.png'),'3_4반_가사.png'));
