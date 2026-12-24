/** What each kind of block is called in the app: the margin's cards and, since 0.13.0, the review page. */
import type { Block } from '@inklog/core';

export const TYPE_NAMES: Record<Block['type'], string> = {
  p: 'Normal text',
  h1: 'Title',
  h2: 'Heading',
  h3: 'Subheading',
  li: 'Bulleted item',
  ol: 'Numbered item',
  task: 'Checklist item',
  quote: 'Quote',
  callout: 'Callout',
  code: 'Code block',
  hr: 'Divider',
  table: 'Table',
  image: 'Image',
  canvas: 'Drawing',
};
