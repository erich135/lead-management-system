import { openReportDocument } from './openReportDocument';

interface InspectionViewer {
  onReady?: (photos: number, legacyPhotos: number) => void;
  reportUrl: string;
  token: () => string | null;
  exportPdf: (body: HTMLElement, filename: string) => Promise<void>;
}

// Only an explicit legacy indication permits a photo without a stored digest.
export async function readVerifiedPhoto(response: Response) {
  const expected = response.headers.get('X-Photo-SHA256');
  const blob = await response.blob();
  if (!/^image\/(jpeg|png|webp)$/i.test(blob.type) || !blob.size) throw new Error('Invalid photograph');
  if (expected === 'unavailable') return { blob, verified: false };
  if (!expected || !/^[a-f0-9]{64}$/.test(expected)) throw new Error('Invalid photo checksum');
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  const actual = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  if (actual !== expected) throw new Error('Photo checksum mismatch');
  return { blob, verified: true };
}

// Decode at most two images at once. A slow or corrupt photo cannot start a retry loop.
export async function loadInPairs<T>(items: T[], load: (item: T) => Promise<void>, signal: AbortSignal) {
  let next = 0;
  async function worker() {
    while (!signal.aborted && next < items.length) await load(items[next++]);
  }
  await Promise.all([worker(), worker()]);
}

export async function openInspectionViewer(options: InspectionViewer): Promise<void> {
  const token = options.token();
  const lifetime = new AbortController();
  const sameSession = () => Boolean(token) && token === options.token();

  async function read<T>(path: string, consume: (response: Response) => Promise<T>): Promise<T> {
    if (!sameSession() || lifetime.signal.aborted) throw new Error('Sign in again and reopen this inspection.');
    const controller = new AbortController();
    const cancel = () => controller.abort();
    lifetime.signal.addEventListener('abort', cancel);
    const timeout = setTimeout(cancel, 60000);
    try {
      const response = await fetch(options.reportUrl + path, {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal, cache: 'no-store', redirect: 'error',
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const value = await consume(response);
      if (!sameSession()) throw new Error('Session changed');
      return value;
    } finally {
      clearTimeout(timeout);
      lifetime.signal.removeEventListener('abort', cancel);
    }
  }

  await openReportDocument({
    blockedMessage: 'Allow pop-ups to open the inspection report',
    openWindow: () => {
      const popup = window.open('', '_blank');
      if (popup) {
        popup.document.title = 'Opening inspection';
        popup.document.body.textContent = 'Opening inspection…';
        popup.addEventListener('pagehide', () => lifetime.abort(), { once: true });
      }
      return popup;
    },
    loadHtml: async () => {
      try {
        const html = await read('/print-document?attachments=2', response => response.text());
        if (!/<body\b[^>]*\bdata-photo-mode="2"/i.test(html)) throw new Error('Report format unavailable');
        return html;
      } catch (error) {
        const detail = error instanceof Error && /^HTTP \d{3}$/.test(error.message) ? ` (${error.message})` : '';
        throw new Error(`The inspection could not be opened${detail}. Close this tab and reopen it from Office. If it recurs, contact support.`);
      }
    },
    prepare: popup => {
      const doc = popup.document;
      const body = doc.body;
      const print = doc.querySelector<HTMLButtonElement>('#print-report');
      const message = doc.createElement('p');
      message.className = 'no-print';
      message.setAttribute('role', 'status');
      body.prepend(message);
      const slots = [...doc.querySelectorAll<HTMLElement>('[data-report-photo]')];
      if (print) print.disabled = true;
      delete body.dataset.photoReady;
      if (!print || body.dataset.photoMode !== '2' || body.dataset.photoCount !== String(slots.length)
          || new Set(slots.map(slot => slot.dataset.reportPhoto)).size !== slots.length
          || slots.some(slot => !/^[a-f0-9]{64}$/.test(slot.dataset.reportPhoto || ''))) {
        message.textContent = 'The report is incomplete. Close and reopen it before printing.';
        return;
      }
      const awaitingUpload = Boolean(doc.querySelector('.photo-pending'));
      const save = doc.createElement('button');
      save.type = 'button';
      save.className = 'no-print';
      save.disabled = true;
      save.textContent = 'Download PDF (optimised)';
      save.style.cssText = 'margin:16px 8px;padding:10px 16px;font-weight:700;background:#0969a9;color:white;border:0;border-radius:8px';
      const retry = doc.createElement('button');
      retry.className = 'no-print';
      retry.type = 'button';
      retry.textContent = 'Retry missing photos';
      retry.hidden = true;
      print.textContent = 'Print';
      print.after(save, retry);

      // Create URLs in the report window so closing Office cannot invalidate loaded photos.
      const urls = (popup as Window & typeof globalThis).URL;
      const owned = new Set<string>();
      const release = (url: string) => { owned.delete(url); urls.revokeObjectURL(url); };
      popup.addEventListener('pagehide', () => {
        lifetime.abort();
        owned.forEach(release);
      }, { once: true });

      const missing = new Set(slots);
      let legacyPhotos = 0;
      async function loadPhoto(slot: HTMLElement) {
        let url: string | undefined;
        try {
          const { blob, verified } = await read('/print-photos/' + slot.dataset.reportPhoto, readVerifiedPhoto);
          if (lifetime.signal.aborted) throw new Error('Report closed');
          url = urls.createObjectURL(blob);
          owned.add(url);
          const image = doc.createElement('img');
          image.className = 'photo';
          image.alt = slot.dataset.photoLabel || 'Inspection photo';
          if (slot.dataset.questionId) image.dataset.questionId = slot.dataset.questionId;
          image.src = url;
          await image.decode();
          if (!image.naturalWidth || lifetime.signal.aborted) throw new Error('Image unavailable');
          const link = doc.createElement('a');
          link.href = url;
          link.title = 'View full photograph';
          link.addEventListener('click', event => {
            event.preventDefault();
            showFullPhoto(doc, image);
          });
          link.append(image);
          slot.replaceWith(link);
          if (!verified) legacyPhotos++;
          missing.delete(slot);
          message.textContent = `Loaded ${slots.length - missing.size} of ${slots.length} photos…`;
        } catch (error) {
          if (url) release(url);
          slot.textContent = error instanceof Error && /checksum/.test(error.message)
            ? 'Photo integrity check failed. Contact support if this persists.'
            : 'Photo unavailable';
        }
      }

      const complete = async () => {
        retry.hidden = true;
        message.textContent = 'Checking report images…';
        await loadInPairs([...missing], loadPhoto, lifetime.signal);
        if (lifetime.signal.aborted) return;
        if (missing.size) {
          message.textContent = `${missing.size} of ${slots.length} photos unavailable. Printing and PDF export are paused.`;
          retry.hidden = !sameSession();
          if (retry.hidden) message.textContent += ' Sign in again and reopen the report.';
          return;
        }
        if (awaitingUpload) {
          message.textContent = 'Waiting for technician photos. Reopen the report after upload before printing or exporting.';
          return;
        }
        try {
          for (const image of doc.images) {
            if (!image.complete || !image.naturalWidth) await image.decode();
          }
          if (doc.querySelectorAll('img.photo').length !== slots.length || !sameSession()) throw new Error();
        } catch {
          message.textContent = 'Report incomplete. Reopen the inspection to verify images and signatures before printing.';
          return;
        }
        body.dataset.photoReady = 'true';
        print.disabled = save.disabled = false;
        options.onReady?.(slots.length, legacyPhotos);
        message.textContent = slots.length ? `All ${slots.length} photos loaded. Select a photo to enlarge it.` : '';
        if (legacyPhotos) message.textContent += ` Legacy photographs without a stored checksum: ${legacyPhotos}. Integrity could not be independently verified for these photographs.`;
      };
      retry.addEventListener('click', () => { void complete(); });
      save.addEventListener('click', async () => {
        if (!sameSession()) return popup.alert('Sign in again and reopen the report.');
        if (save.disabled || body.dataset.photoReady !== 'true') return;
        save.disabled = true;
        save.textContent = 'Preparing PDF…';
        try {
          await options.exportPdf(body, `${doc.title}.pdf`);
        } catch (error) {
          popup.alert(error instanceof Error ? error.message : 'PDF export failed');
        } finally {
          save.disabled = false;
          save.textContent = 'Download PDF (optimised)';
        }
      });
      void complete();
    },
  });
}

function showFullPhoto(doc: Document, photo: HTMLImageElement) {
  const dialog = doc.createElement('dialog');
  dialog.className = 'no-print';
  dialog.setAttribute('aria-label', photo.alt);
  dialog.style.cssText = 'border:0;background:#111;padding:12px;max-width:96vw;max-height:96vh';
  const close = doc.createElement('button');
  close.type = 'button';
  close.textContent = 'Close';
  close.style.cssText = 'display:block;margin:0 0 8px auto;padding:8px 16px';
  const image = doc.createElement('img');
  image.src = photo.src;
  image.alt = photo.alt;
  image.style.cssText = 'display:block;max-width:90vw;max-height:82vh;object-fit:contain';
  dialog.append(close, image);
  close.onclick = () => dialog.close();
  dialog.onclose = () => dialog.remove();
  doc.body.append(dialog);
  dialog.showModal();
}
