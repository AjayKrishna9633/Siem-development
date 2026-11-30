import React from 'react';
import { orDash } from '../../utils/inventory.ts';

// Long values (commands, vendors) are cut to one line; the full text is in the tooltip.
export const ClippedText: React.FC<{ text: string | null }> = ({ text }) => (
  <span className="block max-w-[28rem] truncate" title={text ?? undefined}>
    {orDash(text)}
  </span>
);
