import React from 'react';

interface BhumiLogoProps {
  className?: string;
  size?: number;
  variant?: 'dark' | 'light';
}

export const BhumiLogo: React.FC<BhumiLogoProps> = ({
  className = '',
  size = 38,
  variant = 'light',
}) => {
  const containerStyle: React.CSSProperties = {
    width: size,
    height: size,
  };

  return (
    <span
      style={containerStyle}
      className={`inline-flex items-center justify-center shrink-0 overflow-hidden bg-white rounded-lg p-0.5 shadow-sm ring-1 ring-[#A6CE39]/30 ${
        variant === 'dark' ? '' : ''
      } ${className}`}
    >
      <img
        src="/assets/aistudio/image_98e911e5.png"
        alt="AgriVision logo"
        className="w-full h-full object-contain"
      />
    </span>
  );
};
