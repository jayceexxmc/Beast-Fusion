import { useCallback, useEffect, useRef, useState } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { Megaphone, Pencil, Plus, RefreshCw, SmilePlus, Trash2 } from 'lucide-react';
import {
  announcementImageUrl, deleteAnnouncement, loadAnnouncements, setAnnouncementReaction, subscribeAnnouncements,
  type Announcement, type AnnouncementEmoji, type AnnouncementsPage,
} from '@/lib/announcements-db';
import { AnnouncementEditor, type Draft } from '@/components/announcements/editor';
import { EmojiPicker } from '@/components/announcements/emoji-picker';
import { Modal } from '@/components/announcements/modal';
import './announcements.css';

const errText = playerErrorMessage;
const fmt = (s: string) => new Date(s).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function PostImage({ path }: { path: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { let live = true; setFailed(false); announcementImageUrl(path).then((u) => live && setUrl(u)).catch(() => live && setFailed(true)); return () => { live = false; }; }, [path]);
  if (failed) return <div className="ann-img-missing">Image unavailable right now.</div>;
  return url ? <img className="ann-img" src={url} alt="" loading="lazy" onError={() => setFailed(true)} /> : <div className="loading-shimmer ann-img-skel" />;
}

export function AnnouncementsPageView() {
  const [page, setPage] = useState(0);
  const [data, setData] = useState<AnnouncementsPage | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ text: string; tone: 'error' | 'success' } | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirmDel, setConfirmDel] = useState<Announcement | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [picker, setPicker] = useState<string | null>(null);
  const [pending, setPending] = useState<Set<string>>(new Set());
  const pendingRef = useRef(new Set<string>());
  const pageRef = useRef(page); pageRef.current = page;
  const inflight = useRef(false);
  const queued = useRef(false);
  const clamped = useRef(false);

  const load = useCallback(async () => {
    if (inflight.current) { queued.current = true; return; }
    inflight.current = true;
    const want = pageRef.current;
    try {
      const res = await loadAnnouncements(want);
      if (want === pageRef.current && res.page !== want) { pageRef.current = res.page; clamped.current = true; setPage(res.page); }
      if (want === pageRef.current || res.page === pageRef.current) {
        // Keep optimistic reaction state for in-flight toggles.
        setData((old) => ({ ...res, posts: res.posts.map((p) => {
          const prev = old?.posts.find((o) => o.id === p.id);
          return prev && Array.from(pendingRef.current).some((k) => k.startsWith(p.id + '|')) ? { ...p, reactions: prev.reactions } : p;
        }) }));
        setError('');
      }
    } catch (e) { setError(errText(e)); }
    finally { inflight.current = false; setLoading(false); if (queued.current) { queued.current = false; void load(); } }
  }, []);

  useEffect(() => { if (clamped.current) { clamped.current = false; return; } setLoading(true); void load(); }, [page, load]);
  useEffect(() => {
    const off = subscribeAnnouncements(() => void load());
    let timer: ReturnType<typeof setInterval> | undefined;
    const start = () => { clearInterval(timer); timer = setInterval(() => void load(), 30000); };
    const vis = () => { if (document.hidden) clearInterval(timer); else { void load(); start(); } };
    const focus = () => { if (!document.hidden) void load(); };
    if (!document.hidden) start();
    document.addEventListener('visibilitychange', vis); window.addEventListener('focus', focus);
    return () => { off(); clearInterval(timer); document.removeEventListener('visibilitychange', vis); window.removeEventListener('focus', focus); };
  }, [load]);
  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(null), 4200); return () => clearTimeout(t); }, [notice]);

  const patchPost = (p: Announcement) => setData((d) => d && { ...d, posts: d.posts.map((x) => (x.id === p.id ? p : x)) });

  const react = async (post: Announcement, emoji: string, active: boolean) => {
    const key = `${post.id}|${emoji}`;
    if (pendingRef.current.has(key)) return;
    pendingRef.current.add(key); setPending(new Set(pendingRef.current));
    setData((d) => d && { ...d, posts: d.posts.map((x) => {
      if (x.id !== post.id) return x;
      const has = x.reactions.find((r) => r.emoji === emoji);
      const reactions = has ? x.reactions.map((r) => r.emoji === emoji ? { ...r, mine: active, count: Math.max(0, r.count + (active === r.mine ? 0 : active ? 1 : -1)) } : r).filter((r) => r.count > 0)
        : active ? [...x.reactions, { emoji, count: 1, mine: true }] : x.reactions;
      return { ...x, reactions };
    }) });
    try { const fresh = await setAnnouncementReaction(post.id, emoji, active); pendingRef.current.delete(key); patchPost(fresh); }
    catch (e) { pendingRef.current.delete(key); setNotice({ text: `Reaction not saved: ${errText(e)}`, tone: 'error' }); void load(); }
    finally { setPending(new Set(pendingRef.current)); }
  };

  const doDelete = async () => {
    if (!confirmDel || deleting) return;
    setDeleting(true);
    try {
      await deleteAnnouncement(confirmDel.id, confirmDel.version);
      setData((d) => d && { ...d, total: Math.max(0, d.total - 1), posts: d.posts.filter((x) => x.id !== confirmDel.id) });
      setConfirmDel(null); setNotice({ text: 'Announcement deleted.', tone: 'success' }); void load();
    } catch (e) { setNotice({ text: `Delete failed: ${errText(e)}. It may have been edited; review the latest version.`, tone: 'error' }); setConfirmDel(null); void load(); }
    finally { setDeleting(false); }
  };

  const emojiLabel = (emoji: string) => data?.emojis.find((e) => e.emoji === emoji)?.label ?? 'reaction';
  const pickerPost = data?.posts.find((p) => p.id === picker) ?? null;
  const pages = data ? Math.max(1, Math.ceil(data.total / (data.page_size || 20))) : 1;
  const lead = page === 0 ? data?.posts[0] : undefined;

  const card = (p: Announcement, isLead: boolean) => <article key={p.id} id={p.update_number != null ? `release-update-${p.update_number}` : undefined} className={`ann-post${isLead ? ' lead' : ''}`} aria-labelledby={`ann-t-${p.id}`} data-testid={`card-announcement-${p.id}`}>
    {p.image_path && <PostImage path={p.image_path} />}
    <div className="ann-post-body">
      <div className="eyebrow ann-meta">{isLead && <span className="ann-latest">Latest</span>}{p.update_number != null && <span className="ann-update-badge">Update #{p.update_number}</span>}{p.author_name} · <time dateTime={p.created_at}>{fmt(p.created_at)}</time>{p.updated_at !== p.created_at && <> · edited</>}</div>
      <h2 id={`ann-t-${p.id}`} data-testid={`text-announcement-title-${p.id}`}>{p.title}</h2>
      <p className="ann-text" data-testid={`text-announcement-body-${p.id}`}>{p.body}</p>
      <div className="ann-reactions" role="group" aria-label={`Reactions to ${p.title}`}>
        {p.reactions.map((r) => { const label = emojiLabel(r.emoji); return <button key={r.emoji} type="button" className={`ann-chip${r.mine ? ' mine' : ''}`} aria-pressed={r.mine}
          disabled={pending.has(`${p.id}|${r.emoji}`)} onClick={() => void react(p, r.emoji, !r.mine)}
          aria-label={`${label}: ${r.count} ${r.count === 1 ? 'reaction' : 'reactions'}. ${r.mine ? 'Remove yours' : 'Add yours'}`} data-testid={`button-reaction-${p.id}-${label}`}>
          <span aria-hidden>{r.emoji}</span><b>{r.count}</b></button>; })}
        <button type="button" className="ann-chip add" onClick={() => setPicker(p.id)} aria-label={`Add a reaction to ${p.title}`} data-testid={`button-add-reaction-${p.id}`}><SmilePlus size={17} /></button>
      </div>
      {data?.is_admin && <div className="ann-admin-row">
        <button type="button" className="btn ghost" onClick={() => setDraft({ id: p.id, version: p.version, isNew: false, title: p.title, body: p.body, image_path: p.image_path, savedImage: p.image_path, update_number: p.update_number ?? null, is_release_update: p.update_number != null })} data-testid={`button-edit-${p.id}`}><Pencil /> Edit</button>
        {p.update_number == null
          ? <button type="button" className="btn ghost ann-del" onClick={() => setConfirmDel(p)} data-testid={`button-delete-${p.id}`}><Trash2 /> Delete</button>
          : <span className="ann-retained-label">Numbered update is kept in history</span>}</div>}
    </div>
  </article>;

  return <div className="page-wrap ann-wrap" data-testid="page-announcements">
    <div className="page-heading"><div><div className="eyebrow">Field dispatch · {data ? `${data.total} ${data.total === 1 ? 'post' : 'posts'}` : 'loading'}</div><h1>Announcements</h1>
      <p className="subhead">Updates, events and patch notes from the Beast Fusion team. React to let us know what landed.</p></div>
      <div className="ann-row-actions">
        <button className="btn secondary" onClick={() => { setLoading(true); void load(); }} data-testid="button-refresh-announcements"><RefreshCw /> Refresh</button>
        {data?.is_admin && <button className="btn" onClick={() => setDraft((x) => x ?? { id: crypto.randomUUID(), version: 0, isNew: true, title: '', body: '', image_path: null, savedImage: null, update_number: null, is_release_update: false })} data-testid="button-new-announcement"><Plus /> New post</button>}
      </div></div>
    {notice && <div className={`notice ${notice.tone}`} role={notice.tone === 'error' ? 'alert' : 'status'} data-testid="notice-announcements">{notice.text}</div>}
    {error && <div className="notice error" role="alert" data-testid="error-announcements">Announcements failed to load: {error} <button className="text-link eco-linkbtn ann-retry" onClick={() => { setLoading(true); void load(); }}>Retry</button></div>}

    {loading && !data ? <div className="ann-feed" aria-busy="true"><div className="loading-shimmer ann-skel-lead" /><div className="loading-shimmer" /><div className="loading-shimmer" /></div>
      : data && data.posts.length === 0 ? <div className="empty-state" data-testid="empty-announcements"><div className="empty-mark"><Megaphone size={23} /></div><h3>{page > 0 ? 'Nothing on this page' : 'The board is quiet'}</h3>
        <p>{page > 0 ? 'Posts moved since you opened this page.' : data.is_admin ? 'Publish the first update for every player to see.' : 'News, events and patch notes will be pinned here.'}</p>
        {page > 0 && <button className="btn secondary" onClick={() => setPage(0)}>Back to newest</button>}</div>
      : data && <>
        <div className="ann-feed" data-testid="list-announcements">
          {lead && card(lead, true)}
          {data.posts.filter((p) => p !== lead).map((p) => card(p, false))}
        </div>
        {pages > 1 && <nav className="ann-pager" aria-label="Announcement pages">
          <button className="btn secondary" disabled={page === 0} onClick={() => setPage(page - 1)} data-testid="button-announcements-prev">Newer</button>
          <span className="row-sub">Page {page + 1} of {pages}</span>
          <button className="btn secondary" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)} data-testid="button-announcements-next">Older</button></nav>}
      </>}

    {draft && <AnnouncementEditor initial={draft} latest={data?.posts.find((p) => p.id === draft.id) ?? null}
      onClose={() => setDraft(null)}
      onSaved={(p) => { const isNew = draft.isNew; setDraft(null); if (isNew) { setNotice({ text: 'Announcement published.', tone: 'success' }); if (page !== 0) setPage(0); else void load(); } else { patchPost(p); setNotice({ text: 'Changes saved.', tone: 'success' }); } }} />}
    {confirmDel && <Modal title="Delete announcement?" onClose={() => !deleting && setConfirmDel(null)} testId="dialog-confirm-delete">
      <p className="ann-confirm">“{confirmDel.title}” will be removed for every player, along with its reactions. This cannot be undone.</p>
      <div className="ann-row-actions end"><button className="btn ghost" data-autofocus onClick={() => setConfirmDel(null)} disabled={deleting}>Keep it</button>
        <button className="btn danger" onClick={() => void doDelete()} disabled={deleting} data-testid="button-confirm-delete">{deleting ? 'Deleting…' : 'Delete'}</button></div>
    </Modal>}
    {pickerPost && data && <EmojiPicker emojis={data.emojis} postTitle={pickerPost.title} mine={new Set(pickerPost.reactions.filter((r) => r.mine).map((r) => r.emoji))}
      onClose={() => setPicker(null)} onPick={(e: AnnouncementEmoji) => { const m = pickerPost.reactions.find((r) => r.emoji === e.emoji)?.mine ?? false; void react(pickerPost, e.emoji, !m); }} />}
  </div>;
}
export default AnnouncementsPageView;
