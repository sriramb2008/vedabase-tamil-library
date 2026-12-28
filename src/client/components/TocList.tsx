import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { TocNode } from '../../shared/types';
import { readerHref } from '../lib/navigation';

const REDUNDANT_CHAPTER_LABEL = /^(அத்தியாயம்|Chapter)\s*([0-9\u0BE6-\u0BEF]+)$/i;
function parseChapterNum(label: string): number | null {
  const m = label.trim().match(REDUNDANT_CHAPTER_LABEL);
  if (!m) return null;
  const raw = m[2];
  if (/^[0-9]+$/.test(raw)) return parseInt(raw, 10);
  const tamil = '௦௧௨௩௪௫௬௭௮௯';
  let n = 0;
  for (const ch of raw) { const i = tamil.indexOf(ch); if (i < 0) return null; n = n * 10 + i; }
  return n;
}

type DisplayTocNode = TocNode & { chapterNumber?: number; children?: DisplayTocNode[] };

function normalizeKrishnaBookToc(nodes: TocNode[]): DisplayTocNode[] {
  let chapterSeq = 0;
  const walk = (items: TocNode[]): DisplayTocNode[] => items.map((node) => {
    const children = walk(node.children ?? []);
    // Collapse a single redundant chapter-number child (அத்தியாயம் N) under the real Tamil title.
    if (
      children.length === 1 &&
      !children[0].children?.length &&
      REDUNDANT_CHAPTER_LABEL.test(children[0].label.trim()) &&
      (node.sectionId || node.unitId)
    ) {
      const chapterNum = parseChapterNum(children[0].label);
      // Keep the first intro chapter (அத்தியாயம் 1 / அறிமுகம்) unnumbered; number actual chapters sequentially.
      const isIntroChapter = chapterNum === 1;
      const chapterNumber = isIntroChapter ? undefined : ++chapterSeq;
      return { ...node, chapterNumber, label: node.label.trim(), children: [] };
    }
    // Collapse a single child that points to the same section and adds no distinct navigation.
    if (
      children.length === 1 &&
      !children[0].children?.length &&
      node.sectionId &&
      children[0].sectionId === node.sectionId
    ) {
      return { ...node, children: [] };
    }
    return { ...node, children };
  });
  return walk(nodes);
}

const BHAGAVAD_GITA_BOOK_ID = 'bg-2';
const BG_CHAPTER_LABEL = /^அத்தியாயம்\s/;

function normalizeBhagavadGitaToc(nodes: TocNode[]): DisplayTocNode[] {
  let chapterSeq = 0;
  return nodes.map((node) => {
    const isChapter = BG_CHAPTER_LABEL.test(node.label.trim());
    if (!isChapter) return { ...node, children: node.children as DisplayTocNode[] };
    const chapterNumber = ++chapterSeq;
    return { ...node, chapterNumber, children: node.children as DisplayTocNode[] };
  });
}

function renderTocLabel(node: DisplayTocNode) {
  return (
    <>
      <span className="chapter-number">
        {typeof node.chapterNumber === 'number' ? `${node.chapterNumber}.` : ''}
      </span>
      <span className="chapter-title">{node.label}</span>
    </>
  );
}

interface TocListProps {
  toc: TocNode[];
  bookId: string;
  onNavigate?: () => void;
  ariaLabel?: string;
  /** Reading unit currently open, highlighted in the list (reader drawer). */
  activeUnitId?: string | null;
}

function hasActiveDescendant(node: DisplayTocNode, activeUnitId?: string | null): boolean {
  if (!activeUnitId) return false;
  if (node.unitId === activeUnitId) return true;
  return node.children.some((c) => hasActiveDescendant(c, activeUnitId));
}

function TocBranch({
  nodes,
  bookId,
  depth,
  onNavigate,
  activeUnitId,
}: {
  nodes: DisplayTocNode[];
  bookId: string;
  depth: number;
  onNavigate?: () => void;
  activeUnitId?: string | null;
}) {
  return (
    <ul className={depth === 0 ? 'toc-list' : 'toc-list toc-list--nested'}>
      {nodes.map((node) => (
        <TocItem
          key={node.id}
          node={node}
          bookId={bookId}
          depth={depth}
          onNavigate={onNavigate}
          activeUnitId={activeUnitId}
        />
      ))}
    </ul>
  );
}

function TocItem({
  node,
  bookId,
  depth,
  onNavigate,
  activeUnitId,
}: {
  node: DisplayTocNode;
  bookId: string;
  depth: number;
  onNavigate?: () => void;
  activeUnitId?: string | null;
}) {
  const target = readerHref(bookId, node);
  const active = Boolean(target && activeUnitId && node.unitId === activeUnitId);
  const hasChildren = node.children.length > 0;
  const [open, setOpen] = useState<boolean>(() => depth === 0 ? hasActiveDescendant(node, activeUnitId) : true);

  // For nodes with children: show a toggle + link. This lets users see chapters first,
  // then expand to view only that chapter's Padams/texts (real source structure).
  if (hasChildren) {
    const panelId = `toc-panel-${node.id}`;
    return (
      <li className={`toc-item toc-item--depth-${Math.min(depth, 3)}${open ? ' is-open' : ''}`}>
        <div className="toc-row">
          <button
            type="button"
            className="toc-toggle"
            aria-expanded={open}
            aria-controls={panelId}
            aria-label={open ? `${node.label} மறை` : `${node.label} காட்டு`}
            onClick={() => setOpen((v) => !v)}
          >
            <span className="toc-toggle__icon" aria-hidden="true">▸</span>
          </button>
          {target ? (
            <Link
              to={target}
              className={`${depth === 0 ? 'toc-link toc-link--top' : 'toc-link'}${typeof node.chapterNumber === 'number' ? ' toc-link--numbered' : ''}${active ? ' toc-link--active' : ''}`}
              onClick={onNavigate}
              aria-current={active ? 'page' : undefined}
            >
              {renderTocLabel(node)}
            </Link>
          ) : (
            <span className="toc-text toc-text--group">{renderTocLabel(node)}</span>
          )}
        </div>
        <div id={panelId} className={`toc-children${open ? ' is-open' : ''}`}>
          <div className="toc-children__inner" inert={!open}>
            <TocBranch
              nodes={node.children}
              bookId={bookId}
              depth={depth + 1}
              onNavigate={onNavigate}
              activeUnitId={activeUnitId}
            />
          </div>
        </div>
      </li>
    );
  }

  const linkClass = `${depth === 0 ? 'toc-link toc-link--top' : 'toc-link'}${typeof node.chapterNumber === 'number' ? ' toc-link--numbered' : ''}${active ? ' toc-link--active' : ''}`;
  return (
    <li className={`toc-item toc-item--depth-${Math.min(depth, 3)}`}>
      {target ? (
        <Link
          to={target}
          className={linkClass}
          onClick={onNavigate}
          aria-current={active ? 'page' : undefined}
        >
          {renderTocLabel(node)}
        </Link>
      ) : (
        <span className="toc-text">{renderTocLabel(node)}</span>
      )}
    </li>
  );
}

/**
 * Table of contents exactly as labelled in the source EPUB.
 * Chapters/sections with children are collapsible so users can see chapter names first,
 * then open a chapter to view only its actual Padams/texts (source order preserved).
 */
export function TocList({
  toc,
  bookId,
  onNavigate,
  ariaLabel = 'உள்ளடக்க அட்டவணை',
  activeUnitId,
}: TocListProps) {
  const displayToc: DisplayTocNode[] =
    bookId === 'sm-7'
      ? normalizeKrishnaBookToc(toc)
      : bookId === BHAGAVAD_GITA_BOOK_ID
        ? normalizeBhagavadGitaToc(toc)
        : (toc as DisplayTocNode[]);
  if (displayToc.length === 0) {
    return <p className="muted">இந்த நூலுக்கு உள்ளடக்க அட்டவணை எதுவும் மூல கோப்பில் இல்லை.</p>;
  }
  const flat = bookId === 'sm-7';
  return (
    <nav className={flat ? 'toc toc--flat' : 'toc'} aria-label={ariaLabel}>
      <TocBranch nodes={displayToc} bookId={bookId} depth={0} onNavigate={onNavigate} activeUnitId={activeUnitId} />
    </nav>
  );
}
