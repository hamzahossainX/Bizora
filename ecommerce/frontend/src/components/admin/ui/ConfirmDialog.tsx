'use client';

import * as React from 'react';
import { create } from 'zustand';
import { Dialog } from './Dialog';
import { Button } from '@/components/ui/Button';

export interface ConfirmOptions {
  title: string;
  body?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'default' | 'danger';
}

interface ConfirmStore {
  isOpen: boolean;
  options: ConfirmOptions | null;
  resolver: ((val: boolean) => void) | null;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  handleClose: (result: boolean) => void;
}

export const useConfirmStore = create<ConfirmStore>((set, get) => ({
  isOpen: false,
  options: null,
  resolver: null,
  confirm: (options) => {
    return new Promise<boolean>((resolve) => {
      set({
        isOpen: true,
        options,
        resolver: resolve,
      });
    });
  },
  handleClose: (result: boolean) => {
    const { resolver } = get();
    if (resolver) {
      resolver(result);
    }
    set({
      isOpen: false,
      options: null,
      resolver: null,
    });
  },
}));

export function useConfirm() {
  const confirm = useConfirmStore((s) => s.confirm);
  return { confirm };
}

export function ConfirmHost() {
  const isOpen = useConfirmStore((s) => s.isOpen);
  const options = useConfirmStore((s) => s.options);
  const handleClose = useConfirmStore((s) => s.handleClose);

  if (!options) return null;

  const isDanger = options.tone === 'danger';

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) handleClose(false);
      }}
      title={options.title}
      footer={
        <>
          <Button
            variant="secondary"
            onClick={() => handleClose(false)}
            className="min-h-11"
          >
            {options.cancelLabel || 'Cancel'}
          </Button>
          <Button
            variant={isDanger ? 'secondary' : 'primary'}
            className={isDanger ? 'border-danger text-danger min-h-11' : 'min-h-11'}
            onClick={() => handleClose(true)}
          >
            {options.confirmLabel || 'Confirm'}
          </Button>
        </>
      }
    >
      {options.body && <div className="text-body text-fg">{options.body}</div>}
    </Dialog>
  );
}
