export default function DefaultAvatar({
  alt = 'Visitor photo',
  className = 'w-16 h-16 rounded-2xl',
  ...props
}) {
  return (
    <div
      role="img"
      aria-label={alt}
      className={`${className} overflow-hidden flex items-center justify-center bg-[#E0F2FE] border-[#BAE6FD] shrink-0`}
      {...props}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 64 64"
        fill="none"
        className="h-3/5 w-3/5 text-[#0284C7]"
      >
        <circle cx="32" cy="22" r="11" fill="currentColor" />
        <path d="M12 54c0-11 9-18 20-18s20 7 20 18v2H12v-2Z" fill="currentColor" />
      </svg>
    </div>
  )
}
