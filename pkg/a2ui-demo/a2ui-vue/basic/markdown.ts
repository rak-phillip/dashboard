export interface InlineSegment {
  text: string;
  strong?: boolean;
  code?: boolean;
}

export interface TextBlock {
  /** `p`, `ul`, or `h2`–`h6`. Level 1 is reserved for the host page. */
  tag: string;
  segments: InlineSegment[];
  /** List items, for `ul` only. */
  items?: InlineSegment[][];
}

const LIST_ITEM = /^\s*[-*]\s+(.*)$/;

const INLINE = /(\*\*[^*]+\*\*|`[^`]+`)/;

function inline(text: string): InlineSegment[] {
  return text.split(INLINE).filter(Boolean).map((part) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return { text: part.slice(2, -2), strong: true };
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return { text: part.slice(1, -1), code: true };
    }

    return { text: part };
  });
}

/**
 * Parses the small Markdown subset the Basic Catalog's Text allows into
 * structured blocks. Output is rendered as text nodes, never as HTML, because
 * agent text is untrusted.
 */
export function parseSimpleMarkdown(source: string): TextBlock[] {
  return source.split(/\n{2,}/).map((paragraph) => paragraph.trim()).filter(Boolean).map((paragraph) => {
    const heading = /^(#{1,6})\s+(.*)$/s.exec(paragraph);

    if (heading) {
      return { tag: `h${ Math.max(2, heading[1].length) }`, segments: inline(heading[2]) };
    }

    // Consecutive "- " or "* " lines form a list; other lines join into paragraphs.
    const blocks: TextBlock[] = [];

    for (const line of paragraph.split('\n')) {
      const item = LIST_ITEM.exec(line);
      const last = blocks[blocks.length - 1];

      if (item) {
        if (last?.tag === 'ul') {
          last.items?.push(inline(item[1]));
        } else {
          blocks.push({
            tag: 'ul', segments: [], items: [inline(item[1])]
          });
        }
      } else if (last?.tag === 'p') {
        last.segments.push({ text: ' ' }, ...inline(line.trim()));
      } else {
        blocks.push({ tag: 'p', segments: inline(line.trim()) });
      }
    }

    return blocks;
  })
    .flat()
    .map((block) => (block.tag === 'p' ? { ...block, segments: mergeText(block.segments) } : block));
}

/** Joins adjacent plain-text segments, so soft line breaks read as one run of text. */
function mergeText(segments: InlineSegment[]): InlineSegment[] {
  return segments.reduce<InlineSegment[]>((out, segment) => {
    const last = out[out.length - 1];

    if (last && !last.strong && !last.code && !segment.strong && !segment.code) {
      out[out.length - 1] = { text: last.text + segment.text };
    } else {
      out.push(segment);
    }

    return out;
  }, []);
}
