export interface SiYuanLogoProps {
  readonly size?: number;
  readonly className?: string;
}

/**
 * Authentic SiYuan (思源笔记) geometric brand mark preserved from upstream icon.svg.
 */
export function SiYuanLogo({ size = 24, className = '' }: SiYuanLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 1024 1024"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        fill="#d23f31"
        d="M37.052 371.676l269.857-269.857v550.507l-269.857 269.857z"
      />
      <path
        fill="currentColor"
        opacity="0.72"
        d="M306.909 101.818l205.091 205.091v550.507l-205.091-205.091z"
      />
      <path
        fill="#d23f31"
        d="M512 306.909l205.091-205.091v550.507l-205.091 205.091z"
      />
      <path
        fill="currentColor"
        opacity="0.72"
        d="M717.091 101.818l269.857 269.857v550.507l-269.857-269.857z"
      />
    </svg>
  );
}
