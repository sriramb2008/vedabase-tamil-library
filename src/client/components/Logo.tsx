import type { ImgHTMLAttributes } from 'react';

type LogoProps = {
  className?: string;
  size?: number;
  alt?: string;
  loading?: 'eager' | 'lazy';
  fetchPriority?: ImgHTMLAttributes<HTMLImageElement>['fetchPriority'];
};

function logoSrc(size: number): string {
  if (size <= 64) return '/logo-96.png';
  if (size <= 128) return '/logo-256.png';
  if (size <= 320) return '/logo-384.png';
  return '/logo-512.png';
}

/** Official app logo (optimized sizes for web; original /logo.png kept in public). */
export function Logo({ className = 'brand__logo', size = 48, alt = '', loading = 'eager', fetchPriority }: LogoProps) {
  return (
    <img
      src={logoSrc(size)}
      srcSet="/logo-96.png 96w, /logo-256.png 256w, /logo-384.png 384w, /logo-512.png 512w"
      sizes={`${size}px`}
      alt={alt}
      className={className}
      width={size}
      height={size}
      loading={loading}
      decoding="async"
      fetchPriority={fetchPriority}
      draggable={false}
    />
  );
}
