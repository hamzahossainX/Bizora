'use client';

import * as React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/cn';

export function useUnsavedChanges(dirty: boolean) {
  React.useEffect(() => {
    if (!dirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [dirty]);
}

export interface UnsavedChangesBarProps {
  dirty: boolean;
  saving?: boolean;
  onSave: () => void;
  onDiscard: () => void;
  error?: string;
  className?: string;
}

export function UnsavedChangesBar({
  dirty,
  saving = false,
  onSave,
  onDiscard,
  error,
  className,
}: UnsavedChangesBarProps) {
  useUnsavedChanges(dirty);

  React.useEffect(() => {
    if (!dirty) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (!saving) {
          onSave();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [dirty, saving, onSave]);

  return (
    <AnimatePresence>
      {dirty && (
        <motion.div
          initial={{ y: '100%', opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: '100%', opacity: 0 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className={cn(
            'fixed bottom-6 left-1/2 -translate-x-1/2 z-(--aur-z-modal) w-[calc(100%-2rem)] max-w-2xl rounded-lg border border-border bg-surface p-4 shadow-float',
            'flex flex-wrap items-center justify-between gap-4',
            className,
          )}
        >
          <div className="flex items-center gap-3">
            <span className="font-medium text-body text-fg">Unsaved changes</span>
            {error && <span className="text-caption text-danger">{error}</span>}
          </div>

          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onDiscard}
              disabled={saving}
            >
              Discard
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={onSave}
              disabled={saving}
            >
              {saving ? 'Saving...' : 'Save'}
            </Button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
