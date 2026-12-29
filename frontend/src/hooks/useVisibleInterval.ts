import { useEffect } from 'react';

// Refreshes on a timer, but only while the tab is visible, and at once when it becomes visible.
export const useVisibleInterval = (callback: () => void, ms: number) => {
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === 'visible') callback();
    };
    const timer = setInterval(tick, ms);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [callback, ms]);
};
