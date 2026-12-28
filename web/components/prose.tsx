/** Section text: paragraphs, "- " list items, and [To be confirmed: …] shown as highlighter. */
export function Prose({ text }: { text: string }) {
  const blocks: (string | string[])[] = [];
  for (const line of text.split('\n').map((l) => l.trim()).filter(Boolean)) {
    const item = /^[-•*]\s+(.*)$/.exec(line)?.[1];
    const last = blocks.at(-1);
    if (item === undefined) blocks.push(line);
    else if (Array.isArray(last)) last.push(item);
    else blocks.push([item]);
  }
  return blocks.map((block, i) =>
    Array.isArray(block) ? (
      <ul key={i}>{block.map((item, j) => <li key={j}><Marked text={item} /></li>)}</ul>
    ) : (
      <p key={i}><Marked text={block} /></p>
    ),
  );
}

function Marked({ text }: { text: string }) {
  return text.split(/(\[To be confirmed\b[^\]]*\]?)/i).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part));
}
