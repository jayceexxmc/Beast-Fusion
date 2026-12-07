import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEVOTIONAL_MAX_LENGTH, deleteDevotional, getAdminDevotional, listDevotionals,
  listGeneratedDevotionalSubmissions, reviewGeneratedDevotionalSubmission, saveDevotional,
  type Devotional, type DevotionalPage, type DevotionalSort, type GeneratedDevotionalSubmission,
} from '@/lib/devotionals-db';
import { DevotionalText } from './devotional-text';

const blank = () => ({ id: crypto.randomUUID(), version: 0, title: '', author: '', body: '', published: false, created_at: '', updated_at: '' });
const message = (error: unknown) => error instanceof Error ? error.message : 'The devotional request failed.';
export function AdminDevotionals({ notify }: { notify: (text: string, tone?: 'error' | 'success') => void }) {
  const [page, setPage] = useState(0), [search, setSearch] = useState(''), [query, setQuery] = useState('');
  const [sort, setSort] = useState<DevotionalSort>('recent');
  const [list, setList] = useState<DevotionalPage | null>(null), [loading, setLoading] = useState(false);
  const [submissions, setSubmissions] = useState<GeneratedDevotionalSubmission[]>([]);
  const [submissionsLoading, setSubmissionsLoading] = useState(false), [submissionsError, setSubmissionsError] = useState('');
  const [reviewingSubmission, setReviewingSubmission] = useState('');
  const [doc, setDoc] = useState<Devotional>(blank), [saved, setSaved] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [preview, setPreview] = useState(false);
  const generation = useRef(0), operation = useRef(false);
  const serialized = JSON.stringify([doc.title, doc.author, doc.body, doc.published]);
  const dirty = saved ? serialized !== saved : !!(doc.title || doc.author || doc.body || doc.published);
  const load = useCallback(async () => {
    const request = ++generation.current; setLoading(true);
    try { const data = await listDevotionals(query, page, true, { sort }); if (request === generation.current) setList(data); }
    catch (e) { if (request === generation.current) setError(message(e)); }
    finally { if (request === generation.current) setLoading(false); }
  }, [query, page, sort]);
  useEffect(() => { void load(); return () => { generation.current++; }; }, [load]);
  const loadSubmissions = useCallback(async () => {
    setSubmissionsLoading(true); setSubmissionsError('');
    try { setSubmissions((await listGeneratedDevotionalSubmissions()).submissions); }
    catch (e) { setSubmissionsError(message(e)); }
    finally { setSubmissionsLoading(false); }
  }, []);
  useEffect(() => { void loadSubmissions(); }, [loadSubmissions]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirty) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const mayDiscard = () => !dirty || window.confirm('Discard your unsaved devotional changes?');
  const reset = () => { if (busy || !mayDiscard()) return; setDoc(blank()); setSaved(''); setPreview(false); setError(''); };
  async function open(id: string) {
    if (operation.current || !mayDiscard()) return;
    operation.current = true; setBusy(true); setError('');
    try { const next = await getAdminDevotional(id); setDoc(next); setSaved(JSON.stringify([next.title, next.author, next.body, next.published])); setPreview(false); }
    catch (e) { setError(message(e)); }
    finally { setBusy(false); operation.current = false; }
  }
  async function save() {
    if (operation.current) return;
    operation.current = true; setBusy(true); setError('');
    try {
      const next = await saveDevotional(doc); setDoc(next); setSaved(JSON.stringify([next.title, next.author, next.body, next.published]));
      notify(next.published ? 'Devotional published in the Bible Hub.' : 'Devotional draft saved.', 'success'); await load();
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); operation.current = false; }
  }
  async function remove() {
    if (operation.current || !doc.version || !window.confirm(`Permanently delete “${doc.title}”? Players will no longer be able to open it. Uncheck Published and save instead to keep it as a draft.`)) return;
    operation.current = true; setBusy(true); setError('');
    try { await deleteDevotional(doc.id, doc.version); setDoc(blank()); setSaved(''); setPreview(false); notify('Devotional deleted.', 'success'); await load(); }
    catch (e) { setError(message(e)); }
    finally { setBusy(false); operation.current = false; }
  }
  async function reviewSubmission(submission: GeneratedDevotionalSubmission, approve: boolean) {
    if (reviewingSubmission || !window.confirm(
      approve
        ? `Approve “${submission.title}” and publish it under Generated?`
        : `Reject “${submission.title}”? It will not appear in the public library.`,
    )) return;
    setReviewingSubmission(submission.id); setSubmissionsError('');
    try {
      const result = await reviewGeneratedDevotionalSubmission(submission.id, approve);
      notify(result.status === 'approved' ? 'Generated devotional approved and published.' : 'Generated devotional submission rejected.', 'success');
      await Promise.all([loadSubmissions(), load()]);
    } catch (e) { setSubmissionsError(message(e)); }
    finally { setReviewingSubmission(''); }
  }
  return <section className="panel" data-testid="admin-devotionals">
    <h2>Devotionals</h2><p>Create longer reflections and studies for readers who want to go deeper. Drafts are private to admins; published devotionals count toward the existing Bible Hub reading rewards.</p>
    {error && <div className="notice error" role="alert">{error}</div>}
    <section className="ai-devotional-review-queue" data-testid="admin-ai-devotional-submissions">
      <div className="ai-devotional-review-heading">
        <div><h3>Generated devotional submissions</h3><p>Approved submissions publish in the library under “Generated”.</p></div>
        <button type="button" className="btn secondary" disabled={submissionsLoading || !!reviewingSubmission} onClick={() => void loadSubmissions()}>
          {submissionsLoading ? 'Loading…' : 'Refresh'}
        </button>
      </div>
      {submissionsError && <div className="notice error" role="alert">{submissionsError}</div>}
      {!submissionsLoading && !submissionsError && submissions.length === 0 && <p>No generated devotionals are waiting for review.</p>}
      <div className="ai-devotional-review-list">
        {submissions.map(submission => <article className="ai-devotional-review-card" key={submission.id}>
          <h4>{submission.title}</h4>
          <p>Submitted by {submission.submitter_name} · {new Date(submission.submitted_at).toLocaleString()}</p>
          <details><summary>Read submitted devotional</summary><pre>{submission.body}</pre></details>
          <div className="devotional-toolbar">
            <button type="button" className="btn" disabled={!!reviewingSubmission} onClick={() => void reviewSubmission(submission, true)}>
              {reviewingSubmission === submission.id ? 'Reviewing…' : 'Approve and publish'}
            </button>
            <button type="button" className="btn secondary" disabled={!!reviewingSubmission} onClick={() => void reviewSubmission(submission, false)}>
              Reject
            </button>
          </div>
        </article>)}
      </div>
    </section>
    <form className="devotional-toolbar" onSubmit={e => { e.preventDefault(); setPage(0); setQuery(search.trim()); }}>
      <input className="input" aria-label="Search admin devotionals" placeholder="Search devotional titles" maxLength={160} value={search} onChange={e => setSearch(e.target.value)} />
      <label className="devotional-sort">Sort devotionals by
        <select className="input" aria-label="Sort admin devotionals" value={sort} disabled={loading} onChange={event => { setPage(0); setSort(event.target.value as DevotionalSort); }} data-testid="select-admin-devotional-sort">
          <option value="recent">Most recent</option>
          <option value="author">Author A–Z</option>
        </select>
      </label>
      <button className="btn secondary">Search</button><button type="button" className="btn secondary" disabled={loading} onClick={() => { setError(''); void load(); void loadSubmissions(); }}>Refresh</button>
      <button type="button" className="btn" disabled={busy} onClick={reset}>New devotional</button>
    </form>
    {loading && <p role="status">Loading devotionals…</p>}
    <div className="devotional-entries" style={{ marginTop: 14 }}>
      {list?.entries.map(entry => <button type="button" className="devotional-entry" key={entry.id} disabled={busy} onClick={() => void open(entry.id)}>
        <strong>{entry.title}</strong><small>{entry.author} · {entry.published ? 'Published' : 'Draft'} · {entry.excerpt}</small>
      </button>)}
      {list && !list.entries.length && <p>No devotionals match. Create one above.</p>}
    </div>
    <div className="devotional-toolbar" style={{ marginTop: 12 }}>
      <button className="btn secondary" disabled={page === 0 || loading} onClick={() => setPage(p => p - 1)}>Previous</button>
      <span>Page {page + 1} · {list?.total ?? '—'} devotionals</span>
      <button className="btn secondary" disabled={!list || (page + 1) * 20 >= list.total || loading} onClick={() => setPage(p => p + 1)}>Next</button>
    </div>
    <form className="devotional-editor" onSubmit={e => { e.preventDefault(); void save(); }}>
      <h3>{doc.version ? 'Edit devotional' : 'New devotional'}</h3>
      <label>Title<input className="input" required maxLength={160} disabled={busy} value={doc.title} onChange={e => setDoc(d => ({ ...d, title: e.target.value }))} data-testid="devotional-title-input" /></label>
      <label>Author<input className="input" required maxLength={120} disabled={busy} value={doc.author} onChange={e => setDoc(d => ({ ...d, author: e.target.value }))} placeholder="Name shown to readers" data-testid="devotional-author-input" /></label>
      <label>Devotional text<textarea className="input" required maxLength={DEVOTIONAL_MAX_LENGTH} disabled={busy} value={doc.body} onChange={e => setDoc(d => ({ ...d, body: e.target.value }))} data-testid="devotional-body-input" /></label>
      <span className="devotional-counter">{doc.body.length.toLocaleString()} / {DEVOTIONAL_MAX_LENGTH.toLocaleString()} characters · paragraphs and line breaks are preserved; text is not HTML.</span>
      <label className="devotional-publish"><input type="checkbox" disabled={busy} checked={doc.published} onChange={e => setDoc(d => ({ ...d, published: e.target.checked }))} />Published — visible to players</label>
      <div className="devotional-toolbar">
        <button className="btn" disabled={busy || !doc.title.trim() || !doc.author.trim() || !doc.body.trim()} data-testid="devotional-save">{busy ? 'Working…' : doc.published ? 'Save & publish' : 'Save draft'}</button>
        <button type="button" className="btn secondary" disabled={busy} onClick={() => setPreview(p => !p)}>{preview ? 'Hide preview' : 'Preview'}</button>
        {doc.version > 0 && <button type="button" className="btn secondary" disabled={busy} onClick={() => void remove()}>Delete devotional</button>}
        {dirty && <span role="status">Unsaved changes</span>}
      </div>
      {preview && <DevotionalText doc={doc} />}
    </form>
  </section>;
}
