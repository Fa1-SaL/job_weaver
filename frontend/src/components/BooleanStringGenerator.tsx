import { useEffect, useRef, useState } from 'react';
import { Check, Copy, LoaderCircle } from 'lucide-react';

interface BooleanStringGeneratorProps {
  generate: (rawJd: string, signal: AbortSignal) => Promise<string>;
}

export default function BooleanStringGenerator({ generate }: BooleanStringGeneratorProps) {
  const [rawJd, setRawJd] = useState('');
  const [booleanString, setBooleanString] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copyStatus, setCopyStatus] = useState('');
  const pendingRequest = useRef<AbortController | null>(null);

  useEffect(() => () => pendingRequest.current?.abort(), []);

  const handleGenerate = async () => {
    if (pendingRequest.current) return;
    if (!rawJd.trim()) {
      setError('Please paste the job description.');
      return;
    }

    const controller = new AbortController();
    pendingRequest.current = controller;
    setLoading(true);
    setError('');
    setBooleanString('');
    setCopyStatus('');
    try {
      const result = await generate(rawJd.trim(), controller.signal);
      if (!controller.signal.aborted) setBooleanString(result);
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : 'Could not generate a Boolean string. Please try again.');
      }
    } finally {
      if (!controller.signal.aborted) {
        pendingRequest.current = null;
        setLoading(false);
      }
    }
  };

  const copyBoolean = async () => {
    try {
      await navigator.clipboard.writeText(booleanString);
      setCopyStatus('Copied!');
    } catch {
      setCopyStatus('Could not copy. Select the string and copy it manually.');
    }
  };

  return (
    <form onSubmit={event => { event.preventDefault(); void handleGenerate(); }}>
      <label className="input-label" htmlFor="boolean-job-description">PASTE RAW JOB DESCRIPTION</label>
      <textarea
        id="boolean-job-description"
        className="input-field-clean textarea-large"
        placeholder="Paste the full job description here..."
        value={rawJd}
        disabled={loading}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? 'boolean-error' : undefined}
        onChange={event => {
          setRawJd(event.target.value);
          setBooleanString('');
          setCopyStatus('');
          setError('');
        }}
        onKeyDown={event => {
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            void handleGenerate();
          }
        }}
      />
      {error && <p id="boolean-error" className="error-text" role="alert">{error}</p>}
      <div className="form-actions">
        <button
          type="button"
          className="btn-ghost"
          disabled={loading}
          onClick={() => { setRawJd(''); setBooleanString(''); setError(''); setCopyStatus(''); }}
        >
          Clear
        </button>
        <button type="submit" className="btn-primary boolean-generate-button" disabled={loading}>
          {loading && <LoaderCircle className="boolean-spinner" size={18} aria-hidden="true" />}
          {loading ? 'Generating...' : 'Generate Boolean String'}
        </button>
      </div>
      {loading && <p className="boolean-status" role="status">Generating your Boolean string...</p>}
      {booleanString && (
        <section className="boolean-result" aria-labelledby="boolean-result-label">
          <div className="section-header">
            <label className="input-label" id="boolean-result-label" htmlFor="boolean-result">BOOLEAN STRING</label>
            <button type="button" className="btn-primary-box" onClick={copyBoolean}>
              {copyStatus === 'Copied!' ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
              Copy String
            </button>
          </div>
          <textarea id="boolean-result" className="input-field-clean boolean-output" value={booleanString} readOnly rows={5} />
          {copyStatus && <p className="boolean-status" role="status">{copyStatus}</p>}
        </section>
      )}
    </form>
  );
}
