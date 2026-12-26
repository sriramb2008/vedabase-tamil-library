import { useMemo } from 'react';
import { decorateScriptureHtml } from '../lib/scripture';

interface ScriptureViewProps {
  html: string;
  className?: string;
}

/**
 * Renders the server-sanitised section HTML. The reader only adds presentation classes and
 * in-page link anchors (never text, headings, verse numbers or labels).
 */
export function ScriptureView({ html, className }: ScriptureViewProps) {
  const decorated = useMemo(() => decorateScriptureHtml(html), [html]);
  return <div className={className ? `scripture-body ${className}` : 'scripture-body'} dangerouslySetInnerHTML={{ __html: decorated }} />;
}
