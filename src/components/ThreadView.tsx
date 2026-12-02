import { Clip, NoteIcon } from './Clip';
import { useEffect, useRef, useState } from 'react';
import { CATEGORIES, TEAM, teammateName } from '../config';
import { cachedThread, setArchived, displayName, downloadAttachment, getThread, markRead, withInlineImages, type Attachment, type Message, type ThreadSummary } from '../gmail';
import { AttachmentPreview, canPreview } from './AttachmentPreview';
import { addMyNote, addNote, categoryOf, updateTriage, useMyNotes, useNotes, type Presence, type Triage } from '../triage';
import { formatDate } from './ThreadList';
import { loadDraft } from '../drafts';
import { trackSelection } from '../selection';
import { Composer, kb, type ReplyMode } from './Composer';

interface Props {
  summary: ThreadSummary;
  triage: Triage | undefined;
  me: string;
  others: Presence[]; // teammates on this same thread right now
  onComposing: (composing: boolean) => void;
  onMarkUnread: () => void;
  onStar: () => void;
}

export function ThreadView({ summary, triage, me, others, onComposing, onMarkUnread, onStar }: Props) {
  const [messages, setMessages] = useState<Message[] | null>(() => {
    const c = cachedThread(summary.threadId);
    return c && c.length === summary.count ? c : null;
  });
  const [preview, setPreview] = useState<Attachment | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<Set<string>>(() => new Set(messages ? [messages[messages.length - 1].id] : []));
  const [reply, setReply] = useState<ReplyMode | null>(() => (loadDraft(summary.threadId)?.mode as ReplyMode) ?? null);
  const notes = useNotes(summary.key);
  const myNotes = useMyNotes();
  const mine = myNotes.filter((n) => n.key === summary.key);
  const [noteTab, setNoteTab] = useState<'mine' | 'team'>('mine');
  // Notes written before the list icon existed: bring the thread's count up to date.
  useEffect(() => {
    if (notes.length > (triage?.noteCount ?? 0)) updateTriage(summary.key, summary.subject, { noteCount: notes.length });
  }, [notes.length, triage?.noteCount, summary.key, summary.subject]);
  const [note, setNote] = useState('');
  const [notesOpen, setNotesOpen] = useState(false);
  const openNotes = () => {
    setNotesOpen(true);
    setTimeout(() => notesRef.current?.focus(), 0);
  };

  const load = () =>
    getThread(summary.threadId)
      .then((m) => {
        setMessages(m);
        withInlineImages(m).then(setMessages).catch(() => {});
        setOpen(new Set([m[m.length - 1].id]));
        markRead(m.filter((x) => x.unread).map((x) => x.id), summary.threadId).catch(() => {});
      })
      .catch((e) => setError(String(e)));
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    // Reload when a new message lands in this thread during auto-sync.
  }, [summary.threadId, summary.count]);
  const notesRef = useRef<HTMLInputElement>(null);

  const set = (patch: Partial<Triage>) => updateTriage(summary.key, summary.subject, patch);
  useEffect(() => {
    onComposing(reply !== null);
    return () => onComposing(false);
  }, [reply, onComposing]);
  const replying = others.filter((o) => o.composing);
  // Done also archives the thread in your own Gmail; Reopen moves it back to your inbox.
  const toggleDone = () => {
    const done = !triage?.done;
    set({ done });
    setArchived(summary.threadId, done).catch((e) => setError(String(e)));
  };

  // Keyboard shortcuts from the inbox.
  useEffect(() => {
    const on = (e: Event) => {
      const a = (e as CustomEvent<string>).detail;
      if (a === 'reply' || a === 'replyAll' || a === 'forward') setReply(a);
      if (a === 'done') toggleDone();
      if (a === 'flag') set({ flagged: !triage?.flagged });
      if (a === 'assignMe') set({ assignee: me });
      if (a === 'note') openNotes();
    };
    window.addEventListener('thread-action', on);
    return () => window.removeEventListener('thread-action', on);
  });
  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <section className="thread">
      <div className="thread-head">
        <h2>{summary.subject}</h2>
        <div className="actions">
          <div className="group">
            <button className="primary" onClick={() => setReply('replyAll')}>↩ Reply all</button>
            <button onClick={() => setReply('reply')}>Reply</button>
            <button onClick={() => setReply('forward')}>Forward</button>
          </div>
          <div className="group triage-group">
            <select
              className={`assignee ${triage?.assignee ? 'set' : ''}`}
              value={triage?.assignee ?? ''}
              onChange={(e) => set({ assignee: e.target.value || null })}
              title="Assigned to"
            >
              <option value="">👤 Unassigned</option>
              {TEAM.map((t) => (
                <option key={t.email} value={t.email}>
                  👤 {t.email === me ? `${t.name} (me)` : t.name}
                </option>
              ))}
            </select>
            <button
              className={`icon-btn star ${summary.starred ? 'on' : ''}`}
              title={summary.starred ? 'Unstar' : 'Star (just for me, stays on top)'}
              onClick={onStar}
            >
              {summary.starred ? '★' : '☆'}
            </button>
            <button
              className={`icon-btn ${triage?.flagged ? 'on flagged' : ''}`}
              title={triage?.flagged ? 'Unflag' : 'Flag for help'}
              onClick={() => set({ flagged: !triage?.flagged })}
            >
              ⚑
            </button>
            <button className="icon-btn" title="Team notes" onClick={() => openNotes()}>
              <NoteIcon />
            </button>
            <button className="icon-btn" title="Mark unread" onClick={onMarkUnread}>✉</button>
            <button className={triage?.done ? 'on' : 'done-btn'} onClick={toggleDone}>
              {triage?.done ? 'Reopen' : '✓ Done'}
            </button>
          </div>
        </div>
        {messages && (
          <div className="chain">
            <select
              className="cat-select"
              value={categoryOf(summary, triage)}
              onChange={(e) => set({ category: e.target.value })}
              title="Smart folder"
            >
              {CATEGORIES.map((c) => (
                <option key={c.name}>{c.name}</option>
              ))}
            </select>
            <span className="muted small">
              {messages.length} message{messages.length > 1 ? 's' : ''}
            </span>
          </div>
        )}
        {others.length > 0 && (
          <div className={`presence-bar ${replying.length ? 'hot' : ''}`}>
            {replying.length
              ? `✍ ${replying.map((o) => teammateName(o.email)).join(', ')} is writing a reply to this right now. Check with them before you send.`
              : `👀 ${others.map((o) => teammateName(o.email)).join(', ')} is looking at this email`}
          </div>
        )}
        {triage?.updatedBy && (
          <div className="muted small">
            Last change by {teammateName(triage.updatedBy)}
            {triage.updatedAt && ` · ${formatDate(triage.updatedAt.toMillis())}`}
          </div>
        )}
      </div>

      <div className="thread-body">
        {error && <div className="error">{error}</div>}
        {!messages && !error && <div className="muted">Loading…</div>}
        {(notes.length > 0 || mine.length > 0 || notesOpen) && <div className={`notes ${notesOpen ? 'open' : ''}`}>
          <button className="notes-toggle" onClick={() => setNotesOpen(!notesOpen)}>
            <NoteIcon /> Notes
            {mine.length > 0 && <span className="muted small"> · {mine.length} personal</span>}
            {notes.length > 0 && <span className="muted small"> · {notes.length} team</span>}
            <span className="spacer" />
            {notesOpen ? '▴' : '▾'}
          </button>
          {notesOpen && (
          <>
          <div className="note-tabs">
            <button className={noteTab === 'mine' ? 'active' : ''} onClick={() => setNoteTab('mine')}>Personal{mine.length ? ` (${mine.length})` : ''}</button>
            <button className={noteTab === 'team' ? 'active' : ''} onClick={() => setNoteTab('team')}>Team{notes.length ? ` (${notes.length})` : ''}</button>
            <span className="muted small">{noteTab === 'mine' ? 'Only you can see these' : 'Visible to the team, never emailed'}</span>
          </div>
          {(noteTab === 'mine' ? mine : notes).map((n) => (
            <div key={n.id} className="note">
              {noteTab === 'team' && <strong>{teammateName(n.author)}</strong>}
              <span className="muted small"> {n.createdAt && formatDate(n.createdAt.toMillis())}</span>
              <div>{n.text}</div>
            </div>
          ))}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!note.trim()) return;
              (noteTab === 'mine' ? addMyNote : addNote)(summary.key, note.trim());
              setNote('');
            }}
          >
            <input
              ref={notesRef}
              placeholder={noteTab === 'mine' ? 'Add a note just for you…' : 'Add a note for the team…'}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </form>
          </>
          )}
        </div>}
        {reply && messages && (
          <Composer
            key={reply}
            mode={reply}
            draftId={summary.threadId}
            messages={messages}
            subject={summary.subject}
            me={me}
            onClose={() => setReply(null)}
            othersReplying={replying.map((o) => teammateName(o.email))}
            onSent={() => {
              setReply(null);
              load();
            }}
          />
        )}

        {messages?.slice().reverse().map((m) => (
          <article key={m.id} className="message">
            <header onClick={() => toggle(m.id)}>
              <strong>{displayName(m.from)}</strong>
              {files(m).length > 0 && (
                <span
                  className="clip"
                  title="Jump to attachments"
                  onClick={(e) => {
                    e.stopPropagation();
                    (e.currentTarget.closest('.message')?.querySelector('.attach-list') as HTMLElement | null)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  }}
                >
                  <Clip /> {files(m).length}
                </span>
              )}
              <span className="date">{formatDate(m.date)}</span>
              <button
                className="icon-btn pdf-btn"
                title="Download this email as PDF"
                onClick={(e) => {
                  e.stopPropagation();
                  saveAsPdf(m);
                }}
              >
                ⤓ PDF
              </button>
            </header>
            <div className="recips">
              <div><b>To:</b> {m.to}</div>
              {m.cc && <div><b>Cc:</b> {m.cc}</div>}
              {m.bcc && <div><b>Bcc:</b> {m.bcc}</div>}
            </div>
            {open.has(m.id) ? (
              <MailBody html={m.html ?? ''} />
            ) : (
              <div className="snippet" onClick={() => toggle(m.id)}>{m.snippet}</div>
            )}
            {files(m).length > 0 && (
              <div className="attach-list">
                {files(m).map((a) => (
                  <span key={a.attachmentId} className="attach">
                    <button onClick={() => (canPreview(a) ? setPreview(a) : downloadAttachment(a))} title={canPreview(a) ? 'Preview' : 'Download'}>
                      <Clip /> {a.name} <span className="muted">({kb(a.size)})</span>
                    </button>
                    <button onClick={() => downloadAttachment(a)} title="Save">⤓</button>
                  </span>
                ))}
              </div>
            )}
          </article>
        ))}

      </div>
      {preview && <AttachmentPreview a={preview} onClose={() => setPreview(null)} />}
    </section>
  );
}

// Real attachments (not images pasted into the body, which show inside the email).
const files = (m: Message) => m.attachments.filter((a) => !(a.contentId && m.html?.includes(`cid:${a.contentId}`)));

// Save one email as PDF: print just that message (with its header) and pick "Save as PDF".
// Free and local: uses the browser's own print-to-PDF.
function saveAsPdf(m: Message) {
  const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  const row = (k: string, v?: string) => (v ? `<div><b>${k}:</b> ${esc(v)}</div>` : '');
  const title = `${m.subject || 'Email'} - ${new Date(m.date).toLocaleDateString()}`.replace(/[\\/:*?"<>|]/g, '-');
  const doc = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>body{font:13px Arial,sans-serif;margin:24px;color:#202124}.h{border-bottom:1px solid #ccc;padding-bottom:10px;margin-bottom:16px}
.h h2{margin:0 0 8px;font-size:18px}img{max-width:100%}</style></head><body>
<div class="h"><h2>${esc(m.subject || '(no subject)')}</h2>${row('From', m.from)}${row('To', m.to)}${row('Cc', m.cc)}${row('Date', new Date(m.date).toLocaleString())}</div>
${m.html || esc(m.snippet)}</body></html>`;
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(f);
  const w = f.contentWindow!;
  w.document.open();
  w.document.write(doc);
  w.document.close();
  const go = () => {
    const prev = document.title;
    document.title = title; // Chrome suggests the top page's title as the file name
    w.focus();
    w.print();
    document.title = prev;
    setTimeout(() => f.remove(), 1000);
  };
  // Give images a moment to load before printing.
  setTimeout(go, 400);
}

// Email HTML is rendered in a sandboxed iframe: no scripts, links open in a new tab.
function MailBody({ html }: { html: string }) {
  const [height, setHeight] = useState(100);
  const [zoom, setZoom] = useState<string | null>(null);
  const doc = `<base target="_blank"><style>body{font-family:system-ui,sans-serif;font-size:14px;margin:0;word-wrap:break-word}img{max-width:100%}</style>${html}`;
  return (
    <>
    {zoom && (
      <div className="lightbox" onClick={() => setZoom(null)} title="Click to close">
        <img src={zoom} alt="" />
      </div>
    )}
    <iframe
      className="mail"
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      srcDoc={doc}
      style={{ height }}
      onLoad={(e) => {
        const frame = e.currentTarget;
        const d = frame.contentDocument;
        const fit = () => d?.body && setHeight(d.body.scrollHeight + 16);
        // Hide the quoted earlier emails behind "•••" (like Gmail), so this message's
        // own text and its attachments sit together.
        const q = d?.querySelector('.gmail_quote, blockquote[type="cite"], #divRplyFwdMsg, #appendonsend, .yahoo_quoted, #mail-editor-reference-message-container');
        if (d && q && q.parentElement && (q.textContent ?? '').trim().length > 0 && !d.getElementById('quote-toggle')) {
          const hidden: HTMLElement[] = [];
          for (let n: Element | null = q; n; n = n.nextElementSibling) hidden.push(n as HTMLElement);
          hidden.forEach((n) => (n.style.display = 'none'));
          const btn = d.createElement('button');
          btn.id = 'quote-toggle';
          btn.textContent = '•••';
          btn.title = 'Show trimmed content';
          btn.setAttribute('style', 'border:1px solid #ddd;background:#f1f3f4;border-radius:8px;padding:0 8px;font-size:12px;line-height:16px;cursor:pointer;margin:6px 0;color:#444');
          btn.onclick = () => {
            const show = hidden[0].style.display === 'none';
            hidden.forEach((n) => (n.style.display = show ? '' : 'none'));
            fit();
          };
          q.parentElement.insertBefore(btn, q);
        }
        fit();
        if (d) trackSelection(d);
        // Click an image (that isn't a link) to see it full size.
        d?.querySelectorAll('img').forEach((img) => {
          if (img.closest('a') || img.naturalWidth < 40) return;
          img.style.cursor = 'zoom-in';
          img.addEventListener('click', () => setZoom(img.src));
        });
      }}
    />
    </>
  );
}
