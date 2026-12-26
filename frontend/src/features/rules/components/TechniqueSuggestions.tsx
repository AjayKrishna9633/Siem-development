import React from 'react';
import { MITRE_TECHNIQUES } from '../constants/mitreTechniques.ts';

const MAX = 30;

// Suggestions for an input, matching the ID or the name. Only a few at a time: there are 700.
export const TechniqueSuggestions: React.FC<{ id: string; text: string }> = ({ id, text }) => {
  const typed = text.trim().toLowerCase();
  const matches = typed
    ? Object.entries(MITRE_TECHNIQUES)
        .filter(([key, name]) => `${key} ${name}`.toLowerCase().includes(typed))
        .slice(0, MAX)
    : [];
  return (
    <datalist id={id}>
      {matches.map(([key, name]) => (
        <option key={key} value={key}>
          {name}
        </option>
      ))}
    </datalist>
  );
};
