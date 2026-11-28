'use client';

import * as React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { useToastStore, type ToastKind } from '@/stores/admin/toast-store';
import { IconButton } from '@/components/ui/IconButton';
import { cn } from '@/lib/cn';

function ToastIcon({ kind }: { kind: ToastKind }) {
  if (kind === 'success') {
    return <CheckCircle2 size={18} strokeWidth={1.5} className="text-success shrink-0" />;
  }
  if (kind === 'error') {
    return <AlertCircle size={18} strokeWidth={1.5} className="text-danger shrink-0" />;
  }
  return <Info size={18} strokeWidth={1.5} className="text-accent shrink-0" />;
}

export function Toaster() {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);

  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      className="fixed bottom-4 right-4 z-(--aur-z-toast) flex flex-col gap-2 pointer-events-none max-w-sm w-full"
    >
      <AnimatePresence>
        {toasts.map((item) => (
          <motion.div
            key={item.id}
            initial={{ opacity: 0, x: 24, scale: 0.95 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95, transition: { duration: 0.15 } }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className={cn(
              'pointer-events-auto flex items-start gap-3 rounded-xl border border-border/70 bg-surface/95 backdrop-blur-xl p-4 shadow-xl glow-accent',
              item.kind === 'error' && 'border-danger/50 bg-danger/5',
              item.kind === 'success' && 'border-success/40 bg-success/5',
            )}
          >
            <div className="pt-0.5">
              <ToastIcon kind={item.kind} />
            </div>

            <div className="flex-1 text-body text-fg break-words">{item.message}</div>

            <IconButton
              aria-label="Dismiss"
              className="shrink-0 -mr-1 -mt-1 h-7 w-7 min-h-0 min-w-0"
              onClick={() => dismiss(item.id)}
            >
              <X size={14} strokeWidth={1.5} aria-hidden="true" />
            </IconButton>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
