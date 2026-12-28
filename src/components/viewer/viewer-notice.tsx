/** One line in the middle of the document column: what is happening, or what went wrong. */
export function ViewerNotice({ message, isError }: { message: string; isError: boolean }) {
  return (
    <div className="flex h-full w-full items-center justify-center gap-2 px-6">
      {!isError && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-brand-500" />}
      <p
        role={isError ? 'alert' : 'status'}
        className={`min-w-0 text-ui break-words ${isError ? 'text-danger' : 'text-text-secondary'}`}
      >
        {message}
      </p>
    </div>
  );
}
