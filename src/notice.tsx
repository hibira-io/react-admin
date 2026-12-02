import { useContext } from 'react';
import { CloseNotificationContext } from 'ra-core';

export interface RecordUpdatedNoticeProps {
  message: string;
  action: string;
  onReload: () => void;
}

/** The notification shown when someone else saved the record you are editing. */
export function RecordUpdatedNotice({ message, action, onReload }: RecordUpdatedNoticeProps) {
  const close = useContext(CloseNotificationContext);
  return (
    <div
      role="alert"
      className="HibiraLiveNotice"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 16,
        padding: '8px 8px 8px 16px',
        borderRadius: 4,
        background: '#ed6c02',
        color: '#fff',
        fontSize: 14,
        lineHeight: 1.43,
        boxShadow: '0 3px 5px -1px rgba(0,0,0,.2), 0 6px 10px 0 rgba(0,0,0,.14), 0 1px 18px 0 rgba(0,0,0,.12)',
      }}
    >
      <span>{message}</span>
      <button
        type="button"
        onClick={() => {
          onReload();
          close?.();
        }}
        style={{
          font: 'inherit',
          fontWeight: 600,
          color: 'inherit',
          background: 'rgba(255,255,255,.16)',
          border: 0,
          borderRadius: 4,
          padding: '6px 12px',
          cursor: 'pointer',
          textTransform: 'uppercase',
          letterSpacing: '.02857em',
        }}
      >
        {action}
      </button>
    </div>
  );
}
