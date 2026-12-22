import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { MarkdownManager } from '@tiptap/markdown';
import {
   descriptionDocument,
   safeDescriptionLink,
   sameMarkdownMeaning,
} from '../features/issues/description-markdown';
import { descriptionExtensions } from '../features/issues/description-schema';
import {
   mergeSecretBodies,
   parseInlineSecret,
   redactSecretBlocks,
   renderInlineSecret,
   secretUnlockRemaining,
} from '../features/issues/issue-secrets';

const markdown = new MarkdownManager({
   extensions: descriptionExtensions(),
   markedOptions: { gfm: true },
});

test('CommonMark and GFM formatting remains editable without losing semantic content', () => {
   const source =
      '# Goal\n\n**bold** and *italic* with [link](https://example.com).\n\n- [x] Done\n- [ ] Open\n\n| Name | Value |\n| --- | --- |\n| A | B |\n\n```ts\nconst value = 1;\n```\n\n![image](blob:test)';
   const doc = descriptionDocument(source, markdown);
   assert.equal(
      doc.content?.some((node) => node.type === 'markdownSource'),
      false
   );
   assert(sameMarkdownMeaning(source, markdown.serialize(doc)));
});

test('advanced syntax survives editing a neighboring paragraph as inert source', () => {
   for (const source of [
      '<script>alert(1)</script>',
      '$$\nx^2\n$$',
      'See [note][ref].\n\n[ref]: https://example.com',
      'Text[^a]\n\n[^a]: Footnote',
   ]) {
      const doc = descriptionDocument(source, markdown);
      assert(doc.content?.some((node) => node.type === 'markdownSource'));
      doc.content?.push({ type: 'paragraph', content: [{ type: 'text', text: 'New paragraph' }] });
      const serialized = markdown.serialize(doc);
      assert(sameMarkdownMeaning(source, serialized.replace(/\n+New paragraph$/, '')));
   }
});

test('safe links reject executable schemes and whitespace obfuscation', () => {
   for (const url of [
      'https://example.com',
      'http://example.com/a',
      'mailto:test@example.com',
      '/issues/1',
      '#part',
   ])
      assert(safeDescriptionLink(url));
   for (const url of [
      'javascript:alert(1)',
      'data:text/html,test',
      '//example.com',
      ' https://example.com',
      'java\nscript:alert(1)',
   ])
      assert(!safeDescriptionLink(url));
});

test('secret blocks survive Markdown round-trips without becoming inert source', () => {
   for (const source of [
      'Intro\n\n```flowie-secret id=block_1\nTOP SECRET\nline 2\n```\n\nOutro',
      '```flowie-secret\nno id yet\n```',
      '```flowie-secret id=has_fence\ncontains ``` inside\n```',
      '```flowie-secret id=empty\n\n```',
      '```ts\nconst normal = 1;\n```',
   ]) {
      const doc = descriptionDocument(source, markdown);
      assert.equal(
         doc.content?.some((node) => node.type === 'markdownSource'),
         false,
         source
      );
      assert(sameMarkdownMeaning(source, markdown.serialize(doc)), source);
      if (source.startsWith('```ts')) {
         assert(doc.content?.some((node) => node.type === 'codeBlock'));
         assert.equal(
            doc.content?.some((node) => node.type === 'secretBlock'),
            false
         );
      } else {
         assert(
            doc.content?.some((node) => node.type === 'secretBlock'),
            source
         );
      }
   }
   const parsed = markdown.parse('```flowie-secret id=block_1\nTOP SECRET\n```');
   const secret = parsed.content?.[0];
   assert.equal(secret?.type, 'secretBlock');
   assert.equal(secret?.attrs?.id, 'block_1');
   assert.equal(secret?.attrs?.content, 'TOP SECRET');
});

test('redaction and merge keep locked bodies by id and compute the unlock delay', () => {
   const locked =
      'Intro\n\n```flowie-secret id=abc\n\n```\n\nOutro\n\n```flowie-secret id=def\n\n```';
   const fresh =
      'Intro\n\n```flowie-secret id=abc\nfirst secret\n```\n\nOutro changed\n\n```flowie-secret id=def\nsecond\nline\n```';
   assert.equal(
      redactSecretBlocks('Intro\n\n```flowie-secret id=abc\nfirst secret\n```\n\nOutro'),
      'Intro\n\n```flowie-secret id=abc\n```\n\nOutro'
   );
   const merged = mergeSecretBodies(locked, fresh);
   assert(merged.includes('first secret'));
   assert(merged.includes('second\nline'));
   // Ordinary unsaved edits around the blocks are preserved.
   const edited = locked.replace('Intro', 'Intro edited').replace('Outro', 'Outro edited');
   const withSecrets = mergeSecretBodies(edited, fresh);
   assert(withSecrets.startsWith('Intro edited'));
   assert(withSecrets.includes('Outro edited'));
   assert(withSecrets.includes('first secret'));
   assert.equal(redactSecretBlocks(withSecrets).includes('first secret'), false);
   const now = Date.parse('2026-12-21T10:00:00Z');
   assert.equal(secretUnlockRemaining('2026-12-21T10:30:00Z', now), 30 * 60 * 1000);
   assert.equal(secretUnlockRemaining('2026-12-21T09:59:59Z', now), null);
   assert.equal(secretUnlockRemaining(null, now), null);
});

test('inline secrets round-trip in paragraphs and table cells, ordinary code stays code', () => {
   const awkward = 'a | b ` c  d %7C 100% \n end ';
   const inline = renderInlineSecret('s1', awkward);
   assert.deepEqual(parseInlineSecret(inline.slice(1, -1)), { id: 's1', content: awkward });
   for (const source of [
      `Login ${inline} then go`,
      `| Name | Value |\n| --- | --- |\n| pw | ${inline} |`,
   ]) {
      const json = markdown.parse(source);
      assert(JSON.stringify(json).includes(JSON.stringify(awkward).slice(1, -1)), source);
      assert(sameMarkdownMeaning(source, markdown.serialize(json)), source);
      const hidden = redactSecretBlocks(source);
      assert(hidden.includes('`flowie-secret id=s1`') && !hidden.includes('100%'));
      assert.equal(mergeSecretBodies(hidden, source), source);
   }
   for (const plain of ['Use `flowie-secret` here', 'Plain `code` span']) {
      assert(!JSON.stringify(markdown.parse(plain)).includes('secretInline'));
      assert.equal(markdown.serialize(markdown.parse(plain)), plain);
      assert.equal(redactSecretBlocks(plain), plain);
   }
});

test('nested fences are redacted and refilled, unsaved secrets survive a lock', () => {
   for (const source of [
      '- item\n\n  ```flowie-secret id=a\n  HIDDEN\n  two\n  ```\n\nafter',
      '> ```flowie-secret id=a\n> HIDDEN\n> ```\n\nafter',
   ]) {
      const hidden = redactSecretBlocks(source);
      assert(!hidden.includes('HIDDEN') && hidden.endsWith('after'));
      assert.equal(mergeSecretBodies(hidden, source), source);
   }
   const saved = '`flowie-secret id=old OLD`';
   const draft = `${saved} and \`flowie-secret id=new TYPED\``;
   const locked = redactSecretBlocks(draft, saved);
   assert(!locked.includes('OLD') && locked.includes('TYPED'));
});
