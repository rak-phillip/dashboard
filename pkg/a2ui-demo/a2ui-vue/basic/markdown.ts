export interface InlineSegment {
  text: string;
  strong?: boolean;
  code?: boolean;
}

export interface TextBlock {
  /** `p`, or `h2`–`h6`. Level 1 is reserved for the host page. */
  tag: string;
  segments: InlineSegment[];
}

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

    return { tag: 'p', segments: inline(paragraph.replace(/\n/g, ' ')) };
  });
}
