import { ArrowRight, Braces, Check, createLucideIcon, FileText, Globe2, Mail, Search, Tags } from 'lucide-react';
import { Weave } from './Weave';

const Micro1Mark = createLucideIcon('Micro1Mark', [
  ['path', { d: 'M2.8 17V7.5m0 4a3.6 3.6 0 0 1 7.2 0V17m0-5.5a3.6 3.6 0 0 1 7.2 0V17', key: 'm' }],
  ['circle', { cx: '21', cy: '16.4', r: '.9', fill: 'currentColor', stroke: 'none', key: 'dot' }]
]);

const TuringMark = createLucideIcon('TuringMark', [
  ['path', { d: 'M13.1 5.1C8.5 4.8 3 5.5 2.6 7.6c-.5 2.5 12.4 4.1 18.8.4', key: 'sweep' }],
  ['path', { d: 'M3.2 8.6c5.6 2.3 10.1 4.7 10.1 11.3', key: 'stem' }]
]);

export const WORKFLOWS = [
  { id: 'micro1', name: 'Micro1', icon: Micro1Mark },
  { id: 'turing', name: 'Turing', icon: TuringMark },
  { id: 'domain_page', name: 'Domain Page', icon: Globe2 },
  { id: 'boolean_string', name: 'Boolean String', icon: Braces }
];

export const DOMAIN_OPTIONS = [
  { id: 'crossing_hurdles', name: 'Crossing Hurdles' },
  { id: 'codegeniusrecruit', name: 'CodeGeniusRecruit' },
  { id: 'curasenseai', name: 'CuraSenseAI' },
  { id: 'legaltrustai', name: 'LegalTrustAI' },
  { id: 'capitexai', name: 'CapitexAI' },
  { id: 'stemsyncai', name: 'STEMSyncAI' },
  { id: 'linguasenseai', name: 'LinguaSenseAI' },
  { id: 'designmeshai', name: 'DesignMeshAI' }
];

export function ReviewHeading() {
  return (
    <header className="workspace-heading">
      <div>
        <h1>Draft review</h1>
        <p>Edit your drafts and copy the sections you need.</p>
      </div>
      <Weave />
    </header>
  );
}

export function WorkflowRail({ client, select, selection }: {
  client: string;
  select: (id: string) => void;
  selection: { inmail: boolean; jd: boolean };
}) {
  const isDomain = client === 'domain_page';
  const isBoolean = client === 'boolean_string';
  return (
    <aside className="workflow-rail">
      <h1 id="workflow-label">Choose a format</h1>
      <div className="workflow-list" role="group" aria-labelledby="workflow-label">
        {WORKFLOWS.map(({ id, name, icon: Icon }) => (
          <button key={id} aria-pressed={id === client} type="button" onClick={() => select(id)}>
            <span className="format-icon" aria-hidden="true"><Icon /></span>
            {name}{id === client && <ArrowRight className="selected-arrow" aria-hidden="true" />}
          </button>
        ))}
      </div>
      <Weave key={client} settleOnEntry />
      <div className="output-guide">
        <h2>What you’ll get</h2>
        <ul>
          {isBoolean ? <li><Search />LinkedIn Recruiter search</li> : <>
            {(!isDomain || selection.inmail) && <li><Mail />{isDomain ? 'InMail draft' : 'Outreach email'}</li>}
            {(!isDomain || selection.jd) && <li><FileText />Structured job description</li>}
            {!isDomain && <li><Tags />Titles and targeting details</li>}
          </>}
        </ul>
      </div>
    </aside>
  );
}

export function DomainOptions({ page, setPage, selection, toggle }: {
  page: string;
  setPage: (id: string) => void;
  selection: { inmail: boolean; jd: boolean };
  toggle: (key: 'inmail' | 'jd') => void;
}) {
  return (
    <div className="domain-options">
      <div className="input-label" id="domain-page-label">Domain page</div>
      <div className="option-list" role="group" aria-labelledby="domain-page-label">
        {DOMAIN_OPTIONS.map(({ id, name }) => (
          <button key={id} type="button" aria-pressed={page === id} onClick={() => setPage(id)}>{name}</button>
        ))}
      </div>
      <div className="input-label" id="output-options-label">Outputs</div>
      <div className="option-list" role="group" aria-labelledby="output-options-label">
        {([{ key: 'inmail', label: 'InMail draft' }, { key: 'jd', label: 'Job description' }] as const).map(({ key, label }) => (
          <button key={key} type="button" aria-pressed={selection[key]} onClick={() => toggle(key)}>
            <span className="option-check" aria-hidden="true">{selection[key] && <Check />}</span>{label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function WordCount({ text }: { text: string }) {
  const count = text.trim() ? text.trim().split(/\s+/).length : 0;
  return <span className="field-count">{count.toLocaleString()} {count === 1 ? 'word' : 'words'}</span>;
}

export function FormActions({ clear, loading = false, label = 'Generate drafts' }: {
  clear: () => void;
  loading?: boolean;
  label?: string;
}) {
  const modifier = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';
  return (
    <div className="form-actions">
      <button type="button" className="btn-ghost" disabled={loading} onClick={clear}>Clear</button>
      <div className="submit-group">
        <span className="shortcut" aria-hidden="true"><kbd>{modifier}</kbd><kbd>↵</kbd></span>
        <button type="submit" className="btn-primary" disabled={loading}>
          {loading ? 'Generating…' : label}{!loading && <ArrowRight aria-hidden="true" />}
        </button>
      </div>
    </div>
  );
}
