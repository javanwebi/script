interface DoodleAvatarProps {
  type: 'person' | 'company';
  hasBlueAvatar?: boolean;
  className?: string;
}

export default function DoodleAvatar({
  type,
  hasBlueAvatar = false,
  className = '',
}: DoodleAvatarProps) {
  if (type === 'company') {
    // Hand-drawn sketchy building with warm yellow watercolor wash background (Image 3)
    return (
      <div className={`relative flex items-center justify-center ${className}`}>
        <svg
          viewBox="0 0 100 100"
          className="w-24 h-24 select-none"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          {/* Yellow watercolor wash blotch */}
          <path
            d="M 32 30 C 45 22, 68 25, 78 35 C 88 48, 86 65, 78 78 C 65 90, 40 88, 30 76 C 22 62, 22 40, 32 30 Z"
            fill="#FDE047"
            fillOpacity="0.75"
          />
          {/* Main tall building sketchy outline */}
          <path
            d="M 45 22 L 72 22 C 73 22, 74 23, 74 25 L 74 82 L 43 82 L 43 25 C 43 23, 44 22, 45 22 Z"
            stroke="#1E293B"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Front smaller building sketchy outline */}
          <path
            d="M 28 42 L 50 42 C 51 42, 52 43, 52 45 L 52 82 L 26 82 L 26 45 C 26 43, 27 42, 28 42 Z"
            stroke="#1E293B"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Building windows and details */}
          <line x1="33" y1="52" x2="44" y2="52" stroke="#1E293B" strokeWidth="1.8" strokeLinecap="round" />
          <line x1="33" y1="62" x2="44" y2="62" stroke="#1E293B" strokeWidth="1.8" strokeLinecap="round" />
          <line x1="56" y1="32" x2="66" y2="32" stroke="#1E293B" strokeWidth="1.8" strokeLinecap="round" />
          <line x1="56" y1="42" x2="66" y2="42" stroke="#1E293B" strokeWidth="1.8" strokeLinecap="round" />
          <line x1="56" y1="52" x2="66" y2="52" stroke="#1E293B" strokeWidth="1.8" strokeLinecap="round" />
          {/* Ground baseline */}
          <line x1="20" y1="82" x2="80" y2="82" stroke="#1E293B" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      </div>
    );
  }

  // Person: Hand-drawn sketchy smiley face matching Didar CRM (Image 1)
  return (
    <div className={`relative flex items-center justify-center ${className}`}>
      <svg
        viewBox="0 0 100 100"
        className="w-20 h-20 select-none"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        {/* Soft watercolor blue wash for highlighted contacts (Card 1 and Card 7) */}
        {hasBlueAvatar && (
          <path
            d="M 49 19 C 66 18, 81 29, 81 49 C 81 67, 67 81, 48 81 C 29 81, 18 67, 19 49 C 20 31, 31 20, 49 19 Z"
            fill="#38BDF8"
            fillOpacity="0.5"
          />
        )}

        {/* Hand-drawn sketchy head outline with subtle organic wobble */}
        <path
          d="M 50 18 C 68 17, 82 31, 82 50 C 82 69, 67 82, 49 82 C 31 82, 17 68, 18 49 C 19 31, 32 19, 50 18 Z"
          stroke="#1F2937"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Left eye: slight tilted expressive hand-drawn tick */}
        <path
          d="M 37 40 C 37 43, 36 47, 35 50"
          stroke="#1F2937"
          strokeWidth="2.8"
          strokeLinecap="round"
        />

        {/* Right eye: slight tilted expressive hand-drawn tick */}
        <path
          d="M 64 39 C 64 42, 63 46, 63 49"
          stroke="#1F2937"
          strokeWidth="2.8"
          strokeLinecap="round"
        />

        {/* Warm cheerful smile curve */}
        <path
          d="M 36 57 C 43 68, 56 69, 66 59"
          stroke="#1F2937"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}
