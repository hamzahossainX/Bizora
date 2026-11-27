import { z } from 'zod';
import {
  BadgeSchema,
  CurrencySchema,
  HomeContentSchema,
  MoneySchema,
  OrderSchema,
  OrderStatusSchema,
  paginated,
  PaymentStatusSchema,
  ProductOptionSchema,
  SlugSchema,
  StockStatusSchema,
} from '@/lib/api/schemas';

export const StaffUserSchema = z.object({
  id: z.string(),
  email: z.string().email(),
  name: z.string(),
  role: z.enum(['admin', 'viewer']),
  lastSignInAt: z.string().nullable(),
});

export const StaffEnvelopeSchema = z.object({
  staff: StaffUserSchema,
});

export const AdminMetaSchema = z.object({
  maxUploadBytes: z.number(),
  allowedImageTypes: z.array(z.string()),
  maxImagesPerProduct: z.number(),
  badges: z.array(z.string()),
  orderStatusTransitions: z.record(z.string(), z.array(z.string())),
  paymentStatusTransitions: z.record(z.string(), z.array(z.string())),
});

export const ImageRefSchema = z.object({
  mediaId: z.string(),
  url: z.string(),
  alt: z.string(),
  width: z.number(),
  height: z.number(),
});

export const MediaUsageSchema = z.object({
  kind: z.enum(['product', 'category', 'home']),
  id: z.string(),
  label: z.string(),
});

export const MediaSchema = z.object({
  id: z.string(),
  url: z.string(),
  alt: z.string(),
  width: z.number(),
  height: z.number(),
  contentType: z.string(),
  sizeBytes: z.number(),
  filename: z.string(),
  createdAt: z.string(),
  usage: z.array(MediaUsageSchema),
});

export const MediaListSchema = paginated(MediaSchema);

export const AdminCategorySchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  description: z.string(),
  image: ImageRefSchema.nullable(),
  productCount: z.number(),
  position: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const AdminCategoryListSchema = z.object({
  items: z.array(AdminCategorySchema),
});

export const CategoryInputSchema = z.object({
  name: z.string().min(1).max(120),
  slug: SlugSchema.max(100),
  description: z.string().max(500).default(''),
  imageMediaId: z.string().nullable().default(null),
  expectedUpdatedAt: z.string().optional(),
});

export const AdminVariantSchema = z.object({
  id: z.string(),
  sku: z.string(),
  title: z.string(),
  options: z.record(z.string(), z.string()),
  price: MoneySchema,
  compareAtPrice: MoneySchema.nullable(),
  availableQuantity: z.number(),
  stockStatus: StockStatusSchema,
});

export const AdminProductListItemSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  subtitle: z.string(),
  category: z.object({
    id: z.string(),
    slug: z.string(),
    name: z.string(),
  }),
  price: MoneySchema,
  compareAtPrice: MoneySchema.nullable(),
  image: ImageRefSchema.nullable(),
  badges: z.array(BadgeSchema),
  isActive: z.boolean(),
  stockStatus: StockStatusSchema,
  totalStock: z.number(),
  variantCount: z.number(),
  updatedAt: z.string(),
});

export const AdminProductListSchema = paginated(AdminProductListItemSchema);

export const AdminProductSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  subtitle: z.string(),
  categoryId: z.string(),
  defaultVariantId: z.string(),
  description: z.array(z.string()),
  details: z.array(z.object({ label: z.string(), value: z.string() })),
  badges: z.array(BadgeSchema),
  isActive: z.boolean(),
  position: z.number(),
  options: z.array(ProductOptionSchema),
  variants: z.array(AdminVariantSchema),
  images: z.array(ImageRefSchema),
  price: MoneySchema,
  compareAtPrice: MoneySchema.nullable(),
  stockStatus: StockStatusSchema,
  storefrontUrl: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const OptionInputSchema = z.object({
  name: z.string().min(1).max(30),
  values: z
    .array(
      z.object({
        label: z.string().min(1).max(30),
        swatch: z
          .string()
          .regex(/^#[0-9a-fA-F]{6}$/)
          .nullable()
          .optional(),
      }),
    )
    .min(1)
    .max(20),
});

export const VariantInputSchema = z.object({
  id: z.string().nullable().optional(),
  sku: z.string().min(1).max(80),
  options: z.record(z.string(), z.string()),
  price: MoneySchema,
  compareAtPrice: MoneySchema.nullable().optional(),
  availableQuantity: z.number().int().min(0).max(100000),
});

export const ProductInputSchema = z
  .object({
    name: z.string().min(1).max(200),
    slug: SlugSchema.max(140),
    subtitle: z.string().max(255).default(''),
    categoryId: z.string().min(1),
    description: z.array(z.string().min(1).max(2000)).max(10).default([]),
    details: z
      .array(z.object({ label: z.string().min(1).max(60), value: z.string().min(1).max(200) }))
      .max(20)
      .default([]),
    badges: z.array(BadgeSchema).default([]),
    isActive: z.boolean(),
    options: z.array(OptionInputSchema).default([]),
    variants: z.array(VariantInputSchema),
    images: z
      .array(
        z.object({
          mediaId: z.string(),
          alt: z.string().max(500),
        }),
      )
      .max(12)
      .default([]),
    expectedUpdatedAt: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    // ≤ 3 options
    if (data.options.length > 3) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'At most 3 options allowed',
        path: ['options'],
      });
    }

    // Unique option names
    const seenOptionNames = new Set<string>();
    for (let i = 0; i < data.options.length; i++) {
      const opt = data.options[i];
      const lower = opt.name.toLowerCase();
      if (seenOptionNames.has(lower)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Option names must be unique',
          path: ['options', i, 'name'],
        });
      }
      seenOptionNames.add(lower);
    }

    // ≥ 1 variant
    if (data.variants.length < 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'At least one variant required',
        path: ['variants'],
      });
    }

    const seenSkus = new Set<string>();
    const seenCombos = new Set<string>();

    for (let i = 0; i < data.variants.length; i++) {
      const v = data.variants[i];

      // Unique SKUs
      const lowerSku = v.sku.toLowerCase();
      if (seenSkus.has(lowerSku)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Duplicate SKU inside product',
          path: ['variants', i, 'sku'],
        });
      }
      seenSkus.add(lowerSku);

      // compare-at > price
      if (v.compareAtPrice) {
        if (
          v.compareAtPrice.currency !== v.price.currency ||
          v.compareAtPrice.amount <= v.price.amount
        ) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'Compare at price must be greater than price',
            path: ['variants', i, 'compareAtPrice'],
          });
        }
      }

      // Option matching
      if (data.options.length === 0) {
        if (Object.keys(v.options).length > 0) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'Variant options must be empty when no product options are defined',
            path: ['variants', i, 'options'],
          });
        }
      } else {
        // Every variant has exactly one value per option name
        for (const opt of data.options) {
          const val = v.options[opt.name];
          if (!val) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: `Variant missing value for option "${opt.name}"`,
              path: ['variants', i, 'options', opt.name],
            });
          } else {
            const validLabels = new Set(opt.values.map((ov) => ov.label));
            if (!validLabels.has(val)) {
              ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: `Variant option value "${val}" not in declared values for option "${opt.name}"`,
                path: ['variants', i, 'options', opt.name],
              });
            }
          }
        }
        for (const k of Object.keys(v.options)) {
          if (!data.options.some((opt) => opt.name === k)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: `Unknown option key "${k}" in variant`,
              path: ['variants', i, 'options', k],
            });
          }
        }
      }

      // Unique combinations
      const comboKey = data.options
        .map((opt) => `${opt.name}:${v.options[opt.name] ?? ''}`)
        .join('|');
      if (seenCombos.has(comboKey)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Duplicate variant option combination',
          path: ['variants', i],
        });
      }
      seenCombos.add(comboKey);
    }
  });

export const InventoryRowSchema = z.object({
  variantId: z.string(),
  productId: z.string(),
  productName: z.string(),
  productSlug: z.string(),
  sku: z.string(),
  variantTitle: z.string(),
  image: ImageRefSchema.nullable(),
  availableQuantity: z.number(),
  stockStatus: StockStatusSchema,
  updatedAt: z.string(),
});

export const InventoryListSchema = paginated(InventoryRowSchema);

export const InventoryAdjustSchema = z.object({
  changes: z
    .array(
      z.object({
        variantId: z.string(),
        availableQuantity: z.number().int().min(0).max(100000),
      }),
    )
    .min(1)
    .max(200),
});

export const InventoryAdjustResultSchema = z.object({
  items: z.array(InventoryRowSchema),
});

export const AdminOrderListItemSchema = z.object({
  number: z.string(),
  status: OrderStatusSchema,
  paymentStatus: PaymentStatusSchema,
  placedAt: z.string(),
  customer: z.object({
    id: z.string().nullable(),
    name: z.string(),
    email: z.string().email(),
  }),
  itemCount: z.number(),
  total: MoneySchema,
  paymentMethodLabel: z.string(),
});

export const AdminOrderListSchema = paginated(AdminOrderListItemSchema);

export const OrderEventSchema = z.object({
  at: z.string(),
  type: z.enum(['placed', 'status', 'payment', 'note']),
  from: z.string().nullable(),
  to: z.string().nullable(),
  by: z.string().nullable(),
  note: z.string().nullable(),
});

export const AdminOrderSchema = OrderSchema.extend({
  customerId: z.string().nullable(),
  staffNote: z.string().nullable(),
  history: z.array(OrderEventSchema),
  updatedAt: z.string(),
});

export const OrderUpdateSchema = z.object({
  status: OrderStatusSchema.optional(),
  paymentStatus: PaymentStatusSchema.optional(),
  staffNote: z.string().max(1000).nullable().optional(),
  expectedUpdatedAt: z.string(),
});

export const AdminCustomerListItemSchema = z.object({
  id: z.string(),
  email: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  createdAt: z.string(),
  isActive: z.boolean(),
  orderCount: z.number(),
  totalSpent: MoneySchema,
  lastOrderAt: z.string().nullable(),
});

export const AdminCustomerListSchema = paginated(AdminCustomerListItemSchema);

export const AdminCustomerSchema = AdminCustomerListItemSchema.extend({
  orders: z.array(AdminOrderListItemSchema),
  newsletterSubscribed: z.boolean(),
});

export const AdminHomeContentSchema = HomeContentSchema.extend({
  hero: HomeContentSchema.shape.hero.extend({
    image: ImageRefSchema,
  }),
  editorial: HomeContentSchema.shape.editorial.extend({
    image: ImageRefSchema,
  }),
  updatedAt: z.string(),
});

export const HomeContentInputSchema = z.object({
  hero: z.object({
    eyebrow: z.string().max(120),
    headline: z.string().min(1).max(200),
    subheadline: z.string().max(300),
    imageMediaId: z.string(),
    imageAlt: z.string().max(500),
    cta: z.object({
      label: z.string().min(1).max(60),
      href: z.string().regex(/^\//, 'CTA link must start with /'),
    }),
  }),
  featuredCategorySlugs: z.array(SlugSchema).min(1).max(4),
  editorial: z.object({
    eyebrow: z.string().max(120),
    headline: z.string().min(1).max(200),
    body: z.array(z.string().min(1).max(2000)).min(1).max(4),
    imageMediaId: z.string(),
    imageAlt: z.string().max(500),
    cta: z.object({
      label: z.string().min(1).max(60),
      href: z.string().regex(/^\//, 'CTA link must start with /'),
    }),
  }),
  values: z
    .array(
      z.object({
        icon: z.enum(['truck', 'leaf', 'refresh', 'shield']),
        title: z.string().min(1).max(100),
        body: z.string().min(1).max(300),
      }),
    )
    .length(4),
  expectedUpdatedAt: z.string(),
});

export const AdminSettingsSchema = z.object({
  store: z.object({
    name: z.string(),
    tagline: z.string(),
    supportEmail: z.string().email(),
    currency: CurrencySchema,
    locale: z.string(),
    taxRateBps: z.number().int().min(0).max(10000),
    taxLabel: z.string(),
    maxQuantityPerLine: z.number().int().min(1).max(100),
    freeShippingThreshold: MoneySchema.nullable(),
  }),
  shippingMethods: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      description: z.string(),
      price: MoneySchema,
      freeOverThreshold: z.boolean(),
      estimatedDays: z.object({
        min: z.number().int().min(0),
        max: z.number().int().min(0),
      }),
      isActive: z.boolean(),
      position: z.number().int(),
    }),
  ),
  paymentMethods: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      description: z.string(),
      enabled: z.boolean(),
      position: z.number().int(),
    }),
  ),
  countries: z.array(
    z.object({
      code: z.string(),
      name: z.string(),
    }),
  ),
  updatedAt: z.string(),
});

export const StoreSettingsInputSchema = z.object({
  name: z.string().min(1).max(120),
  tagline: z.string().max(255),
  supportEmail: z.string().email(),
  taxRateBps: z.number().int().min(0).max(10000),
  taxLabel: z.string().min(1).max(60),
  maxQuantityPerLine: z.number().int().min(1).max(100),
  freeShippingThreshold: MoneySchema.nullable(),
  expectedUpdatedAt: z.string(),
});

export const ShippingMethodInputSchema = z.object({
  id: SlugSchema.optional(),
  label: z.string().min(1).max(120),
  description: z.string().max(255),
  price: MoneySchema,
  freeOverThreshold: z.boolean(),
  estimatedDays: z
    .object({
      min: z.number().int().min(0),
      max: z.number().int().min(0),
    })
    .refine((d) => d.max >= d.min, { message: 'Max days must be >= min days' }),
  isActive: z.boolean(),
});

export const DashboardSchema = z.object({
  range: z.enum(['7d', '30d', '90d']),
  from: z.string(),
  to: z.string(),
  revenue: MoneySchema,
  orderCount: z.number().int(),
  averageOrderValue: MoneySchema,
  newCustomers: z.number().int(),
  lowStockCount: z.number().int(),
  outOfStockCount: z.number().int(),
  series: z.array(
    z.object({
      date: z.string(),
      revenue: MoneySchema,
      orders: z.number().int(),
    }),
  ),
  topProducts: z.array(
    z.object({
      productId: z.string(),
      slug: z.string(),
      name: z.string(),
      image: ImageRefSchema.nullable(),
      unitsSold: z.number().int(),
      revenue: MoneySchema,
    }),
  ),
  recentOrders: z.array(AdminOrderListItemSchema),
  lowStock: z.array(InventoryRowSchema),
});

export const NewsletterSubscriberSchema = z.object({
  email: z.string().email(),
  createdAt: z.string(),
});

export const NewsletterListSchema = paginated(NewsletterSubscriberSchema);

export const AdminErrorCodeSchema = z.enum([
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'STALE_WRITE',
  'INVALID_TRANSITION',
  'SLUG_TAKEN',
  'SKU_TAKEN',
  'CATEGORY_NOT_EMPTY',
  'MEDIA_IN_USE',
  'LAST_SHIPPING_METHOD',
  'LAST_PAYMENT_METHOD',
  'FILE_TOO_LARGE',
  'UNSUPPORTED_FILE_TYPE',
]);
