import { useEffect, useRef, useState } from 'react';
import { ARS_APP_BUILD } from '../pwa/appBuild';

type Context = { user?: string; branch?: string; job?: string; action: string };

// Only these fields may leave the app via the Copy button. Never copy a request,
// a response body, exception message, browser location or authentication data.
export function describeFailure(error: unknown, context: Context) {
  const e = error as { status?: number; reference?: string; kind?: string };
  const status = typeof e?.status === 'number' ? e.status : 0;
  const reference = e?.reference && /^[a-f0-9-]{36}$/i.test(e.reference) ? e.reference : '';
  const uncertain = !status || status >= 500 || status === 408 || e?.kind === 'malformed';
  const message = uncertain
    ? 'We could not confirm whether the job was saved. Check the job list before trying again to avoid a duplicate.'
    : status === 403
      ? 'You do not have permission for this action. Ask an administrator to check your job and branch access.'
      : status === 401
        ? 'Your session may have expired. Sign in again before saving.'
        : '';
  const details = [
    ['Reference', reference || 'No server reference received'],
    ['Time (UTC)', new Date().toISOString()], ['Action', context.action],
    ['Job', context.job || 'New job'], ['Branch', context.branch || 'Unknown'],
    ['User ID', context.user || 'Unknown'], ['Office version', ARS_APP_BUILD],
    ['Code', status ? 'HTTP ' + status : 'NO_CONFIRMED_RESPONSE'],
  ].map(([label, value]) => label + ': ' + value.replace(/[\r\n]/g, ' ').slice(0, 120)).join('\n');
  return { message, details, reference };
}

export function FormProblem({ title, message, failure, close, validation }: {
  title: string; message: string; failure?: ReturnType<typeof describeFailure>;
  close: () => void; validation: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [copy, setCopy] = useState<'ready' | 'copied' | 'manual'>('ready');
  useEffect(() => {
    const modal = ref.current!;
    modal.showModal();
    return () => modal.close();
  }, []);
  function dismiss() {
    const form = ref.current?.nextElementSibling;
    ref.current?.close();
    close();
    requestAnimationFrame(() => {
      const first = form?.querySelector<HTMLElement>('[aria-invalid="true"]:not(:disabled)');
      first?.focus({ preventScroll: true });
      first?.scrollIntoView({ block: 'center' });
    });
  }
  return (
    <dialog ref={ref} onCancel={event => { event.preventDefault(); dismiss(); }}
      aria-label={title} className="m-auto w-full max-w-md rounded-2xl border-0 bg-[#0969a9] p-6 text-white shadow-xl backdrop:bg-black/30"
      style={{ maxHeight: '85dvh', overflowY: 'auto' }}>
      <h3 className="text-lg font-semibold">{title}</h3>
      <div className="mt-3 space-y-2 text-sm">
        {message.split('\n').filter(Boolean).map((line, i) =>
          <p key={i}>{line.replace(/^[?\u0007]+\s*/, '')}</p>)}
      </div>
      {validation && <p className="mt-3 text-sm">Nothing was saved. Your entries are still here.</p>}
      {failure && <>
        {failure.reference && <p className="mt-3 break-all text-xs">Reference {failure.reference}</p>}
        <button type="button" className="mt-4 underline" onClick={async () => {
          try { await navigator.clipboard.writeText(failure.details); setCopy('copied'); }
          catch { setCopy('manual'); }
        }}>{copy === 'copied' ? 'Details copied' : 'Copy error details'}</button>
        {copy === 'manual' && <textarea aria-label="Select and copy error details" readOnly
          className="mt-2 w-full text-slate-900" rows={8} value={failure.details} onFocus={e => e.target.select()} />}
      </>}
      <button type="button" className="mt-5 w-full rounded-lg bg-white px-4 py-3 font-semibold text-[#0969a9]" onClick={dismiss}>
        {validation ? 'Take me to the first error' : 'OK'}
      </button>
    </dialog>
  );
}
