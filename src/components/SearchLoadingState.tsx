interface SearchLoadingStateProps {
  compact?: boolean;
}

export function SearchLoadingState({ compact = false }: SearchLoadingStateProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`${
        compact ? 'my-4 py-10 px-6' : 'mt-7 py-14 sm:py-16 px-6'
      } bg-white rounded-2xl border border-[#DBEAFE] shadow-sm flex flex-col items-center justify-center text-center`}
    >
      <div className="relative flex items-center justify-center w-14 h-14 mb-5">
        <div
          className="absolute inset-0 rounded-full border-4 border-[#DBEAFE]"
          aria-hidden="true"
        />
        <div
          className="w-14 h-14 rounded-full border-4 border-transparent border-t-[#1D4ED8] border-r-[#3B82F6] animate-spin"
          aria-hidden="true"
        />
      </div>

      <p className="text-lg sm:text-xl font-extrabold text-[#111827] tracking-tight inline-flex items-baseline gap-0.5">
        <span>Триває пошук</span>
        <span className="inline-flex w-6 text-left text-[#1D4ED8]" aria-hidden="true">
          <span className="animate-bounce [animation-delay:-0.3s]">.</span>
          <span className="animate-bounce [animation-delay:-0.15s]">.</span>
          <span className="animate-bounce">.</span>
        </span>
      </p>

      <p className="mt-2 text-sm text-[#5B6472] max-w-md leading-relaxed">
        Перевіряємо наявність на складі та підбираємо доступні аналоги.
      </p>
    </div>
  );
}
