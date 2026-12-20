import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
   backgroundReadable, checkTheme, effectParticleCount, PRESETS, readableBackground, resolveEffects, themeVars,
} from '../src/theme-format.ts';

test('shared presets validate and only emit values for supported CSS tokens', () => {
   for (const preset of PRESETS) assert.deepEqual(checkTheme(preset, preset.id, true).problems, [], preset.id);
   const nord = PRESETS.find(({ id }) => id === 'nord');
   assert.equal(themeVars(nord)['--background'], '#2e3440');
   assert.deepEqual(checkTheme({
      ...nord,
      colors: { background: 'url(https://example.test/image)', custom: '#fff' },
      effects: { background: { kind: 'snow', density: 4 }, script: 'alert(1)' },
   }).theme, undefined);
});

test('snow retains its cap and validates the contrast of text over particles', () => {
   const winter = PRESETS.find(({ id }) => id === 'flowie-winter');
   const { background } = resolveEffects(winter.effects, false);
   assert.ok(effectParticleCount(4096, 2160, background) <= 120);
   assert.equal(readableBackground(winter.colors, background)?.opacity.max, 0.3);
   assert.equal(readableBackground({ ...winter.colors, mutedForeground: '#999' }, background), undefined);
});


test('Christmas uses a readable palette, snow and a complete set of bounded ornaments', () => {
   const christmas = PRESETS.find(({ id }) => id === 'flowie-christmas');
   const { background, seasonal } = resolveEffects(christmas.effects, true);
   assert.equal(background.kind, 'snow');
   assert.ok(backgroundReadable(christmas.colors, background));
   assert.deepEqual(seasonal, { sleigh: { intervalSeconds: 45 }, gifts: 3, hat: true, lights: { periodSeconds: 7 } });

   const custom = { id: 'holiday', label: 'Holiday', base: 'dark' };
   const disabled = { sleigh: false, gifts: 0, hat: false, lights: false };
   assert.deepEqual(checkTheme({ ...custom, effects: { seasonal: disabled } }).theme?.effects?.seasonal, disabled);
   for (const seasonal of [
      null, { css: 'position: fixed' }, { gifts: 5 }, { gifts: 1.5 }, { hat: 'true' },
      { sleigh: { intervalSeconds: 29 } }, { sleigh: { intervalSeconds: 181 } },
      { lights: { periodSeconds: 4 } }, { lights: { periodSeconds: 21 } },
      { lights: { periodSeconds: 7, url: 'https://example.test' } },
   ]) {
      const { theme, problems } = checkTheme({ ...custom, effects: { seasonal } });
      assert.equal(theme, undefined, JSON.stringify(seasonal));
      assert.ok(problems.some((problem) => problem.includes('effects.seasonal')));
   }
});
