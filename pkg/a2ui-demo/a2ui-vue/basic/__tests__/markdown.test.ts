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

describe('parseSimpleMarkdown lists', () => {
  it('turns "- " lines into a list after a paragraph', () => {
    expect(parseSimpleMarkdown('Checkout is broken.\n- **Pods:** none ready\n- **Fix:** port `8080`')).toStrictEqual([
      { tag: 'p', segments: [{ text: 'Checkout is broken.' }] },
      {
        tag:      'ul',
        segments: [],
        items:    [
          [{ text: 'Pods:', strong: true }, { text: ' none ready' }],
          [{ text: 'Fix:', strong: true }, { text: ' port ' }, { text: '8080', code: true }],
        ],
      },
    ]);
  });

  it('accepts "* " items and continues with a paragraph after the list', () => {
    expect(parseSimpleMarkdown('* one\n* two\nafter').map((b) => b.tag)).toStrictEqual(['ul', 'p']);
  });

  it('still joins soft line breaks into one paragraph', () => {
    expect(parseSimpleMarkdown('one\ntwo')).toStrictEqual([{ tag: 'p', segments: [{ text: 'one two' }] }]);
  });

  it('keeps HTML in list items as text', () => {
    expect(parseSimpleMarkdown('- <script>x</script>')[0].items).toStrictEqual([[{ text: '<script>x</script>' }]]);
  });
});
