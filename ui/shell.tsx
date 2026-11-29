import React, { useEffect, useState } from 'react';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { Mark, Wordmark } from './kit';

/**
 * The application shell.
 *
 * - 900px and up: a full-height left sidebar that folds into an icon rail.
 * - Below 900px: the sidebar is not rendered; a bottom tab bar takes over in the console, and the
 *   landing page uses a left drawer.
 */

export const PHONE_QUERY = '(max-width: 899px)';

export function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setMatches(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return matches;
}

export type IconType = React.ComponentType<{ className?: string }>;

export interface NavItem {
  id: string;
  label: string;
  /** One short word for the phone tab bar. */
  short: string;
  icon: IconType;
  /** Things waiting on a person (amber). */
  waiting?: number;
  /** Things that went wrong or were stopped (red). */
  alarm?: number;
}

export interface NavGroup {
  label: string;
  ids: string[];
}

const STORAGE_KEY = 'flagr.sidebar';

interface SidebarProps {
  items: NavItem[];
  groups: NavGroup[];
  active: string;
  onSelect: (id: string) => void;
  onHome?: () => void;
  footer: (collapsed: boolean) => React.ReactNode;
}

export const Sidebar: React.FC<SidebarProps> = ({ items, groups, active, onSelect, onHome, footer }) => {
  const [userCollapsed, setUserCollapsed] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) === 'collapsed';
    } catch {
      return false;
    }
  });
  const wide = useMedia('(min-width: 1100px)');
  const collapsed = userCollapsed || !wide;

  const toggle = () =>
    setUserCollapsed((current) => {
      try {
        localStorage.setItem(STORAGE_KEY, current ? 'open' : 'collapsed');
      } catch {
        // The choice still holds for this page.
      }
      return !current;
    });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '[' || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable)) return;
      toggle();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <aside
      aria-label="Console navigation"
      className="app-sidebar sticky top-0 z-40 flex h-screen shrink-0 flex-col border-r border-rule bg-surface"
      style={{ width: collapsed ? 68 : 256 }}
    >
      <div
        className={`flex border-b border-rule ${
          collapsed ? 'flex-col items-center gap-2 py-3' : 'h-14 items-center justify-between pl-5 pr-3'
        }`}
      >
        <button type="button" onClick={onHome} aria-label="Flagr overview" className="shrink-0">
          {collapsed ? <Mark className="h-7 w-7" /> : <Wordmark />}
        </button>
        {wide && (
          <button
            type="button"
            onClick={toggle}
            aria-label={collapsed ? 'Expand the sidebar' : 'Collapse the sidebar'}
            title={`${collapsed ? 'Expand' : 'Collapse'}  [`}
            className="flex h-8 w-8 items-center justify-center rounded-sm text-ink-3 hover:bg-ink/5 hover:text-ink"
          >
            {collapsed ? <PanelLeftOpen className="h-[18px] w-[18px]" /> : <PanelLeftClose className="h-[18px] w-[18px]" />}
          </button>
        )}
      </div>

      <nav className="scroll-thin flex-1 overflow-y-auto overflow-x-hidden py-3">
        {groups.map((group) => {
          const groupItems = items.filter((i) => group.ids.includes(i.id));
          if (!groupItems.length) return null;
          return (
            <div key={group.label || 'top'} className="mb-2">
              {group.label &&
                (collapsed ? (
                  <div className="mx-auto my-2.5 w-5 border-t border-rule" />
                ) : (
                  <p className="label flex items-center gap-2 px-5 pb-1.5 pt-2">
                    {group.label}
                    <span className="h-px flex-1 bg-rule" />
                  </p>
                ))}
              <ul className="space-y-0.5 px-2">
                {groupItems.map((item) => {
                  const isActive = item.id === active;
                  const Icon = item.icon;
                  const note = item.alarm ? `${item.alarm} stopped` : item.waiting ? `${item.waiting} waiting` : '';
                  return (
                    <li key={item.id} className="group relative">
                      <button
                        type="button"
                        onClick={() => onSelect(item.id)}
                        aria-current={isActive ? 'page' : undefined}
                        className={`relative flex w-full items-center gap-3 rounded-sm text-sm ${
                          collapsed ? 'h-11 justify-center' : 'px-3 py-2.5'
                        } ${isActive ? 'bg-ink/[0.06] font-medium text-ink' : 'text-ink-2 hover:bg-ink/[0.04] hover:text-ink'}`}
                      >
                        {isActive && <span aria-hidden="true" className="absolute inset-y-1.5 left-0 w-[3px] bg-accent" />}
                        <span className="relative">
                          <Icon className="h-5 w-5" />
                          {collapsed && !!item.alarm && (
                            <span className="absolute -right-1.5 -top-1 h-2.5 w-2.5 animate-pulse rounded-full bg-stop" />
                          )}
                          {collapsed && !item.alarm && !!item.waiting && (
                            <span className="absolute -right-1.5 -top-1 h-2 w-2 rounded-full bg-hold" />
                          )}
                        </span>
                        {!collapsed && <span className="flex-1 truncate text-left">{item.label}</span>}
                        {!collapsed && !!item.alarm && (
                          <span className="num rounded-full bg-stop/15 px-1.5 text-2xs text-stop">{item.alarm}</span>
                        )}
                        {!collapsed && !!item.waiting && (
                          <span className="num rounded-full bg-hold/15 px-1.5 text-2xs text-hold">{item.waiting}</span>
                        )}
                      </button>
                      {collapsed && (
                        <span className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 -translate-y-1/2 whitespace-nowrap bg-ink px-2.5 py-1.5 text-xs text-paper opacity-0 transition-opacity group-hover:opacity-100">
                          {item.label}
                          {note ? ` · ${note}` : ''}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      <div className="border-t border-rule">{footer(collapsed)}</div>
    </aside>
  );
};

/** Phone navigation for the console: a fixed bar of up to five destinations. */
export const BottomNav: React.FC<{ items: NavItem[]; active: string; onSelect: (id: string) => void }> = ({
  items,
  active,
  onSelect,
}) => (
  <nav
    aria-label="Console sections"
    className="fixed inset-x-0 bottom-0 z-[45] grid border-t border-rule bg-surface/95 backdrop-blur"
    style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))`, paddingBottom: 'env(safe-area-inset-bottom)' }}
  >
    {items.map((item) => {
      const isActive = item.id === active;
      const Icon = item.icon;
      const count = item.alarm || item.waiting;
      return (
        <button
          key={item.id}
          type="button"
          onClick={() => onSelect(item.id)}
          aria-current={isActive ? 'page' : undefined}
          className={`relative flex flex-col items-center gap-1 px-1 pb-2 pt-2.5 active:bg-ink/5 ${
            isActive ? 'text-ink' : 'text-ink-3'
          }`}
        >
          {isActive && <span aria-hidden="true" className="absolute inset-x-[24%] top-0 h-[3px] bg-accent" />}
          <span className="relative">
            <Icon className="h-6 w-6" />
            {!!count && (
              <span
                className={`num absolute -right-3 -top-1.5 min-w-[18px] rounded-full px-1 text-center text-[10px] font-semibold leading-[18px] text-white ${
                  item.alarm ? 'bg-stop' : 'bg-hold'
                }`}
              >
                {count}
              </span>
            )}
          </span>
          <span className={`font-mono text-[10px] uppercase tracking-wider ${isActive ? 'font-semibold' : ''}`}>{item.short}</span>
        </button>
      );
    })}
  </nav>
);

/** Burger button that turns into a cross while its drawer is open. */
export const Burger: React.FC<{ open: boolean; onClick: () => void; controls: string }> = ({ open, onClick, controls }) => (
  <button
    type="button"
    onClick={onClick}
    aria-expanded={open}
    aria-controls={controls}
    aria-label={open ? 'Close the menu' : 'Open the menu'}
    className="flex h-10 w-10 flex-col items-center justify-center gap-[5px] rounded-sm border border-rule text-ink"
  >
    <span className={`h-[1.5px] w-4 bg-current transition-transform ${open ? 'translate-y-[6.5px] rotate-45' : ''}`} />
    <span className={`h-[1.5px] w-4 bg-current transition-opacity ${open ? 'opacity-0' : ''}`} />
    <span className={`h-[1.5px] w-4 bg-current transition-transform ${open ? '-translate-y-[6.5px] -rotate-45' : ''}`} />
  </button>
);

/** A left drawer with a backdrop. Closes on the backdrop, the Close button and Escape. */
export const Drawer: React.FC<{ id: string; open: boolean; onClose: () => void; title: string; children: React.ReactNode }> = ({
  id,
  open,
  onClose,
  title,
  children,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <>
      <button
        type="button"
        aria-label="Close the menu"
        tabIndex={open ? 0 : -1}
        onClick={onClose}
        className={`fixed inset-0 z-[55] bg-black/45 transition-opacity ${open ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
      />
      <div
        id={id}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        aria-hidden={!open}
        className={`fixed inset-y-0 left-0 z-[60] flex w-[min(88vw,320px)] flex-col border-r border-rule bg-surface transition-transform duration-200 ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
        style={{ height: '100dvh', paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className="flex h-14 items-center justify-between border-b border-rule pl-5 pr-3">
          <Wordmark />
          <button type="button" onClick={onClose} tabIndex={open ? 0 : -1} className="h-10 px-3 text-sm text-ink-2 hover:text-ink">
            Close
          </button>
        </div>
        <div className="flex flex-1 flex-col overflow-y-auto">{children}</div>
      </div>
    </>
  );
};

/**
 * A centred dialog in the console's own style, for the two moments Flagr needs an answer from a
 * person: the operator token and a new round. Closes on Escape and on the backdrop.
 */
export const Dialog: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  label?: string;
  children: React.ReactNode;
}> = ({ open, onClose, title, label, children }) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
      <button type="button" aria-label="Close" tabIndex={-1} onClick={onClose} className="absolute inset-0 bg-black/55 backdrop-blur-[2px]" />
      <div role="dialog" aria-modal="true" aria-label={title} className="relative w-full max-w-md border border-ink bg-surface shadow-2xl">
        <div className="border-b border-ink px-5 py-3.5">
          {label && <div className="label">{label}</div>}
          <h2 className="display-tight mt-0.5 text-lg">{title}</h2>
        </div>
        <div className="px-5 py-4">{children}</div>
      </div>
    </div>
  );
};

