import React from 'react';
import { Prec } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { CODE_INTELLIGENCE_TEXT_MAX, isCodeIntelligencePath, readCodeDefinitionResult, serviceProvides, type CodeDefinitionRequest } from '@openchamber/sdk';

import { toast } from '@/components/ui';
import { relativeImportAt } from '@/lib/codemirror/importLinks';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { getLanguageFromExtension } from '@/lib/toolHelpers';
import { isMacOS } from '@/lib/utils';
import { useUIStore } from '@/stores/useUIStore';

import { isGuestActive } from './capabilities';
import { isGuestInFolders } from './folders';
import { useGuestsStore } from './store';

type Context = { directory: string; panelRoot: string; source: string; provider: string; runtime: string; languageId: string };

const selectProvider = (directory: string, runtime: string) => {
  const catalog = useGuestsStore.getState();
  if (catalog.status !== 'ready' || catalog.runtimeKey !== runtime) return null;
  const providers = catalog.guests.filter((guest) =>
    isGuestActive(guest) && guest.service?.granted && !guest.enterpriseBlocked?.length
    && serviceProvides(guest.service, 'code-intelligence') && isGuestInFolders(guest, [directory]));
  return providers.length === 1 ? providers[0]?.id ?? null : null;
};

const contextFor = (directory: string, panelRoot: string, filePath: string | undefined): Context | null => {
  // The first slice is limited to the active checkout, not a draft space or satellite.
  if (!directory || directory !== panelRoot || nodeIdOfLocation(directory) !== null || !filePath) return null;
  const prefix = directory.endsWith('/') ? directory : directory + '/';
  const normalized = filePath.replace(/\\/g, '/');
  if (!normalized.startsWith(prefix)) return null;
  const source = normalized.slice(prefix.length);
  const languageId = getLanguageFromExtension(normalized);
  if (!isCodeIntelligencePath(source) || !languageId) return null;
  const runtime = getRuntimeKey();
  const provider = selectProvider(directory, runtime);
  return provider ? { directory, panelRoot, source, provider, runtime, languageId } : null;
};

export const useCodeIntelligence = (
  directory: string, panelRoot: string, filePath: string | undefined,
  editorViewRef: React.RefObject<EditorView | null>,
) => {
  // Subscribe to catalog updates; provider selection is rechecked at invocation and completion.
  const catalog = useGuestsStore((state) => state.guests);
  const status = useGuestsStore((state) => state.status);
  const runtime = useGuestsStore((state) => state.runtimeKey);
  const context = React.useMemo(() => contextFor(directory, panelRoot, filePath),
    [directory, panelRoot, filePath, catalog, status, runtime]);
  const current = React.useRef(context);
  current.current = context;
  const pending = React.useRef<AbortController | null>(null);
  const sequence = React.useRef(0);

  React.useEffect(() => () => { pending.current?.abort(); }, [context]);

  return React.useMemo(() => {
    if (!context) return [];
    const go = (view: EditorView, pos: number): boolean => {
      if (current.current !== context || selectProvider(context.directory, context.runtime) !== context.provider
        || getRuntimeKey() !== context.runtime || !view.state.wordAt(pos)) return false;
      const snapshot = view.state.doc;
      if (snapshot.length > CODE_INTELLIGENCE_TEXT_MAX) {
        toast.error('Code intelligence: file exceeds the prototype size limit.');
        return true;
      }
      pending.current?.abort();
      const controller = new AbortController();
      pending.current = controller;
      const line = snapshot.lineAt(pos);
      const request: CodeDefinitionRequest = {
        v: 1, method: 'definition', requestId: 'definition-' + Date.now() + '-' + (++sequence.current),
        document: { path: context.source, languageId: context.languageId, text: snapshot.toString() },
        position: { line: line.number - 1, character: pos - line.from },
      };
      const stillCurrent = () => !controller.signal.aborted && pending.current === controller
        && current.current === context && editorViewRef.current === view && view.state.doc === snapshot
        && getRuntimeKey() === context.runtime && selectProvider(context.directory, context.runtime) === context.provider;

      void (async () => {
        try {
          const response = await runtimeFetch('/api/guests/' + encodeURIComponent(context.provider) + '/code-intelligence/definition', {
            method: 'POST', query: { directory: context.directory }, directory: context.directory,
            headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request), signal: controller.signal,
          });
          if (!response.ok) throw new Error('Provider request failed (' + response.status + ').');
          const result = readCodeDefinitionResult(await response.json());
          if (!stillCurrent()) return;
          if (!result || result.requestId !== request.requestId) throw new Error('Invalid provider response.');
          if (!result.ok) throw new Error(result.error.message);
          if (result.data.locations.length !== 1) {
            toast.error(result.data.locations.length ? 'Multiple definitions; the prototype only opens a single target.' : 'No definition found.');
            return;
          }
          const target = result.data.locations[0];
          if (!target) return;
          const prefix = context.directory.endsWith('/') ? context.directory : context.directory + '/';
          const path = prefix + target.path;
          const { line: row, character } = target.range.start;
          useUIStore.getState().openContextFileAtLine(context.panelRoot, path, row + 1, character + 1);
        } catch (error) {
          if (stillCurrent()) toast.error(error instanceof Error ? error.message : 'Code intelligence request failed.');
        } finally {
          if (pending.current === controller) pending.current = null;
        }
      })();
      return true;
    };
    return Prec.high([
      EditorView.domEventHandlers({
        mousedown: (event, view) => {
          if (event.button !== 0 || event.altKey || event.shiftKey || !(isMacOS() ? event.metaKey : event.ctrlKey)) return false;
          const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
          if (pos === null || relativeImportAt(view.state, pos) || !go(view, pos)) return false;
          event.preventDefault();
          return true;
        },
      }),
      keymap.of([{ key: 'F12', run: (view) => go(view, view.state.selection.main.head) }]),
    ]);
  }, [context, editorViewRef]);
};
