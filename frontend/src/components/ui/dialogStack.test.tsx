import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { Drawer } from './Drawer.tsx';
import { Modal } from './Modal.tsx';

// onClose is a new function on every render, as in the pages.
const Screen = ({ onDrawerClose }: { onDrawerClose: () => void }) => {
  const [drawer, setDrawer] = useState(true);
  const [asking, setAsking] = useState(false);
  const [renders, setRenders] = useState(0);
  return (
    <>
      {drawer && (
        <Drawer
          label="Rule"
          title="Rule"
          onClose={() => {
            onDrawerClose();
            setDrawer(false);
          }}
        >
          <button onClick={() => setAsking(true)}>Archive</button>
        </Drawer>
      )}
      {asking && (
        <ConfirmDialog
          title="Archive it?"
          confirmLabel="Archive permanently"
          onConfirm={() => undefined}
          onCancel={() => setAsking(false)}
        >
          <button onClick={() => setRenders((n) => n + 1)}>Render again ({renders})</button>
        </ConfirmDialog>
      )}
    </>
  );
};

const drawer = () => screen.queryByRole('dialog', { name: 'Rule' });
const dialog = () => screen.queryByRole('dialog', { name: 'Archive it?' });

describe('dialogs on top of each other', () => {
  it('closes only the top one on Escape, then the one below', async () => {
    const onDrawerClose = vi.fn();
    render(<Screen onDrawerClose={onDrawerClose} />);
    await userEvent.click(screen.getByRole('button', { name: 'Archive' }));

    await userEvent.keyboard('{Escape}');
    expect(dialog()).not.toBeInTheDocument();
    expect(drawer()).toBeInTheDocument();
    expect(onDrawerClose).not.toHaveBeenCalled();

    await userEvent.keyboard('{Escape}');
    expect(drawer()).not.toBeInTheDocument();
    expect(onDrawerClose).toHaveBeenCalledTimes(1);
  });

  it('puts the focus back where it was when the dialog closes', async () => {
    render(<Screen onDrawerClose={() => undefined} />);
    const opener = screen.getByRole('button', { name: 'Archive' });
    await userEvent.click(opener);
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(opener).toHaveFocus();
  });

  it('keeps the order when the drawer renders again behind the dialog', async () => {
    render(<Screen onDrawerClose={() => undefined} />);
    await userEvent.click(screen.getByRole('button', { name: 'Archive' }));
    await userEvent.click(screen.getByRole('button', { name: /Render again/ }));

    await userEvent.keyboard('{Escape}');
    expect(dialog()).not.toBeInTheDocument();
    expect(drawer()).toBeInTheDocument();
  });

  it.each([
    ['modal', Modal],
    ['drawer', Drawer],
  ])('closes a %s alone, with its newest onClose', async (_, Dialog) => {
    const first = vi.fn();
    const second = vi.fn();
    const props = { label: 'One', title: 'One', children: 'x' };
    const { rerender } = render(<Dialog {...props} onClose={first} />);
    rerender(<Dialog {...props} onClose={second} />);
    await userEvent.keyboard('{Escape}');
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('keeps Tab inside a drawer', async () => {
    render(
      <Drawer label="One" title="One" onClose={() => undefined}>
        <button>Last</button>
      </Drawer>,
    );
    screen.getByRole('button', { name: 'Last' }).focus();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
  });
});
