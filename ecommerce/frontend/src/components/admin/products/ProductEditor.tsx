'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import { adminApi } from '@/lib/admin/browser';
import { useStaffStore, handleAdminAuthError } from '@/stores/admin/staff-store';
import { toast } from '@/stores/admin/toast-store';
import { toAdminMessage } from '@/lib/admin/errors';
import { isApiError } from '@/lib/api/errors';
import type { AdminCategory, AdminProduct, ProductInput, ImageRef } from '@/lib/admin/types';
import {
  emptyProductInput,
  productToInput,
  validateProduct,
  isEqualInput,
} from '@/lib/admin/validation/product';
import {
  PageHeader,
  Tabs,
  TabsContent,
  StatusPill,
  UnsavedChangesBar,
  Banner,
  EmptyState,
  Menu,
  type MenuItem,
} from '@/components/admin/ui';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Skeleton';
import { DetailsTab } from './DetailsTab';
import { ImagesTab } from './ImagesTab';
import { VariantsTab } from './VariantsTab';
import { MetadataTab } from './MetadataTab';
import { useMetaStore } from '@/stores/admin/meta-store';

export type ProductEditorProps =
  { mode: 'create'; initialInput?: ProductInput } | { mode: 'edit'; id: string };

export function ProductEditor(props: ProductEditorProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const staff = useStaffStore((s) => s.staff);
  const isViewer = staff?.role === 'viewer';
  const meta = useMetaStore((s) => s.meta);
  const loadMeta = useMetaStore((s) => s.load);

  React.useEffect(() => {
    loadMeta();
  }, [loadMeta]);

  const tabParam = searchParams.get('tab');
  const activeTab = tabParam || 'details';

  const [categories, setCategories] = React.useState<AdminCategory[]>([]);
  const [loading, setLoading] = React.useState(props.mode === 'edit');
  const [notFound, setNotFound] = React.useState(false);
  const [saved, setSaved] = React.useState<AdminProduct | null>(null);
  const [saving, setSaving] = React.useState(false);

  const initialCreate = React.useMemo(() => {
    if (props.mode === 'create' && props.initialInput) {
      return props.initialInput;
    }
    return emptyProductInput();
  }, [props]);

  const [input, setInput] = React.useState<ProductInput>(initialCreate);
  const [images, setImages] = React.useState<ImageRef[]>([]);
  const [slugEditedManually, setSlugEditedManually] = React.useState(
    props.mode === 'create' ? Boolean(props.initialInput?.slug) : true,
  );
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [staleCurrent, setStaleCurrent] = React.useState<AdminProduct | null>(null);

  // Load categories
  React.useEffect(() => {
    adminApi.categories
      .list()
      .then((cats) => setCategories(cats))
      .catch((err) => handleAdminAuthError(err));
  }, []);

  // In edit mode: load product
  React.useEffect(() => {
    if (props.mode !== 'edit') return;

    let active = true;

    adminApi.products
      .get(props.id)
      .then((p) => {
        if (!active) return;
        setSaved(p);
        setInput(productToInput(p));
        setImages(p.images);
        setSlugEditedManually(true);
      })
      .catch((err) => {
        if (!active) return;
        if (!handleAdminAuthError(err)) {
          if (isApiError(err) && err.status === 404) {
            setNotFound(true);
          } else {
            toast(toAdminMessage(err), { variant: 'danger' });
          }
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [props]);

  const isDirty = React.useMemo(() => {
    if (props.mode === 'create') {
      return !isEqualInput(input, emptyProductInput());
    }
    if (!saved) return false;
    return !isEqualInput(input, productToInput(saved));
  }, [props.mode, input, saved]);

  const handleTabChange = (nextTab: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('tab', nextTab);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  const handleImagesChange = (newImages: ImageRef[]) => {
    setImages(newImages);
    setInput((prev) => ({
      ...prev,
      images: newImages.map((img) => ({ mediaId: img.mediaId, alt: img.alt })),
    }));
  };

  const handleSave = async (overrideUpdatedAt?: string) => {
    if (isViewer || saving) return;

    // Client validation
    const validation = validateProduct(input);
    if (!validation.ok) {
      setErrors(validation.errors);
      // Switch tab if the first error is on images or variants
      const firstKey = Object.keys(validation.errors)[0] || '';
      if (firstKey.startsWith('variants')) {
        handleTabChange('variants');
      } else if (firstKey.startsWith('images')) {
        handleTabChange('images');
      }
      return;
    }

    setSaving(true);
    setErrors({});

    try {
      if (props.mode === 'create') {
        const res = await adminApi.products.create(input);
        toast('Product created', { variant: 'success' });
        router.replace(`/admin/products/${res.id}`);
      } else {
        const expectedUpdatedAt = overrideUpdatedAt || saved?.updatedAt || '';
        const res = await adminApi.products.update(props.id, input, expectedUpdatedAt);
        toast('Saved', { variant: 'success' });
        setSaved(res);
        setInput(productToInput(res));
        setImages(res.images);
        setStaleCurrent(null);
      }
    } catch (err) {
      if (!handleAdminAuthError(err)) {
        if (isApiError(err)) {
          if (err.code === 'STALE_WRITE') {
            const current = (err.details as Record<string, unknown> | undefined)?.current as
              AdminProduct | undefined;
            if (current) {
              setStaleCurrent(current);
            }
          } else if (err.fields) {
            const fieldMap: Record<string, string> = {};
            for (const [k, v] of Object.entries(err.fields)) {
              fieldMap[k] = Array.isArray(v) ? v[0] : String(v);
            }
            setErrors(fieldMap);
          } else {
            toast(toAdminMessage(err), { variant: 'danger' });
          }
        } else {
          toast(toAdminMessage(err), { variant: 'danger' });
        }
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDiscard = () => {
    if (props.mode === 'create') {
      setInput(initialCreate);
    } else if (saved) {
      setInput(productToInput(saved));
    }
    setErrors({});
    setStaleCurrent(null);
  };

  const handleSetStatus = async (nextActive: boolean) => {
    if (props.mode !== 'edit' || !saved || isViewer) return;
    try {
      const res = await adminApi.products.setStatus(props.id, nextActive, saved.updatedAt);
      toast(nextActive ? 'Product restored' : 'Product archived', { variant: 'success' });
      setSaved(res);
      setInput(productToInput(res));
    } catch (err) {
      toast(toAdminMessage(err), { variant: 'danger' });
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-12 w-full" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-8 space-y-6">
            <Skeleton className="h-64 w-full rounded-lg" />
            <Skeleton className="h-48 w-full rounded-lg" />
          </div>
          <div className="lg:col-span-4 space-y-6">
            <Skeleton className="h-32 w-full rounded-lg" />
            <Skeleton className="h-48 w-full rounded-lg" />
          </div>
        </div>
      </div>
    );
  }

  if (notFound) {
    return (
      <EmptyState
        title="Product not found."
        description="The product you are looking for does not exist or has been deleted."
        action={
          <Button asChild>
            <Link href="/admin/products">Back to products</Link>
          </Button>
        }
      />
    );
  }

  const tabs = [
    { value: 'details', label: 'Details' },
    { value: 'images', label: 'Images' },
    { value: 'variants', label: 'Variants' },
    ...(props.mode === 'edit' ? [{ value: 'metadata', label: 'Metadata' }] : []),
  ];

  const menuItems: MenuItem[] = [];
  if (props.mode === 'edit' && saved) {
    menuItems.push({
      label: 'View in store',
      onSelect: () => window.open(`/products/${saved.slug}`, '_blank', 'noopener'),
    });
    if (!isViewer) {
      if (input.isActive) {
        menuItems.push({
          label: 'Archive',
          onSelect: () => handleSetStatus(false),
          tone: 'danger',
        });
      } else {
        menuItems.push({
          label: 'Restore',
          onSelect: () => handleSetStatus(true),
        });
      }
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <PageHeader
        title={props.mode === 'create' ? 'New product' : input.name || 'Edit product'}
        description={
          <Link
            href="/admin/products"
            className="text-caption text-fg-muted hover:text-fg inline-flex items-center gap-1"
          >
            ← Back to products
          </Link>
        }
        actions={
          <div className="flex items-center gap-3">
            {props.mode === 'edit' && <StatusPill kind="active" value={input.isActive} />}
            {menuItems.length > 0 && <Menu items={menuItems} />}
          </div>
        }
      />

      {/* Stale Write Banner */}
      {staleCurrent && (
        <Banner
          tone="warning"
          action={
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setInput(productToInput(staleCurrent));
                  setSaved(staleCurrent);
                  setStaleCurrent(null);
                }}
              >
                Load latest
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => handleSave(staleCurrent.updatedAt)}
              >
                Keep my changes
              </Button>
            </div>
          }
        >
          Someone else changed this while you were editing. Review the latest version.
        </Banner>
      )}

      {/* Validation Error Summary */}
      {Object.keys(errors).length > 0 && (
        <div role="alert" className="rounded-md border border-danger/30 bg-danger/10 p-4 space-y-2">
          <div className="font-medium text-danger text-body">Please fix these fields:</div>
          <ul className="list-disc pl-5 space-y-1 text-caption text-danger">
            {Object.entries(errors).map(([path, msg]) => (
              <li key={path}>
                <a
                  href={`#field-${path.replace(/\./g, '-')}`}
                  className="underline hover:text-fg font-medium"
                >
                  {msg}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={handleTabChange} tabs={tabs}>
        <TabsContent value="details" className="pt-6">
          <DetailsTab
            input={input}
            setInput={setInput}
            categories={categories}
            isViewer={isViewer}
            errors={errors}
            slugEditedManually={slugEditedManually}
            setSlugEditedManually={setSlugEditedManually}
          />
        </TabsContent>

        <TabsContent value="images" className="pt-6">
          <ImagesTab
            images={images}
            max={meta?.maxImagesPerProduct || 12}
            disabled={isViewer}
            onChange={handleImagesChange}
          />
        </TabsContent>

        <TabsContent value="variants" className="pt-6">
          <VariantsTab
            options={input.options}
            variants={input.variants}
            productNumber={props.mode === 'edit' ? props.id : 'NEW'}
            errors={errors}
            disabled={isViewer}
            onChange={(nextOptions, nextVariants) =>
              setInput((prev) => ({
                ...prev,
                options: nextOptions,
                variants: nextVariants,
              }))
            }
          />
        </TabsContent>

        {props.mode === 'edit' && saved && (
          <TabsContent value="metadata" className="pt-6">
            <MetadataTab product={saved} />
          </TabsContent>
        )}
      </Tabs>

      {/* Unsaved changes bar (only for non-viewers) */}
      {!isViewer && (
        <UnsavedChangesBar
          dirty={isDirty}
          saving={saving}
          onSave={() => handleSave()}
          onDiscard={handleDiscard}
        />
      )}
    </div>
  );
}
