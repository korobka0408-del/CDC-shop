export function CdcMark({ className = '' }: { className?: string }) {
  return (
    <span
      className={`inline-flex items-center justify-center px-1.5 py-0.5 text-[11px] font-extrabold tracking-[0.08em] leading-none bg-[#12161C] text-white rounded ${className}`}
      style={{ fontFamily: 'var(--font-display)' }}
    >
      CDC
    </span>
  );
}
