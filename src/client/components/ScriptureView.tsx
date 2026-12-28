import { useMemo } from 'react';
import type { ReadingSection } from '../../shared/types';
import { decorateScriptureHtml, filterScriptureSections } from '../lib/scripture';

interface ScriptureViewProps {
  html: string;
  className?: string;
  /** Optional Advanced Reading View section filter; defaults to showing everything. */
  sections?: ReadingSection[];
}

/**
 * Renders the server-sanitised section HTML. The reader only adds presentation classes,
 * in-page link anchors and optionally hides unselected reading sections (never text,
 * headings, verse numbers or labels).
 */
export function ScriptureView({ html, className, sections }: ScriptureViewProps) {
  const decorated = useMemo(
    () => {
      const out = decorateScriptureHtml(html);
      return sections && sections.length < 4 ? filterScriptureSections(out, sections) : out;
    },
    [html, sections],
  );
  return <div className={className ? `scripture-body ${className}` : 'scripture-body'} dangerouslySetInnerHTML={{ __html: decorated }} />;
}
