import { useEffect, useRef, useState } from 'react';
import { Braces, Check, ChevronLeft, Copy, CopyPlus, Maximize2, Pencil, Star, Trash2 } from 'lucide-react';
import { useClipboard } from './CopyButton';
import type { Category, Prompt } from '../types';
import { extractVariables, renderTemplate } from '../utils/templateVariables';

export function Brand() {
  return <span className="flex items-center gap-2 text-[19px] tracking-tight font-bold">
    <svg width="29" height="29" viewBox="0 0 32 32" className="fill-accent" aria-hidden="true">
      <path d="M1 5h7l9 21h-7zM11 5h7l4 9-4 9zM21 5h10l-6 14z" />
    </svg>PromptVault
  </span>;
}

export function CategoryDot({ index }: { index: number }) {
  const colors = ['#a68bea', '#e09851', '#46b390', '#5e9ddd'];
  return <span className="shrink-0 h-2.5 w-2.5 rounded-full mx-1"
    style={{ background: colors[index % colors.length] ?? '#aaaab6' }} />;
}

interface Props {
  copyButton: React.Ref<HTMLButtonElement>;
  prompt: Prompt;
  categories: Category[];
  onBack: () => void;
  onDuplicate: (prompt: Prompt) => void;
  onEdit: (prompt: Prompt) => void;
  onExpand: (prompt: Prompt) => void;
  onFavorite: (id: string) => void;
  onDelete: (id: string) => void;
  onTag: (tag: string) => void;
}

export function PromptPane({ copyButton, prompt, categories, onBack, onDuplicate, onEdit, onExpand, onFavorite, onDelete, onTag }: Props) {
  const { busy, write } = useClipboard();
  const [values, setValues] = useState(new Map<string, string>());
  const [status, setStatus] = useState('');
  const [manualCopy, setManualCopy] = useState<{ raw: boolean; text: string } | null>(null);
  const copyField = useRef<HTMLTextAreaElement>(null);
  const copyAttempt = useRef(0);
  const form = useRef<HTMLFormElement>(null);
  const names = prompt.isTemplate ? extractVariables(prompt.content) : [];
  const index = categories.findIndex(c => c.id === prompt.categoryId);

  useEffect(() => {
    if (!status) return;
    const timeout = window.setTimeout(() => setStatus(''), 2500);
    return () => window.clearTimeout(timeout);
  }, [status]);

  useEffect(() => {
    if (!manualCopy) return;
    copyField.current?.focus();
    copyField.current?.select();
  }, [manualCopy]);

  function resetCopy() {
    copyAttempt.current++;
    setManualCopy(null);
    setStatus('');
  }

  useEffect(resetCopy, [prompt.content, prompt.isTemplate, values]);

  useEffect(() => {
    if (busy) setStatus('');
  }, [busy]);

  async function copy(raw = false) {
    if (busy) return;
    const missing = names.findIndex(name => !values.get(name)?.trim());
    if (!raw && missing >= 0) {
      resetCopy();
      form.current?.querySelectorAll('input')[missing]?.focus();
      setStatus('Fill in the remaining variables first.');
      return;
    }
    const text = raw || !names.length
      ? prompt.content : renderTemplate(prompt.content, Object.fromEntries(values));
    const result = write(text);
    if (!result) return;
    resetCopy();
    const attempt = copyAttempt.current;
    const copied = await result;
    if (attempt !== copyAttempt.current) return;
    if (copied) setStatus(raw ? 'Template copied' : 'Prompt copied');
    else setManualCopy({ raw, text });
  }

  return <article className="prompt-pane" tabIndex={-1} aria-label={prompt.title}>
    <header className="flex gap-1 items-center border-b border-black-300 px-3 lg:px-7 py-3 lg:py-4">
      <button className="tool pane-back" onClick={onBack} aria-label="Back to library"><ChevronLeft /></button>
      <div className="flex-1" />
      <button className="tool" title="Delete prompt" onClick={() => onDelete(prompt.id)}><Trash2 /></button>
      <button className="tool" title="Expand prompt" onClick={() => onExpand(prompt)}><Maximize2 /></button>
      <button className="tool" title="Favorite" aria-pressed={prompt.isFavorite} onClick={() => onFavorite(prompt.id)}>
        <Star fill={prompt.isFavorite ? 'currentColor' : 'none'} />
      </button>
      <button className="tool" title="Duplicate" aria-label="Duplicate" onClick={() => onDuplicate(prompt)}>
        <CopyPlus /><span className="hidden sm:inline">Duplicate</span>
      </button>
      <button className="tool border border-black-300 sm:ml-2" onClick={() => onEdit(prompt)}><Pencil /> Edit</button>
    </header>
    <div className="prompt-sheet">
      <div className="flex flex-wrap gap-x-3 gap-y-1 items-center text-sm text-zinc-400">
        <span className="flex items-center gap-2 min-w-0"><CategoryDot index={index} />{categories[index]?.name || 'Uncategorized'}</span>
        {prompt.tags.map(tag => <button key={tag} className="hover:text-accent" onClick={() => onTag(tag)}>#{tag}</button>)}
      </div>
      <h1 className="font-semibold tracking-tight mt-4 mb-6">{prompt.title}</h1>
      <div className="prompt-text">{names.length ? prompt.content.split(/(\{[^{}]+\})/g).map((part, i) => {
        const name = part.slice(1, -1).trim();
        return i % 2 && name ? <mark key={i}>{values.get(name) || part}</mark> : part;
      }) : prompt.content}</div>
      <form ref={form} onSubmit={event => { event.preventDefault(); copy(); }}>
        {names.length > 0 && <section className="border-t border-black-300 mt-8 pt-4">
          <div className="flex items-center gap-2 font-semibold mb-3"><Braces size={19} /> Variables
            <button type="button" className="tool ml-auto text-zinc-400" onClick={() => setValues(new Map())}>Clear</button>
          </div>
          <div className="variable-grid">
            {names.map(name => <label key={name} className="text-sm text-zinc-300">{name}
              <input className="block w-full mt-2 p-3 rounded-lg bg-black-100 border border-black-300 text-base text-white"
                placeholder={'Enter ' + name} value={values.get(name) ?? ''}
                onChange={event => setValues(new Map(values).set(name, event.target.value))} />
            </label>)}
          </div>
        </section>}
        <div className="flex flex-wrap gap-2 mt-6">
          <button ref={copyButton} className="tool primary" type="submit" aria-disabled={busy}
            onKeyDown={event => { if (event.key === 'Enter' && event.repeat) event.preventDefault(); }}>
            {status === 'Prompt copied' ? <Check /> : <Copy />} Copy prompt
          </button>
          {!!names.length && <button className="tool text-zinc-300" type="button" aria-disabled={busy} onClick={() => copy(true)}>Copy template</button>}
        </div>
        <p className="mt-3 text-sm text-accent" role="status">
          {manualCopy ? 'Clipboard unavailable. Copy from the selected field below.' : status}
        </p>
        {manualCopy && (
          <label className="block mt-3 text-sm">
            {manualCopy.raw ? 'Raw template' : 'Prompt to copy'}
            <textarea ref={copyField} readOnly rows={5} value={manualCopy.text}
              onFocus={event => event.target.select()}
              className="block w-full mt-2 p-3 rounded-lg bg-black-100 border border-black-300 text-base" />
          </label>
        )}
      </form>
    </div>
  </article>;
}
