// node tests/wiki.test.mjs : lecture du Markdown du Wiki (sans navigateur).
import assert from 'node:assert/strict';
const { blocs, morceaux, ancre } = await import('../wiki.js');

const md = `# Titre

Intro sur
deux lignes.

## Les services

| Service | Rôle |
| --- | --- |
| Studio | Dépôt \`books\` |
| Supabase | **Base** |

- un
  suite
- deux

1. \`ingest\` : découpe
2. \`read\` : lecture

\`\`\`
a ──▶ b
| pas un tableau |
\`\`\`
`;
const b = blocs(md);
assert.deepEqual(b.map((x) => x.type), ['h', 'p', 'h', 'table', 'ul', 'ol', 'code']);
assert.equal(b[1].texte, 'Intro sur deux lignes.');
assert.deepEqual(b[3].entetes, ['Service', 'Rôle']);
assert.deepEqual(b[3].lignes[0], ['Studio', 'Dépôt `books`']);
assert.deepEqual(b[4].items, ['un suite', 'deux']);
assert.equal(b[5].items.length, 2);
assert.equal(b[6].texte, 'a ──▶ b\n| pas un tableau |');

assert.deepEqual(morceaux('Voir `x` et **y** sur https://ex.org/a.'), [
  { t: 'texte', v: 'Voir ' }, { t: 'code', v: 'x' }, { t: 'texte', v: ' et ' }, { t: 'gras', v: 'y' },
  { t: 'texte', v: ' sur ' }, { t: 'lien', v: 'https://ex.org/a' }, { t: 'texte', v: '.' }]);
assert.deepEqual(morceaux('<img src=x onerror=alert(1)>'), [{ t: 'texte', v: '<img src=x onerror=alert(1)>' }], 'le HTML reste du texte');
assert.equal(ancre('Anthropic / Claude (qui parle, offre Pro)'), 'wiki-anthropic-claude-qui-parle-offre-pro');
console.log('wiki : OK');
