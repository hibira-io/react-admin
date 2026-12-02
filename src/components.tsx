import type { CSSProperties, ReactNode } from 'react';
import type { Identifier } from 'ra-core';
import { useLiveTranslate } from './i18n.js';
import {
  useLiveRecord,
  useLiveRefresh,
  useNewRecordsCount,
  useRecordLock,
  useRecordViewers,
  type UseLiveRecordOptions,
  type UseLiveRefreshOptions,
  type Viewer,
} from './hooks.js';

/** Refetches the current resource's data when someone else changes it. Renders nothing. */
export function LiveRefresh(props: UseLiveRefreshOptions) {
  useLiveRefresh(props);
  return null;
}

/** Keeps the current record fresh and warns about changes made by others. Renders nothing. */
export function LiveRecord(props: UseLiveRecordOptions) {
  useLiveRecord(props);
  return null;
}

const COLORS = ['#4f46e5', '#0891b2', '#059669', '#d97706', '#db2777', '#7c3aed', '#dc2626', '#2563eb'];

function colorFor(id: string) {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return COLORS[Math.abs(hash) % COLORS.length];
}

function initials(viewer: Viewer) {
  const name = (viewer.fullName ?? viewer.id).trim();
  const parts = name.split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : name.slice(0, 2);
  return letters.toUpperCase();
}

export interface ViewerAvatarProps {
  viewer: Viewer;
  size?: number;
  style?: CSSProperties;
}

export function ViewerAvatar({ viewer, size = 28, style }: ViewerAvatarProps) {
  const label = viewer.fullName ?? viewer.id;
  const base: CSSProperties = {
    width: size,
    height: size,
    borderRadius: '50%',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: Math.round(size * 0.4),
    fontWeight: 600,
    color: '#fff',
    background: colorFor(viewer.id),
    boxShadow: '0 0 0 2px var(--hibira-viewer-ring, #fff)',
    overflow: 'hidden',
    flex: 'none',
    ...style,
  };
  return (
    <span className="HibiraViewerAvatar" title={label} aria-label={label} role="img" style={base}>
      {viewer.avatar ? (
        <img src={viewer.avatar} alt="" width={size} height={size} style={{ objectFit: 'cover' }} />
      ) : (
        initials(viewer)
      )}
    </span>
  );
}

export interface RecordViewersProps {
  resource?: string;
  id?: Identifier;
  /** Avatars shown before "+N". Default 4. */
  max?: number;
  size?: number;
  /** Shown before the avatars. Default "Also here". Pass false to hide. */
  label?: ReactNode | false;
  className?: string;
  style?: CSSProperties;
}

/** Avatars of everyone else who has this record open. Renders nothing when you are alone. */
export function RecordViewers({ resource, id, max = 4, size = 28, label, className, style }: RecordViewersProps) {
  const translate = useLiveTranslate();
  const { viewers } = useRecordViewers({ resource, id });
  if (viewers.length === 0) return null;
  const shown = viewers.slice(0, max);
  const hidden = viewers.length - shown.length;
  const names = viewers.map((viewer) => viewer.fullName ?? viewer.id).join(', ');
  return (
    <div
      className={['HibiraRecordViewers', className].filter(Boolean).join(' ')}
      aria-live="polite"
      title={names}
      style={{ display: 'inline-flex', alignItems: 'center', gap: 8, ...style }}
    >
      {label !== false && (
        <span style={{ fontSize: 13, opacity: 0.75 }}>{label ?? translate('hibira.live.also_here', 'Also here')}</span>
      )}
      <span style={{ display: 'inline-flex' }}>
        {shown.map((viewer, index) => (
          <ViewerAvatar key={viewer.id} viewer={viewer} size={size} style={{ marginLeft: index === 0 ? 0 : -4 }} />
        ))}
        {hidden > 0 && (
          <ViewerAvatar
            viewer={{ id: '+', fullName: `+${hidden}`, info: {} }}
            size={size}
            style={{ marginLeft: -4, background: '#6b7280' }}
          />
        )}
      </span>
    </div>
  );
}

export interface RecordLockGuardProps {
  resource?: string;
  id?: Identifier;
  children: ReactNode;
  /** Replaces the default notice. Receives the name of whoever holds the lock. */
  notice?: (name: string) => ReactNode;
  className?: string;
  style?: CSSProperties;
}

/**
 * Wrap an edit form: while someone else is editing the record, the form is
 * read-only (a disabled <fieldset>) and a notice says who has it. The form
 * unlocks by itself when they leave.
 */
export function RecordLockGuard({ resource, id, children, notice, className, style }: RecordLockGuardProps) {
  const translate = useLiveTranslate();
  const { isLocked, lockedBy } = useRecordLock({ resource, id });
  const name = lockedBy?.fullName ?? lockedBy?.id ?? '';
  return (
    <div className={['HibiraRecordLockGuard', className].filter(Boolean).join(' ')} style={style}>
      {isLocked &&
        (notice ? (
          notice(name)
        ) : (
          <div
            role="status"
            className="HibiraRecordLockNotice"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '10px 14px',
              margin: '0 0 12px',
              borderRadius: 6,
              background: 'rgba(217, 119, 6, 0.12)',
              color: 'inherit',
              fontSize: 14,
            }}
          >
            {lockedBy && <ViewerAvatar viewer={lockedBy} size={24} />}
            <span>
              {translate('hibira.live.locked_by', '%{name} is editing this record. You can edit it once they leave.', { name })}
            </span>
          </div>
        ))}
      <fieldset
        disabled={isLocked}
        aria-disabled={isLocked}
        style={{ border: 0, padding: 0, margin: 0, minWidth: 0, opacity: isLocked ? 0.6 : 1 }}
      >
        {children}
      </fieldset>
    </div>
  );
}

export interface NewRecordsBadgeProps {
  resource: string;
  className?: string;
  style?: CSSProperties;
}

/** A count of records others created since you last looked at the list, for a menu item. */
export function NewRecordsBadge({ resource, className, style }: NewRecordsBadgeProps) {
  const { count } = useNewRecordsCount({ resource });
  if (count === 0) return null;
  return (
    <span
      className={['HibiraNewRecordsBadge', className].filter(Boolean).join(' ')}
      aria-label={`${count} new`}
      style={{
        minWidth: 20,
        height: 20,
        padding: '0 6px',
        borderRadius: 10,
        background: '#dc2626',
        color: '#fff',
        fontSize: 12,
        fontWeight: 600,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        marginLeft: 'auto',
        ...style,
      }}
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}
