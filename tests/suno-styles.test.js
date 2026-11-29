import test from 'node:test';
import assert from 'node:assert/strict';
import {STYLE_GROUPS,STYLE_PRESETS,parseStyle,buildStyle,toggleStyle,presetStyle} from '../src/sunoStyles.js';

const group=id=>STYLE_GROUPS.find(g=>g.id===id);

test('toggling chips keeps Suno order and respects each group limit',()=>{
  let style='';
  style=toggleStyle(style,'tempo',group('tempo').items[0].value);
  style=toggleStyle(style,'genre',group('genre').items[0].value);
  assert.ok(style.startsWith(group('genre').items[0].value),'genre always comes first');
  style=toggleStyle(style,'genre',group('genre').items[1].value);
  assert.equal(parseStyle(style).chosen.genre.length,1,'single-choice groups swap the chip');
  const inst=group('instrument');
  for(const option of inst.items.slice(0,inst.max+1))style=toggleStyle(style,'instrument',option.value);
  assert.ok(parseStyle(style).chosen.instrument.length<=inst.max);
});

test('custom words survive parse and rebuild, and older long values turn into the short Suno tags',()=>{
  const tempo=group('tempo').items[0];
  const text=`${group('genre').items[0].value}, ${tempo.value}, rainy day vibe`;
  const parsed=parseStyle(text);
  assert.deepEqual(parsed.chosen.tempo,[tempo.value]);
  assert.deepEqual(parsed.custom,['rainy day vibe']);
  assert.equal(buildStyle(parsed.chosen,parsed.custom),text);
  assert.equal(toggleStyle(text,'tempo',tempo.value).includes(tempo.value),false);
  const old=parseStyle('indie pop, bright female vocals, mid tempo, 100 BPM, Korean and English bilingual lyrics');
  assert.equal(buildStyle(old.chosen,old.custom),'indie pop, female vocals, mid-tempo, bilingual Korean English');
  for(const g of STYLE_GROUPS)for(const item of g.items)assert.ok(!item.value.includes(','),`${item.value} is one Suno tag`);
});

test('presets apply a full style and keep the result under the Suno style limit',()=>{
  for(const preset of STYLE_PRESETS){
    const style=presetStyle('my own words',preset);
    assert.ok(style.length>0 && style.length<=1000);
    assert.ok(style.includes('my own words'));
  }
});
