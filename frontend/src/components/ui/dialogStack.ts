import { useEffect, useEffectEvent, useId } from 'react';

// Every open modal and drawer, the top one last.
const openLayers: string[] = [];

// Sends key presses to the top dialog only. A layer keeps its place for as long as it is mounted:
// registering again on a re-render would lift a drawer above the dialog it opened.
export const useDialogLayer = (onKey: (e: KeyboardEvent) => void): void => {
  const id = useId();
  const handleKey = useEffectEvent(onKey);

  useEffect(() => {
    openLayers.push(id);
    const listener = (e: KeyboardEvent) => {
      if (openLayers.at(-1) === id) handleKey(e);
    };
    document.addEventListener('keydown', listener);
    return () => {
      document.removeEventListener('keydown', listener);
      openLayers.splice(openLayers.indexOf(id), 1);
    };
  }, [id]);
};
