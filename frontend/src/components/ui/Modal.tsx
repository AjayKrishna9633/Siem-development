import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { cn } from '@/lib/cn.ts';
import { useDialogLayer } from './dialogStack.ts';

interface IModalProps {
  title: string;
  description?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  className?: string;
  icon?: React.ReactNode;
  size?: 'sm' | 'md';
}

export const Modal: React.FC<IModalProps> = ({
  title,
  description,
  onClose,
  children,
  className,
  icon,
  size = 'md',
}) => {
  // Read while rendering: an autoFocus inside has moved the focus by the time effects run.
  const [opener] = useState(() => document.activeElement);
  useEffect(
    () => () => {
      if (opener instanceof HTMLElement) opener.focus();
    },
    [opener],
  );

  useDialogLayer((e) => {
    if (e.key === 'Escape') onClose();
  });

  return createPortal(
    <div
      className={cn(
        'fixed inset-0 z-50 flex justify-center overflow-y-auto bg-canvas/80 px-4 backdrop-blur-[2px]',
        size === 'sm' ? 'items-start pt-[18vh]' : 'items-start py-16',
      )}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          'relative w-full rounded border border-line-strong bg-surface p-5 shadow-2xl shadow-black/50',
          size === 'sm' ? 'max-w-[440px]' : 'max-w-[560px]',
          className,
        )}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 text-muted hover:text-ink"
          aria-label="Close"
        >
          <X className="size-4" />
        </button>
        <div className="flex gap-3 pr-8">
          {icon}
          <div>
            <h2 className="text-lg font-semibold text-ink">{title}</h2>
            {description && <p className="mt-1 text-sm text-muted">{description}</p>}
          </div>
        </div>
        <div className="mt-5">{children}</div>
      </div>
    </div>,
    document.body,
  );
};
