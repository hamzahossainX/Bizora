'use client';

import * as React from 'react';
import Image from 'next/image';
import { GripVertical, Plus, ArrowUp, ArrowDown, Trash2, Edit } from 'lucide-react';
import { PageHeader } from '@/components/admin/ui/PageHeader';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { CategoryDrawer } from './CategoryDrawer';
import { useConfirm } from '@/components/admin/ui/ConfirmDialog';
import { useStaffStore } from '@/stores/admin/staff-store';
import { adminApi } from '@/lib/admin/browser';
import { toAdminMessage } from '@/lib/admin/errors';
import { toast } from '@/stores/admin/toast-store';
import type { AdminCategory } from '@/lib/admin/types';

export function CategoriesView() {
  const staff = useStaffStore((s) => s.staff);
  const isViewer = staff?.role === 'viewer';
  const { confirm } = useConfirm();

  const [categories, setCategories] = React.useState<AdminCategory[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [selectedCategory, setSelectedCategory] = React.useState<AdminCategory | null>(null);
  const [draggedIndex, setDraggedIndex] = React.useState<number | null>(null);
  const [reloadKey, setReloadKey] = React.useState(0);

  const fetchCategories = React.useCallback(() => {
    setReloadKey((k) => k + 1);
  }, []);

  React.useEffect(() => {
    let active = true;
    adminApi.categories
      .list()
      .then((items) => {
        if (!active) return;
        setCategories(items);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        toast.error('Failed to load categories.');
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [reloadKey]);

  const handleOpenAdd = () => {
    setSelectedCategory(null);
    setDrawerOpen(true);
  };

  const handleOpenEdit = (cat: AdminCategory) => {
    setSelectedCategory(cat);
    setDrawerOpen(true);
  };

  const handleReorder = async (newCategories: AdminCategory[]) => {
    const prev = [...categories];
    setCategories(newCategories);

    try {
      const ids = newCategories.map((c) => c.id);
      await adminApi.categories.reorder(ids);
      toast.success('Order saved');
    } catch {
      setCategories(prev);
      toast.error('Failed to reorder categories.');
    }
  };

  const handleMove = (index: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= categories.length) return;

    const updated = [...categories];
    const [moved] = updated.splice(index, 1);
    updated.splice(targetIndex, 0, moved);
    handleReorder(updated);
  };

  const handleDragStart = (e: React.DragEvent<HTMLLIElement>, index: number) => {
    if (isViewer) return;
    setDraggedIndex(index);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: React.DragEvent<HTMLLIElement>) => {
    if (isViewer) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  };

  const handleDrop = (e: React.DragEvent<HTMLLIElement>, index: number) => {
    if (isViewer || draggedIndex === null || draggedIndex === index) return;
    e.preventDefault();

    const updated = [...categories];
    const [moved] = updated.splice(draggedIndex, 1);
    updated.splice(index, 0, moved);
    setDraggedIndex(null);
    handleReorder(updated);
  };

  const handleDelete = async (cat: AdminCategory) => {
    if (isViewer) return;

    const ok = await confirm({
      title: `Delete ${cat.name}?`,
      body: "This can't be undone.",
      confirmLabel: 'Delete',
      tone: 'danger',
    });
    if (!ok) return;

    try {
      await adminApi.categories.remove(cat.id);
      toast.success('Category deleted');
      fetchCategories();
    } catch (err: unknown) {
      toast.error(toAdminMessage(err));
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Categories"
        description="Organise your catalog into customer-facing collections."
        actions={
          !isViewer ? (
            <Button onClick={handleOpenAdd} className="gap-2">
              <Plus size={16} aria-hidden="true" />
              <span>Add category</span>
            </Button>
          ) : undefined
        }
      />

      {loading ? (
        <div className="rounded-lg border border-border bg-surface p-8 text-center text-body text-fg-muted">
          Loading categories...
        </div>
      ) : categories.length === 0 ? (
        <div className="rounded-lg border border-border bg-surface p-12 text-center space-y-3">
          <p className="text-body font-medium text-fg">No categories yet</p>
          <p className="text-caption text-fg-muted max-w-sm mx-auto">
            Create categories to arrange products into curated collections on your storefront.
          </p>
          {!isViewer && (
            <Button onClick={handleOpenAdd} variant="secondary" size="sm">
              Create category
            </Button>
          )}
        </div>
      ) : (
        <ol className="divide-y divide-border rounded-lg border border-border bg-surface">
          {categories.map((cat, index) => {
            const hasImage = !!cat.image?.url;
            return (
              <li
                key={cat.id}
                draggable={!isViewer}
                onDragStart={(e) => handleDragStart(e, index)}
                onDragOver={handleDragOver}
                onDrop={(e) => handleDrop(e, index)}
                className="group flex flex-wrap items-center justify-between gap-4 p-4 transition-colors hover:bg-surface-2 cursor-pointer"
                onClick={() => handleOpenEdit(cat)}
              >
                <div className="flex items-center gap-3">
                  {!isViewer ? (
                    <div
                      className="cursor-grab text-fg-muted hover:text-fg p-1 active:cursor-grabbing"
                      aria-label="Drag to reorder"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <GripVertical size={18} aria-hidden="true" />
                    </div>
                  ) : null}

                  {hasImage ? (
                    <div
                      style={{ width: 48, height: 60 }}
                      className="relative shrink-0 overflow-hidden rounded border border-border bg-surface-2"
                    >
                      <Image
                        src={cat.image!.url}
                        alt={cat.image!.alt || cat.name}
                        fill
                        className="object-cover"
                        sizes="48px"
                      />
                    </div>
                  ) : (
                    <div
                      style={{ width: 48, height: 60 }}
                      className="flex shrink-0 items-center justify-center rounded border border-border bg-surface-2 text-caption text-fg-muted"
                    >
                      —
                    </div>
                  )}

                  <div className="space-y-1">
                    <p className="text-body font-medium text-fg">{cat.name}</p>
                    <div className="flex items-center gap-2 text-caption text-fg-muted">
                      <span className="font-mono">{cat.slug}</span>
                      <span>•</span>
                      <span>
                        {cat.productCount} {cat.productCount === 1 ? 'product' : 'products'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                  {!isViewer ? (
                    <>
                      <IconButton
                        aria-label={`Move ${cat.name} up`}
                        variant="ghost"
                        size="sm"
                        disabled={index === 0}
                        onClick={() => handleMove(index, 'up')}
                      >
                        <ArrowUp size={16} />
                      </IconButton>
                      <IconButton
                        aria-label={`Move ${cat.name} down`}
                        variant="ghost"
                        size="sm"
                        disabled={index === categories.length - 1}
                        onClick={() => handleMove(index, 'down')}
                      >
                        <ArrowDown size={16} />
                      </IconButton>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleOpenEdit(cat)}
                        className="gap-1.5"
                      >
                        <Edit size={14} aria-hidden="true" />
                        <span>Edit</span>
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleDelete(cat)}
                        className="gap-1.5 text-danger hover:text-danger"
                      >
                        <Trash2 size={14} aria-hidden="true" />
                        <span>Delete</span>
                      </Button>
                    </>
                  ) : (
                    <Button variant="ghost" size="sm" onClick={() => handleOpenEdit(cat)}>
                      View
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}

      <CategoryDrawer
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        category={selectedCategory}
        onSaved={fetchCategories}
        readOnly={isViewer}
      />
    </div>
  );
}
