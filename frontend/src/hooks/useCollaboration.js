import { useCallback, useEffect, useRef, useState } from 'react';
import * as Y from 'yjs';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { COLLAB_URL } from '../services/api';

/**
 * Connects a Y.Doc to the document's Hocuspocus room ("document-<id>").
 * The provider authenticates with the user's JWT, reconnects automatically with backoff after
 * network drops, and re-syncs any offline edits (Yjs merges them without conflicts).
 */
export function useCollaboration(documentId, token) {
  const [collab, setCollab] = useState(null);
  const [status, setStatus] = useState('connecting');
  const [synced, setSynced] = useState(false);
  const [unsynced, setUnsynced] = useState(0);
  const [readOnly, setReadOnly] = useState(false);
  const [authError, setAuthError] = useState(null);
  const [peers, setPeers] = useState([]);
  const listeners = useRef(new Set());

  useEffect(() => {
    if (!documentId || !token) return undefined;
    const doc = new Y.Doc();
    setStatus('connecting');
    setSynced(false);
    setAuthError(null);

    const provider = new HocuspocusProvider({
      url: COLLAB_URL,
      name: `document-${documentId}`,
      document: doc,
      token,
      onStatus: ({ status: s }) => setStatus(s),
      onSynced: ({ state }) => setSynced(state),
      onUnsyncedChanges: ({ number }) => setUnsynced(number),
      onAuthenticated: ({ scope }) => {
        setAuthError(null);
        setReadOnly(scope === 'readonly');
      },
      onAuthenticationFailed: ({ reason }) => setAuthError(reason || 'Access denied'),
      onAwarenessChange: ({ states }) => {
        const seen = new Map();
        for (const s of states) {
          if (!s.user?.name) continue;
          const key = s.user.id || s.clientId;
          // One avatar per user even if they have several tabs open.
          if (!seen.has(key)) seen.set(key, { key, clientId: s.clientId, ...s.user, self: s.clientId === doc.clientID });
        }
        // Awareness can change while the editor is being created (during render); defer the update.
        const next = [...seen.values()];
        queueMicrotask(() => setPeers(next));
      },
      onStateless: ({ payload }) => {
        let msg;
        try {
          msg = JSON.parse(payload);
        } catch {
          return;
        }
        listeners.current.forEach((fn) => fn(msg));
      },
    });

    setCollab({ doc, provider });
    return () => {
      provider.destroy();
      doc.destroy();
      setCollab(null);
      setPeers([]);
    };
  }, [documentId, token]);

  /** Subscribe to server push messages (e.g. AI proposal updates). Returns an unsubscribe fn. */
  const onMessage = useCallback((fn) => {
    listeners.current.add(fn);
    return () => listeners.current.delete(fn);
  }, []);

  return { ...collab, status, synced, unsynced, readOnly, authError, peers, onMessage };
}
