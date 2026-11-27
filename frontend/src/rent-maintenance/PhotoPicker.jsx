import { useEffect, useState } from 'react';
import { api } from './api.js';

const TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_BYTES = 5 * 1024 * 1024;

export default function PhotoPicker({ onChange, onBusy }) {
  const [preview, setPreview] = useState(null);
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState(null);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  function reset() {
    setPreview(null);
    setStatus('idle');
    onChange(null);
  }

  async function handleFile(event) {
    const file = event.target.files[0];
    event.target.value = '';
    setError(null);
    if (!file) return;
    if (!TYPES.includes(file.type)) { setError('Photos must be JPEG, PNG or WebP.'); return; }
    if (file.size > MAX_BYTES) { setError('Photos can be at most 5 MB.'); return; }

    setPreview(URL.createObjectURL(file));
    setStatus('uploading');
    onBusy(true);
    try {
      const { uploadUrl, key } = await api('/api/maintenance/photo-url', {
        method: 'POST', body: { contentType: file.type, size: file.size }
      });
      const put = await fetch(uploadUrl, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file });
      if (!put.ok) throw new Error(`Upload failed (${put.status}).`);
      setStatus('done');
      onChange(key);
    } catch (err) {
      setError(err.message || 'Upload failed.');
      reset();
    } finally {
      onBusy(false);
    }
  }

  return (
    <div>
      <input type="file" accept={TYPES.join(',')} onChange={handleFile} disabled={status === 'uploading'} />
      <span className="hint">Optional. JPEG, PNG or WebP, up to 5 MB.</span>
      {error && <span className="field-error">{error}</span>}
      {preview && (
        <div className="photo-preview">
          <img src={preview} alt="Selected photo" />
          <div>
            <b>{status === 'uploading' ? 'Uploading…' : 'Photo attached'}</b>
            <div><button type="button" className="secondary" onClick={reset} disabled={status === 'uploading'}>Remove</button></div>
          </div>
        </div>
      )}
    </div>
  );
}
