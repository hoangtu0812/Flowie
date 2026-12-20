import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
   checkTheme, effectParticleCount, PRESETS, readableBackground, resolveEffects, themeVars,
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
