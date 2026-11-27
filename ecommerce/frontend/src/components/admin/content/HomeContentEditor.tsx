'use client';

import * as React from 'react';
import {
  Truck,
  Leaf,
  RotateCcw,
  Shield,
  ArrowUp,
  ArrowDown,
  Plus,
  Trash2,
  ExternalLink,
} from 'lucide-react';
import { PageHeader } from '@/components/admin/ui/PageHeader';
import { SectionCard } from '@/components/admin/ui/SectionCard';
import { Banner } from '@/components/admin/ui/Banner';
import { UnsavedChangesBar } from '@/components/admin/ui/UnsavedChangesBar';
import { HeroPreview } from './HeroPreview';
import { MediaPicker } from '@/components/admin/media/MediaPicker';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Checkbox } from '@/components/ui/Checkbox';
import { Spinner } from '@/components/ui/Spinner';
import { useStaffStore } from '@/stores/admin/staff-store';
import { toast } from '@/stores/admin/toast-store';
import { adminApi } from '@/lib/admin/browser';
import { toAdminMessage } from '@/lib/admin/errors';
import { isApiError } from '@/lib/api/errors';
import {
  homeToInput,
  validateHome,
  isEqualHome,
  type HomeFormInput,
} from '@/lib/admin/validation/home';
import type { AdminHomeContent, AdminCategory, Media } from '@/lib/admin/types';

export function HomeContentEditor() {
  const staff = useStaffStore((s) => s.staff);
  const isViewer = staff?.role === 'viewer';

  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  const [savedData, setSavedData] = React.useState<AdminHomeContent | null>(null);
  const [input, setInput] = React.useState<HomeFormInput | null>(null);
  const [initialInput, setInitialInput] = React.useState<HomeFormInput | null>(null);

  const [heroImageUrl, setHeroImageUrl] = React.useState<string>('');
  const [editorialImageUrl, setEditorialImageUrl] = React.useState<string>('');

  const [categories, setCategories] = React.useState<AdminCategory[]>([]);
  const [staleCurrent, setStaleCurrent] = React.useState<AdminHomeContent | null>(null);

  const [pickerOpen, setPickerOpen] = React.useState(false);
  const [pickerTarget, setPickerTarget] = React.useState<'hero' | 'editorial' | null>(null);

  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);

  // Load content and categories
  React.useEffect(() => {
    let active = true;
    Promise.all([adminApi.content.getHome(), adminApi.categories.list()])
      .then(([homeData, catList]) => {
        if (!active) return;
        setSavedData(homeData);
        const formInput = homeToInput(homeData);
        setInput(formInput);
        setInitialInput(formInput);
        setHeroImageUrl(homeData.hero.image.url);
        setEditorialImageUrl(homeData.editorial.image.url);
        setCategories(catList);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(toAdminMessage(err));
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const isDirty = React.useMemo(() => {
    if (!input || !initialInput) return false;
    return !isEqualHome(input, initialInput);
  }, [input, initialInput]);

  const handleSave = async (overrideUpdatedAt?: string) => {
    if (!input || !savedData || isViewer) return;

    const validation = validateHome(input);
    if (!validation.ok) {
      setErrors(validation.errors);
      return;
    }
    setErrors({});
    setSaving(true);

    try {
      const expectedUpdatedAt = overrideUpdatedAt || staleCurrent?.updatedAt || savedData.updatedAt;
      const res = await adminApi.content.updateHome({
        ...input,
        expectedUpdatedAt,
      });

      toast('Home page updated', { variant: 'success' });
      setSavedData(res);
      const updatedInput = homeToInput(res);
      setInput(updatedInput);
      setInitialInput(updatedInput);
      setHeroImageUrl(res.hero.image.url);
      setEditorialImageUrl(res.editorial.image.url);
      setStaleCurrent(null);
    } catch (err) {
      if (isApiError(err)) {
        if (err.code === 'STALE_WRITE') {
          const current = (err.details as Record<string, unknown> | undefined)?.current as
            AdminHomeContent | undefined;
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
    } finally {
      setSaving(false);
    }
  };

  const handleDiscard = () => {
    if (!initialInput || !savedData) return;
    setInput(JSON.parse(JSON.stringify(initialInput)));
    setHeroImageUrl(savedData.hero.image.url);
    setEditorialImageUrl(savedData.editorial.image.url);
    setErrors({});
  };

  const handleCategoryToggle = (slug: string, checked: boolean) => {
    if (!input) return;
    const current = [...input.featuredCategorySlugs];
    if (checked) {
      if (current.length < 4 && !current.includes(slug)) {
        setInput({
          ...input,
          featuredCategorySlugs: [...current, slug],
        });
      }
    } else {
      setInput({
        ...input,
        featuredCategorySlugs: current.filter((s) => s !== slug),
      });
    }
  };

  const handleCategoryMove = (slug: string, direction: 'up' | 'down') => {
    if (!input) return;
    const current = [...input.featuredCategorySlugs];
    const index = current.indexOf(slug);
    if (index === -1) return;

    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= current.length) return;

    const temp = current[index];
    current[index] = current[targetIndex];
    current[targetIndex] = temp;

    setInput({
      ...input,
      featuredCategorySlugs: current,
    });
  };

  const handleAddParagraph = () => {
    if (!input || input.editorial.body.length >= 4) return;
    setInput({
      ...input,
      editorial: {
        ...input.editorial,
        body: [...input.editorial.body, ''],
      },
    });
  };

  const handleRemoveParagraph = (idx: number) => {
    if (!input || input.editorial.body.length <= 1) return;
    const newBody = input.editorial.body.filter((_, i) => i !== idx);
    setInput({
      ...input,
      editorial: {
        ...input.editorial,
        body: newBody,
      },
    });
  };

  const handleMediaChosen = (media: Media[]) => {
    if (!media.length || !input || !pickerTarget) return;
    const item = media[0];

    if (pickerTarget === 'hero') {
      setInput({
        ...input,
        hero: {
          ...input.hero,
          imageMediaId: item.id,
          imageAlt: input.hero.imageAlt || item.alt || '',
        },
      });
      setHeroImageUrl(item.url);
    } else if (pickerTarget === 'editorial') {
      setInput({
        ...input,
        editorial: {
          ...input.editorial,
          imageMediaId: item.id,
          imageAlt: input.editorial.imageAlt || item.alt || '',
        },
      });
      setEditorialImageUrl(item.url);
    }
    setPickerOpen(false);
    setPickerTarget(null);
  };

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Spinner className="size-8" />
      </div>
    );
  }

  if (loadError || !input) {
    return (
      <div className="p-6">
        <Banner tone="danger">{loadError || 'Failed to load home page content'}</Banner>
      </div>
    );
  }

  const selectedSlugs = input.featuredCategorySlugs;
  const isMaxCategories = selectedSlugs.length >= 4;

  return (
    <div className="space-y-6 pb-24">
      <PageHeader
        title="Home page"
        description="What visitors see first."
        actions={
          <Button asChild variant="secondary" size="sm">
            <a
              href="/"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5"
            >
              <span>View home page</span>
              <ExternalLink size={14} />
            </a>
          </Button>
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
                  const updated = homeToInput(staleCurrent);
                  setInput(updated);
                  setSavedData(staleCurrent);
                  setHeroImageUrl(staleCurrent.hero.image.url);
                  setEditorialImageUrl(staleCurrent.editorial.image.url);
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

      {isViewer && (
        <Banner tone="info">
          Staff with viewer role cannot edit home page content. Controls are read-only.
        </Banner>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Main Editor Forms */}
        <div className="space-y-6 lg:col-span-8">
          {/* Card: Hero */}
          <SectionCard title="Hero" description="The top section of the home page.">
            <div className="space-y-4">
              <div>
                <label
                  htmlFor="field-hero-eyebrow"
                  className="mb-1 block text-small font-medium text-fg"
                >
                  Eyebrow
                </label>
                <Input
                  id="field-hero-eyebrow"
                  value={input.hero.eyebrow}
                  disabled={isViewer}
                  onChange={(e) =>
                    setInput({
                      ...input,
                      hero: { ...input.hero, eyebrow: e.target.value },
                    })
                  }
                />
              </div>

              <div>
                <label
                  htmlFor="field-hero-headline"
                  className="mb-1 block text-small font-medium text-fg"
                >
                  Headline
                </label>
                <Input
                  id="field-hero-headline"
                  value={input.hero.headline}
                  disabled={isViewer}
                  aria-invalid={Boolean(errors['hero.headline'])}
                  onChange={(e) =>
                    setInput({
                      ...input,
                      hero: { ...input.hero, headline: e.target.value },
                    })
                  }
                />
                {errors['hero.headline'] && (
                  <p className="mt-1 text-small text-danger">{errors['hero.headline']}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="field-hero-subheadline"
                  className="mb-1 block text-small font-medium text-fg"
                >
                  Subheadline
                </label>
                <textarea
                  id="field-hero-subheadline"
                  rows={2}
                  value={input.hero.subheadline}
                  disabled={isViewer}
                  className="w-full rounded-sm border border-border-strong bg-surface p-3 text-body text-fg focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                  onChange={(e) =>
                    setInput({
                      ...input,
                      hero: { ...input.hero, subheadline: e.target.value },
                    })
                  }
                />
              </div>

              {/* Hero Image */}
              <div className="rounded-md border border-border p-4">
                <span className="block text-small font-medium text-fg mb-2">Hero Image</span>
                <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
                  <div
                    className="relative overflow-hidden rounded border border-border bg-surface-2 shrink-0"
                    style={{ width: 120, height: 80 }}
                  >
                    {heroImageUrl ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={heroImageUrl}
                        alt={input.hero.imageAlt || 'Hero image'}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-caption text-fg-muted">
                        No image
                      </div>
                    )}
                  </div>
                  <div className="space-y-2 flex-1">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={isViewer}
                      onClick={() => {
                        setPickerTarget('hero');
                        setPickerOpen(true);
                      }}
                    >
                      Change image
                    </Button>
                    <div>
                      <label
                        htmlFor="field-hero-image-alt"
                        className="block text-caption text-fg-muted mb-1"
                      >
                        Alt text
                      </label>
                      <Input
                        id="field-hero-image-alt"
                        placeholder="Describe the image for screen readers"
                        value={input.hero.imageAlt}
                        disabled={isViewer}
                        onChange={(e) =>
                          setInput({
                            ...input,
                            hero: { ...input.hero, imageAlt: e.target.value },
                          })
                        }
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Hero CTA */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="field-hero-cta-label"
                    className="mb-1 block text-small font-medium text-fg"
                  >
                    Button label
                  </label>
                  <Input
                    id="field-hero-cta-label"
                    value={input.hero.cta.label}
                    disabled={isViewer}
                    aria-invalid={Boolean(errors['hero.cta.label'])}
                    onChange={(e) =>
                      setInput({
                        ...input,
                        hero: {
                          ...input.hero,
                          cta: { ...input.hero.cta, label: e.target.value },
                        },
                      })
                    }
                  />
                  {errors['hero.cta.label'] && (
                    <p className="mt-1 text-small text-danger">{errors['hero.cta.label']}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="field-hero-cta-href"
                    className="mb-1 block text-small font-medium text-fg"
                  >
                    Button link
                  </label>
                  <Input
                    id="field-hero-cta-href"
                    value={input.hero.cta.href}
                    disabled={isViewer}
                    aria-invalid={Boolean(errors['hero.cta.href'])}
                    onChange={(e) =>
                      setInput({
                        ...input,
                        hero: {
                          ...input.hero,
                          cta: { ...input.hero.cta, href: e.target.value },
                        },
                      })
                    }
                  />
                  {errors['hero.cta.href'] && (
                    <p className="mt-1 text-small text-danger">{errors['hero.cta.href']}</p>
                  )}
                </div>
              </div>
            </div>
          </SectionCard>

          {/* Card: Featured categories */}
          <SectionCard
            title="Featured categories"
            description="Up to 4 categories displayed on the home page."
          >
            <div className="space-y-4">
              {isMaxCategories && (
                <p className="text-small text-fg-muted font-medium">Up to 4 categories.</p>
              )}
              {errors['featuredCategorySlugs'] && (
                <p className="text-small text-danger">{errors['featuredCategorySlugs']}</p>
              )}

              <div className="divide-y divide-border rounded-md border border-border">
                {categories.map((cat) => {
                  const isSelected = selectedSlugs.includes(cat.slug);
                  const selectedIndex = selectedSlugs.indexOf(cat.slug);

                  return (
                    <div key={cat.id} className="flex items-center justify-between p-3">
                      <Checkbox
                        id={`cat-${cat.slug}`}
                        label={cat.name}
                        checked={isSelected}
                        disabled={isViewer || (!isSelected && isMaxCategories)}
                        onCheckedChange={(checked) => handleCategoryToggle(cat.slug, checked)}
                      />

                      {isSelected && (
                        <div className="flex items-center gap-1">
                          <IconButton
                            aria-label={`Move ${cat.name} up`}
                            variant="ghost"
                            size="sm"
                            disabled={isViewer || selectedIndex === 0}
                            onClick={() => handleCategoryMove(cat.slug, 'up')}
                          >
                            <ArrowUp size={16} />
                          </IconButton>
                          <IconButton
                            aria-label={`Move ${cat.name} down`}
                            variant="ghost"
                            size="sm"
                            disabled={isViewer || selectedIndex === selectedSlugs.length - 1}
                            onClick={() => handleCategoryMove(cat.slug, 'down')}
                          >
                            <ArrowDown size={16} />
                          </IconButton>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </SectionCard>

          {/* Card: Editorial */}
          <SectionCard title="Editorial" description="Story and workshop details.">
            <div className="space-y-4">
              <div>
                <label
                  htmlFor="field-editorial-eyebrow"
                  className="mb-1 block text-small font-medium text-fg"
                >
                  Eyebrow
                </label>
                <Input
                  id="field-editorial-eyebrow"
                  value={input.editorial.eyebrow}
                  disabled={isViewer}
                  onChange={(e) =>
                    setInput({
                      ...input,
                      editorial: { ...input.editorial, eyebrow: e.target.value },
                    })
                  }
                />
              </div>

              <div>
                <label
                  htmlFor="field-editorial-headline"
                  className="mb-1 block text-small font-medium text-fg"
                >
                  Headline
                </label>
                <Input
                  id="field-editorial-headline"
                  value={input.editorial.headline}
                  disabled={isViewer}
                  aria-invalid={Boolean(errors['editorial.headline'])}
                  onChange={(e) =>
                    setInput({
                      ...input,
                      editorial: { ...input.editorial, headline: e.target.value },
                    })
                  }
                />
                {errors['editorial.headline'] && (
                  <p className="mt-1 text-small text-danger">{errors['editorial.headline']}</p>
                )}
              </div>

              {/* Paragraphs */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-small font-medium text-fg">Paragraphs</span>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={isViewer || input.editorial.body.length >= 4}
                    onClick={handleAddParagraph}
                  >
                    <Plus size={14} className="mr-1" />
                    <span>Add paragraph</span>
                  </Button>
                </div>

                {input.editorial.body.map((p, idx) => (
                  <div key={idx} className="flex items-start gap-2">
                    <div className="flex-1">
                      <textarea
                        id={`field-editorial-body-${idx}`}
                        aria-label={`Editorial paragraph ${idx + 1}`}
                        rows={2}
                        value={p}
                        disabled={isViewer}
                        aria-invalid={Boolean(errors[`editorial.body.${idx}`])}
                        className="w-full rounded-sm border border-border-strong bg-surface p-3 text-body text-fg focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                        onChange={(e) => {
                          const newBody = [...input.editorial.body];
                          newBody[idx] = e.target.value;
                          setInput({
                            ...input,
                            editorial: { ...input.editorial, body: newBody },
                          });
                        }}
                      />
                      {errors[`editorial.body.${idx}`] && (
                        <p className="mt-1 text-small text-danger">
                          {errors[`editorial.body.${idx}`]}
                        </p>
                      )}
                    </div>
                    <IconButton
                      aria-label="Remove paragraph"
                      variant="ghost"
                      size="sm"
                      disabled={isViewer || input.editorial.body.length <= 1}
                      onClick={() => handleRemoveParagraph(idx)}
                    >
                      <Trash2 size={16} />
                    </IconButton>
                  </div>
                ))}
              </div>

              {/* Editorial Image */}
              <div className="rounded-md border border-border p-4">
                <span className="block text-small font-medium text-fg mb-2">Editorial Image</span>
                <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
                  <div
                    className="relative overflow-hidden rounded border border-border bg-surface-2 shrink-0"
                    style={{ width: 120, height: 80 }}
                  >
                    {editorialImageUrl ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={editorialImageUrl}
                        alt={input.editorial.imageAlt || 'Editorial image'}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-caption text-fg-muted">
                        No image
                      </div>
                    )}
                  </div>
                  <div className="space-y-2 flex-1">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={isViewer}
                      onClick={() => {
                        setPickerTarget('editorial');
                        setPickerOpen(true);
                      }}
                    >
                      Change image
                    </Button>
                    <div>
                      <label
                        htmlFor="field-editorial-image-alt"
                        className="block text-caption text-fg-muted mb-1"
                      >
                        Alt text
                      </label>
                      <Input
                        id="field-editorial-image-alt"
                        placeholder="Describe the image for screen readers"
                        value={input.editorial.imageAlt}
                        disabled={isViewer}
                        onChange={(e) =>
                          setInput({
                            ...input,
                            editorial: { ...input.editorial, imageAlt: e.target.value },
                          })
                        }
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Editorial CTA */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="field-editorial-cta-label"
                    className="mb-1 block text-small font-medium text-fg"
                  >
                    Button label
                  </label>
                  <Input
                    id="field-editorial-cta-label"
                    value={input.editorial.cta.label}
                    disabled={isViewer}
                    aria-invalid={Boolean(errors['editorial.cta.label'])}
                    onChange={(e) =>
                      setInput({
                        ...input,
                        editorial: {
                          ...input.editorial,
                          cta: { ...input.editorial.cta, label: e.target.value },
                        },
                      })
                    }
                  />
                  {errors['editorial.cta.label'] && (
                    <p className="mt-1 text-small text-danger">{errors['editorial.cta.label']}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="field-editorial-cta-href"
                    className="mb-1 block text-small font-medium text-fg"
                  >
                    Button link
                  </label>
                  <Input
                    id="field-editorial-cta-href"
                    value={input.editorial.cta.href}
                    disabled={isViewer}
                    aria-invalid={Boolean(errors['editorial.cta.href'])}
                    onChange={(e) =>
                      setInput({
                        ...input,
                        editorial: {
                          ...input.editorial,
                          cta: { ...input.editorial.cta, href: e.target.value },
                        },
                      })
                    }
                  />
                  {errors['editorial.cta.href'] && (
                    <p className="mt-1 text-small text-danger">{errors['editorial.cta.href']}</p>
                  )}
                </div>
              </div>
            </div>
          </SectionCard>

          {/* Card: Values */}
          <SectionCard title="Values" description="Exactly 4 store values with icons.">
            <div className="space-y-6">
              {errors['values'] && <p className="text-small text-danger">{errors['values']}</p>}

              {input.values.map((val, idx) => (
                <div key={idx} className="rounded-md border border-border p-4 space-y-3">
                  <div className="flex items-center gap-4">
                    <div className="w-48">
                      <label
                        htmlFor={`field-value-icon-${idx}`}
                        className="mb-1 block text-small font-medium text-fg"
                      >
                        Icon
                      </label>
                      <div className="flex items-center gap-2">
                        <div className="text-fg-muted shrink-0">
                          {val.icon === 'truck' && <Truck size={20} />}
                          {val.icon === 'leaf' && <Leaf size={20} />}
                          {val.icon === 'refresh' && <RotateCcw size={20} />}
                          {val.icon === 'shield' && <Shield size={20} />}
                        </div>
                        <Select
                          id={`field-value-icon-${idx}`}
                          value={val.icon}
                          disabled={isViewer}
                          onChange={(e) => {
                            const newVals = [...input.values];
                            newVals[idx] = {
                              ...newVals[idx],
                              icon: e.target.value as 'truck' | 'leaf' | 'refresh' | 'shield',
                            };
                            setInput({ ...input, values: newVals });
                          }}
                        >
                          <option value="truck">Truck</option>
                          <option value="leaf">Leaf</option>
                          <option value="refresh">Refresh</option>
                          <option value="shield">Shield</option>
                        </Select>
                      </div>
                    </div>

                    <div className="flex-1">
                      <label
                        htmlFor={`field-value-title-${idx}`}
                        className="mb-1 block text-small font-medium text-fg"
                      >
                        Title
                      </label>
                      <Input
                        id={`field-value-title-${idx}`}
                        value={val.title}
                        disabled={isViewer}
                        aria-invalid={Boolean(errors[`values.${idx}.title`])}
                        onChange={(e) => {
                          const newVals = [...input.values];
                          newVals[idx] = { ...newVals[idx], title: e.target.value };
                          setInput({ ...input, values: newVals });
                        }}
                      />
                      {errors[`values.${idx}.title`] && (
                        <p className="mt-1 text-small text-danger">
                          {errors[`values.${idx}.title`]}
                        </p>
                      )}
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor={`field-value-body-${idx}`}
                      className="mb-1 block text-small font-medium text-fg"
                    >
                      Text
                    </label>
                    <Input
                      id={`field-value-body-${idx}`}
                      value={val.body}
                      disabled={isViewer}
                      aria-invalid={Boolean(errors[`values.${idx}.body`])}
                      onChange={(e) => {
                        const newVals = [...input.values];
                        newVals[idx] = { ...newVals[idx], body: e.target.value };
                        setInput({ ...input, values: newVals });
                      }}
                    />
                    {errors[`values.${idx}.body`] && (
                      <p className="mt-1 text-small text-danger">{errors[`values.${idx}.body`]}</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </SectionCard>
        </div>

        {/* Side Column: Sticky Hero Preview */}
        <div className="lg:col-span-4">
          <div className="lg:sticky lg:top-24">
            <HeroPreview
              hero={{
                eyebrow: input.hero.eyebrow,
                headline: input.hero.headline,
                subheadline: input.hero.subheadline,
                cta: input.hero.cta,
              }}
              imageUrl={heroImageUrl}
            />
          </div>
        </div>
      </div>

      {/* Media Picker Modal */}
      <MediaPicker
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        multiple={false}
        onChoose={handleMediaChosen}
      />

      {/* Unsaved Changes Bar */}
      <UnsavedChangesBar
        dirty={isDirty && !isViewer}
        saving={saving}
        onSave={() => handleSave()}
        onDiscard={handleDiscard}
      />
    </div>
  );
}
