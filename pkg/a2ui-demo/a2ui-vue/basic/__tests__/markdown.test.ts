import { parseSimpleMarkdown } from '../markdown';

describe('parseSimpleMarkdown', () => {
  it.each([
    ['', []],
    ['   ', []],
    ['plain', [{ tag: 'p', segments: [{ text: 'plain' }] }]],
    ['## Title', [{ tag: 'h2', segments: [{ text: 'Title' }] }]],
    ['### Title', [{ tag: 'h3', segments: [{ text: 'Title' }] }]],
    ['# Title', [{ tag: 'h2', segments: [{ text: 'Title' }] }]],
    ['#NoSpace', [{ tag: 'p', segments: [{ text: '#NoSpace' }] }]],
  ])('parses %j', (source, expected) => {
    expect(parseSimpleMarkdown(source)).toStrictEqual(expected);
  });

  it('splits bold and code spans', () => {
    expect(parseSimpleMarkdown('Probe on **8081**, use `8080`.')).toStrictEqual([{
      tag:      'p',
      segments: [{ text: 'Probe on ' }, { text: '8081', strong: true }, { text: ', use ' }, { text: '8080', code: true }, { text: '.' }],
    }]);
  });

  it('splits paragraphs on blank lines and joins soft line breaks', () => {
    expect(parseSimpleMarkdown('one\ntwo\n\nthree')).toStrictEqual([
      { tag: 'p', segments: [{ text: 'one two' }] },
      { tag: 'p', segments: [{ text: 'three' }] },
    ]);
  });

  it('keeps HTML as literal text', () => {
    expect(parseSimpleMarkdown('<img src=x onerror=alert(1)>')).toStrictEqual([
      { tag: 'p', segments: [{ text: '<img src=x onerror=alert(1)>' }] },
    ]);
  });

  it('leaves unmatched markers as text', () => {
    expect(parseSimpleMarkdown('**open')).toStrictEqual([{ tag: 'p', segments: [{ text: '**open' }] }]);
  });
});
