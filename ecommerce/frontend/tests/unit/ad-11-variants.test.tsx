import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { combinations, regenerateVariants, variantTitle } from '@/lib/admin/variants';
import { VariantsTab } from '@/components/admin/products/VariantsTab';
import { MetadataTab } from '@/components/admin/products/MetadataTab';
import type { OptionInput, VariantInput, AdminProduct } from '@/lib/admin/types';

describe('AD-11: Product Variants & Metadata Tab', () => {
  it('combinations produces cartesian product in order, [{}] for empty', () => {
    const options = [
      { name: 'Color', values: ['Oat', 'Ash'] },
      { name: 'Size', values: ['S', 'M'] },
    ];
    const res = combinations(options);
    expect(res).toEqual([
      { Color: 'Oat', Size: 'S' },
      { Color: 'Oat', Size: 'M' },
      { Color: 'Ash', Size: 'S' },
      { Color: 'Ash', Size: 'M' },
    ]);

    expect(combinations([])).toEqual([{}]);
  });

  it('regenerateVariants preserves matching variants, sets new SKUs/stock, and returns removed', () => {
    const options: OptionInput[] = [
      {
        name: 'Color',
        values: [
          { label: 'Oat', swatch: null },
          { label: 'Ash', swatch: null },
        ],
      },
      {
        name: 'Size',
        values: [
          { label: 'S', swatch: null },
          { label: 'M', swatch: null },
        ],
      },
    ];

    const currentVariants: VariantInput[] = [
      {
        id: 'var_1',
        sku: 'AUR-008-OAT-S',
        options: { Color: 'Oat', Size: 'S' },
        price: { amount: 15000, currency: 'BDT' },
        compareAtPrice: null,
        availableQuantity: 10,
      },
      {
        id: 'var_2',
        sku: 'AUR-008-OAT-M',
        options: { Color: 'Oat', Size: 'M' },
        price: { amount: 16000, currency: 'BDT' },
        compareAtPrice: null,
        availableQuantity: 8,
      },
      {
        id: 'var_3',
        sku: 'AUR-008-ASH-S',
        options: { Color: 'Ash', Size: 'S' },
        price: { amount: 15000, currency: 'BDT' },
        compareAtPrice: null,
        availableQuantity: 5,
      },
      {
        id: 'var_4',
        sku: 'AUR-008-ASH-M',
        options: { Color: 'Ash', Size: 'M' },
        price: { amount: 16000, currency: 'BDT' },
        compareAtPrice: null,
        availableQuantity: 12,
      },
    ];

    // Add "King" to Size
    const optionsWithKing: OptionInput[] = [
      options[0]!,
      {
        name: 'Size',
        values: [
          { label: 'S', swatch: null },
          { label: 'M', swatch: null },
          { label: 'King', swatch: null },
        ],
      },
    ];

    const addedResult = regenerateVariants(optionsWithKing, currentVariants, '008');
    expect(addedResult.variants).toHaveLength(6);
    expect(addedResult.removed).toHaveLength(0);

    // Existing variants keep their ids
    expect(addedResult.variants[0]?.id).toBe('var_1');
    expect(addedResult.variants[1]?.id).toBe('var_2');
    expect(addedResult.variants[3]?.id).toBe('var_3');
    expect(addedResult.variants[4]?.id).toBe('var_4');

    // New variants have stock 0 and auto SKUs
    const oatKing = addedResult.variants[2]!;
    expect(oatKing.sku).toBe('AUR-008-OAT-KIN');
    expect(oatKing.availableQuantity).toBe(0);

    const ashKing = addedResult.variants[5]!;
    expect(ashKing.sku).toBe('AUR-008-ASH-KIN');
    expect(ashKing.availableQuantity).toBe(0);

    // Now remove "Ash" from options
    const optionsWithoutAsh: OptionInput[] = [
      {
        name: 'Color',
        values: [{ label: 'Oat', swatch: null }],
      },
      optionsWithKing[1]!,
    ];

    const removedResult = regenerateVariants(optionsWithoutAsh, addedResult.variants, '008');
    expect(removedResult.variants).toHaveLength(3);
    expect(removedResult.removed).toHaveLength(3);
    expect(removedResult.removed.map((r) => r.options['Color'])).toEqual(['Ash', 'Ash', 'Ash']);
  });

  it('variantTitle formats combo or returns Default', () => {
    const options = [{ name: 'Color' }, { name: 'Size' }];
    expect(variantTitle({ Color: 'Oat', Size: 'King' }, options)).toBe('Oat / King');
    expect(variantTitle({}, [])).toBe('Default');
  });

  it('VariantsTab supports editing, apply-to-all, and warning banner', async () => {
    const user = userEvent.setup();

    const initialOptions: OptionInput[] = [
      {
        name: 'Color',
        values: [
          { label: 'Oat', swatch: null },
          { label: 'Ash', swatch: null },
        ],
      },
      {
        name: 'Size',
        values: [
          { label: 'Single', swatch: null },
          { label: 'Double', swatch: null },
          { label: 'King', swatch: null },
        ],
      },
    ];

    const initialVariants: VariantInput[] = combinations(initialOptions).map((combo, i) => ({
      id: `var_${i}`,
      sku: `AUR-008-${combo['Color']?.slice(0, 3).toUpperCase()}-${combo['Size']?.slice(0, 3).toUpperCase()}`,
      options: combo,
      price: { amount: 12000, currency: 'BDT' },
      compareAtPrice: null,
      availableQuantity: 10,
    }));

    function TestWrapper() {
      const [opts, setOpts] = React.useState(initialOptions);
      const [vars, setVars] = React.useState(initialVariants);

      return (
        <VariantsTab
          options={opts}
          variants={vars}
          productNumber="008"
          onChange={(newOpts, newVars) => {
            setOpts(newOpts);
            setVars(newVars);
          }}
        />
      );
    }

    render(<TestWrapper />);

    // 6 variant rows + 1 "Apply to all" row = 7 rows
    const priceInputs = screen.getAllByLabelText(/Price for/);
    expect(priceInputs).toHaveLength(6);

    // user.clear() then user.type('999') in "Price for Oat / Single"
    const oatSinglePriceInput = screen.getByLabelText('Price for Oat / Single');
    await user.clear(oatSinglePriceInput);
    await user.type(oatSinglePriceInput, '999');
    expect((oatSinglePriceInput as HTMLInputElement).value).toBe('999');

    // "Apply to all" stock 5 -> every variant stock 5
    const applyStockInput = screen.getByLabelText('Apply stock to all');
    await user.type(applyStockInput, '5');
    const applyBtn = screen.getByRole('button', { name: 'Apply' });
    fireEvent.click(applyBtn);

    const stockInputs = screen.getAllByLabelText(/Stock for/);
    for (const input of stockInputs) {
      expect((input as HTMLInputElement).value).toBe('5');
    }

    // Removing value "Ash"
    const removeAshBtn = screen.getByLabelText('Remove value Ash');
    fireEvent.click(removeAshBtn);

    expect(
      screen.getByText(
        'These variants will be deleted when you save: Ash / Single, Ash / Double, Ash / King.',
      ),
    ).toBeDefined();
  });

  it('MetadataTab renders product ID and Raw JSON summary', () => {
    const mockProduct: AdminProduct = {
      id: 'prod_008',
      slug: 'still-bed-linen',
      name: 'Still Bed Linen',
      subtitle: 'Pure washed French flax',
      categoryId: 'cat_bedroom',
      description: ['Soft linen sheets.'],
      details: [{ label: 'Material', value: '100% Linen' }],
      badges: ['new'],
      isActive: true,
      options: [],
      variants: [
        {
          id: 'var_001',
          sku: 'AUR-008-DEF',
          title: 'Default',
          options: {},
          price: { amount: 15000, currency: 'BDT' },
          compareAtPrice: null,
          availableQuantity: 25,
          stockStatus: 'in_stock',
        },
      ],
      images: [],
      price: { amount: 15000, currency: 'BDT' },
      compareAtPrice: null,
      stockStatus: 'in_stock',
      storefrontUrl: '/products/still-bed-linen',
      defaultVariantId: 'var_001',
      position: 1,
      createdAt: '2026-01-01T10:00:00Z',
      updatedAt: '2026-01-02T12:00:00Z',
    };

    render(<MetadataTab product={mockProduct} />);

    expect(screen.getByText('Product ID')).toBeDefined();
    expect(screen.getByText('prod_008')).toBeDefined();
    expect(screen.getByText('Raw JSON')).toBeDefined();
    expect(screen.getByText('Variants JSON')).toBeDefined();
  });
});
