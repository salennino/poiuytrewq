export function BrandMark({ size = 30, className = "" }: { size?: number; className?: string }) {
  return (
    <img
      src="/regieren-logo.jpg"
      width={size}
      height={size}
      className={`inline-block rounded-md object-cover ${className}`}
      alt="Regieren AI"
    />
  );
}

export function Wordmark({ compact = false }: { compact?: boolean }) {
  return (
    <div className="wordmark">
      <BrandMark size={compact ? 27 : 31} />
      {!compact && <><span>REGIEREN</span><small>AI / 3.0</small></>}
    </div>
  );
}
