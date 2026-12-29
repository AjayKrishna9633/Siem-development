import React from 'react';

// "Deobfuscate/Decode" is wider than a column, so a line may end after a slash.
export const TechniqueName: React.FC<{ name: string | null }> = ({ name }) =>
  (name ?? 'Unknown technique').split('/').map((part, index) => (
    <React.Fragment key={index}>
      {index > 0 && (
        <>
          /<wbr />
        </>
      )}
      {part}
    </React.Fragment>
  ));
