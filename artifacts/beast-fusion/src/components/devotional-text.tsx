import type { Devotional } from '@/lib/devotionals-db';
import type { ReactNode } from 'react';
import './devotionals.css';

export function DevotionalText({ doc, afterText }: { doc: Pick<Devotional, 'title' | 'author' | 'body'>; afterText?: ReactNode }) {
  return <article className="devotional-reader" data-testid="devotional-reader">
    <header><p className="devotional-notice">Devotional reflection and study · Not the WEB Bible translation</p>
      <h2>{doc.title}</h2><p className="devotional-author">By {doc.author}</p></header>
    <div className="devotional-text" data-testid="devotional-body">{doc.body}</div>
    {afterText}
  </article>;
}
