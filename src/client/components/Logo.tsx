type LogoProps = {
  className?: string;
  size?: number;
  alt?: string;
  loading?: 'eager' | 'lazy';
};

/** Official app logo, reused everywhere for consistent rendering. */
export function Logo({ className = 'brand__logo', size = 48, alt = '', loading = 'eager' }: LogoProps) {
  return (
    <img
      src="/logo.png"
      alt={alt}
      className={className}
      width={size}
      height={size}
      loading={loading}
      decoding="async"
      draggable={false}
    />
  );
}
