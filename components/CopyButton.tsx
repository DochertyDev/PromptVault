import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ClipboardX, Copy, LoaderCircle, RotateCw, X } from 'lucide-react';

const ClipboardContext = createContext<{
  busy: boolean;
  write: (text: string) => Promise<boolean> | null;
  announce: (message: string) => void;
} | null>(null);

export function useClipboard() {
  return useContext(ClipboardContext)!;
}

// Keep confirmation visible after a successful copy closes the template or selection bar.
export function ClipboardProvider({ children }: { children: React.ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [message, announce] = useState('');
  const writing = useRef(false);

  // Lock synchronously, even before React renders busy controls. Only settlement
  // releases the lock because dismissing a dialog cannot cancel a browser write.
  function write(text: string) {
    if (writing.current) return null;
    writing.current = true;
    setBusy(true);
    announce('');
    return writeAndRelease(text);
  }

  async function writeAndRelease(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!message) return;
    const timeout = setTimeout(() => announce(''), 2400);
    return () => clearTimeout(timeout);
  }, [message]);

  return (
    <ClipboardContext.Provider value={{ busy, write, announce }}>
      {children}
      <div role="status" className="pointer-events-none fixed inset-x-0 top-4 z-[80] flex justify-center">
        {message && <span className="flex items-center gap-2 rounded-xl border border-black-400 bg-black-200 px-4 py-3 text-sm font-medium text-white shadow-xl">
          <Check size={18} className="text-accent" />{message}
        </span>}
      </div>
    </ClipboardContext.Provider>
  );
}

interface CopyButtonProps {
  text: string | (() => string);
  className: string;
  label?: string;
  title?: string;
  confirmation?: string;
  disabled?: boolean;
  scope?: unknown;
  iconOnly?: boolean;
  onPrepare?: () => void;
  onCopied?: () => void;
}

export function CopyButton({
  text, className, label = 'Copy', title, confirmation = 'Prompt copied',
  disabled, scope, iconOnly, onPrepare, onCopied,
}: CopyButtonProps) {
  const { busy, write, announce } = useClipboard();
  const [pending, setPending] = useState(false);
  const [fallback, setFallback] = useState<string | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const attempt = useRef(0);

  // Ignore late completions after leaving a step, editing inputs or closing a modal.
  useLayoutEffect(() => {
    setPending(false);
    setFallback(null);
    return () => { attempt.current++; };
  }, [text, disabled, scope]);

  useLayoutEffect(() => {
    if (fallback === null) return;
    const element = dialog.current!;
    element.showModal();
    field.current?.select();
    return () => {
      element.close();
      trigger.current?.focus({ preventScroll: true });
    };
  }, [fallback]);

  function dismiss() {
    attempt.current++;
    setPending(false);
    setFallback(null);
  }

  async function copy(value: string) {
    const result = write(value);
    if (!result) return;
    const id = ++attempt.current;
    setPending(true);
    const copied = await result;
    if (attempt.current !== id) return;
    setPending(false);
    if (!copied) {
      setFallback(value);
      field.current?.select();
      return;
    }
    setFallback(null);
    announce(confirmation);
    onCopied?.();
  }

  return (
    <>
      <button ref={trigger} type="button" title={title} aria-label={pending ? 'Copying…' : title || label}
        className={className} disabled={disabled} aria-disabled={disabled || busy} aria-busy={pending}
        onClick={event => {
          event.stopPropagation();
          if (busy) return;
          if (onPrepare) onPrepare();
          else void copy(typeof text === 'function' ? text() : text);
        }}>
        {pending ? <LoaderCircle size={16} className="motion-safe:animate-spin" /> : <Copy size={16} />}
        {!iconOnly && <span className={title ? 'hidden sm:inline' : undefined}>{pending ? 'Copying…' : label}</span>}
      </button>
      {fallback !== null && createPortal(
        <dialog ref={dialog} aria-labelledby="copy-heading" aria-describedby="copy-help"
          onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}
          onCancel={dismiss}
          className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-2xl border border-black-400 bg-black-100 p-5 text-white shadow-2xl backdrop:bg-black/75 backdrop:backdrop-blur-sm">
          <div className="flex items-center gap-3">
            <span className="rounded-lg bg-accent-light p-2 text-accent"><ClipboardX size={20} /></span>
            <h2 id="copy-heading" className="flex-1 text-lg font-semibold">Clipboard unavailable</h2>
            <button className="tool" aria-label="Close copy dialog" onClick={dismiss}><X /></button>
          </div>
          <p id="copy-help" className="my-3 text-sm text-zinc-300">
            Copy the selected text manually or try again.
          </p>
          <textarea ref={field} aria-label="Text to copy" readOnly rows={6} value={fallback}
            className="block w-full rounded-lg border border-black-400 bg-black-200 p-3 text-sm leading-relaxed focus:outline-accent selection:bg-accent selection:text-black" />
          <div className="mt-4 flex items-center justify-between gap-2">
            <button className="tool" onClick={() => field.current?.select()}>Select all</button>
            <button className="tool primary" onClick={() => copy(fallback)} aria-disabled={busy}>
              <RotateCw className={pending ? 'motion-safe:animate-spin' : ''} />
              {pending ? 'Copying…' : 'Try again'}
            </button>
          </div>
        </dialog>, document.body)}
    </>
  );
}
