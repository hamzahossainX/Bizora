import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import * as React from 'react';
import productsFixture from '@/mocks/fixtures/products.json';
import type { Product, Variant } from '@/lib/api/types';
import {
  initialSelection,
  findVariant,
  isValueAvailable,
  selectValue,
  maxQuantity,
} from '@/lib/product/variants';
import VariantPicker from '@/components/product/VariantPicker';

const products = productsFixture.items as unknown as Product[];
const linen = products.find((p) => p.slug === 'still-bed-linen')!;
const mug = products.find((p) => p.slug === 'ondo-stoneware-mug')!;
const teapot = products.find((p) => p.slug === 'ember-teapot')!;
const vase = products.find((p) => p.slug === 'hollow-bud-vase')!;

describe('SF-20: Variant selection logic and the VariantPicker', () => {
  describe('Pure functions', () => {
    it('initialSelection resolves default, specified variantId, and falls back on unknown id', () => {
      expect(initialSelection(linen)).toEqual({ Color: 'Oat', Size: 'Single' });
      expect(initialSelection(linen, 'var_still-bed-linen_ash_double')).toEqual({
        Color: 'Ash',
        Size: 'Double',
      });
      expect(initialSelection(linen, 'unknown_id')).toEqual({ Color: 'Oat', Size: 'Single' });
    });

    it('findVariant finds matching variant or returns null if selection is incomplete/invalid', () => {
      expect(findVariant(linen, { Color: 'Oat', Size: 'King' })?.id).toBe(
        'var_still-bed-linen_oat_king',
      );
      expect(findVariant(linen, { Color: 'Oat' })).toBeNull();
    });

    it('isValueAvailable checks if variant with candidate option is available', () => {
      expect(isValueAvailable(linen, { Color: 'Ash', Size: 'Double' }, 'Size', 'King')).toBe(false);
      expect(isValueAvailable(linen, { Color: 'Ash', Size: 'King' }, 'Color', 'Oat')).toBe(true);
    });

    it('selectValue sets the value and preserves or picks the best matching combination', () => {
      expect(selectValue(linen, { Color: 'Oat', Size: 'King' }, 'Color', 'Ash')).toEqual({
        Color: 'Ash',
        Size: 'King',
      });
    });

    it('maxQuantity caps available quantity by maxPerLine', () => {
      const mockVariant = (availableQuantity: number): Variant => ({
        id: 'var_test',
        sku: 'TEST-SKU',
        title: 'Test',
        options: {},
        price: { amount: 1000, currency: 'BDT' },
        compareAtPrice: null,
        stockStatus: availableQuantity > 0 ? 'in_stock' : 'out_of_stock',
        availableQuantity,
      });

      expect(maxQuantity(mockVariant(3), 10)).toBe(3);
      expect(maxQuantity(mockVariant(25), 10)).toBe(10);
      expect(maxQuantity(mockVariant(0), 10)).toBe(0);
    });
  });

  describe('VariantPicker Component', () => {
    it('renders radiogroups, handles selection, sold out state, and onChange', () => {
      const spy = vi.fn();
      const { rerender } = render(
        <VariantPicker
          product={linen}
          selection={{ Color: 'Oat', Size: 'Single' }}
          onChange={spy}
        />,
      );

      expect(screen.getByRole('radiogroup', { name: 'Color' })).toBeInTheDocument();
      expect(screen.getByRole('radiogroup', { name: 'Size' })).toBeInTheDocument();

      expect(screen.getByText('Color:').parentElement).toHaveTextContent('Color: Oat');

      const kingRadio = screen.getByRole('radio', { name: 'King' });
      expect(kingRadio).toHaveAttribute('data-state', 'unchecked');

      const doubleRadio = screen.getByRole('radio', { name: 'Double' });
      fireEvent.click(doubleRadio);
      expect(spy).toHaveBeenCalledWith({ Color: 'Oat', Size: 'Double' });

      // Rerender with Color: Ash to test sold-out label for King
      rerender(
        <VariantPicker
          product={linen}
          selection={{ Color: 'Ash', Size: 'Single' }}
          onChange={spy}
        />,
      );

      expect(screen.getByRole('radio', { name: 'King, sold out' })).toBeInTheDocument();
    });

    it('renders sold out single option for ember-teapot', () => {
      render(
        <VariantPicker
          product={teapot}
          selection={{ Color: 'Ink' }}
          onChange={vi.fn()}
        />,
      );

      expect(screen.getByRole('radio', { name: 'Ink, sold out' })).toBeInTheDocument();
    });
  });
});
