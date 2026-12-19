import { describe, expect, it, vi } from 'vitest';

import { OptimizedImage } from './optimized-image';
import type { ImageLoaderConfig } from './types/loader';

describe('OptimizedImage', () => {
  it('forwards custom loader for width srcset descriptors', () => {
    const loader = vi.fn(({ widthAsNumber }: ImageLoaderConfig) => `https://cdn.example/photo.webp?w=${widthAsNumber}`);

    const img = OptimizedImage({
      src: '/img/photo.webp',
      srcset: '400w, 800w',
      width: 400,
      height: 300,
      alt: 'Photo',
      loader,
    });

    expect(loader).toHaveBeenCalledTimes(2);
    expect(loader).toHaveBeenNthCalledWith(1, {
      src: '/img/photo.webp',
      width: '400w',
      widthAsNumber: 400,
    });
    expect(loader).toHaveBeenNthCalledWith(2, {
      src: '/img/photo.webp',
      width: '800w',
      widthAsNumber: 800,
    });
    expect(img.node.srcset).toBe(
      'https://cdn.example/photo.webp?w=400 400w, https://cdn.example/photo.webp?w=800 800w',
    );
  });

  it('computes widthAsNumber using image width for density srcset descriptors', () => {
    const loader = vi.fn(({ widthAsNumber }: ImageLoaderConfig) => `https://cdn.example/photo.webp?w=${widthAsNumber}`);

    const img = OptimizedImage({
      src: '/img/photo.webp',
      srcset: '1x, 2x',
      width: 300,
      height: 200,
      alt: 'Photo',
      loader,
    });

    expect(loader).toHaveBeenCalledTimes(2);
    expect(loader).toHaveBeenNthCalledWith(1, {
      src: '/img/photo.webp',
      width: '1x',
      widthAsNumber: 300,
    });
    expect(loader).toHaveBeenNthCalledWith(2, {
      src: '/img/photo.webp',
      width: '2x',
      widthAsNumber: 600,
    });
    expect(img.node.srcset).toBe('https://cdn.example/photo.webp?w=300 1x, https://cdn.example/photo.webp?w=600 2x');
  });

  it('uses default loader when no loader prop is provided', () => {
    const img = OptimizedImage({
      src: '/img/photo.webp',
      srcset: '400w, 800w',
      width: 400,
      height: 300,
      alt: 'Photo',
    });

    expect(img.node.srcset).toBe('/img/photo-400w.webp 400w, /img/photo-800w.webp 800w');
  });

  it('calls custom loader for placeholder and clears blur/background styles on load', () => {
    const placeholderDataUrl = 'data:image/png;base64,AAAA';
    const loader = vi.fn(() => placeholderDataUrl);

    const img = OptimizedImage({
      src: '/img/photo.webp',
      width: 400,
      height: 300,
      alt: 'Photo',
      placeholder: true,
      loader,
    });

    expect(loader).toHaveBeenCalledTimes(1);
    expect(loader).toHaveBeenCalledWith({
      src: '/img/photo.webp',
      isPlaceholder: true,
      widthAsNumber: 400,
    });
    expect(img.node.style.filter).toBe('blur(15px)');
    expect(img.node.style.backgroundImage).toBe(`url("${placeholderDataUrl}")`);

    img.node.dispatchEvent(new Event('load'));

    expect(img.node.style.filter).toBe('');
    expect(img.node.style.backgroundImage).toBe('');
  });
});
