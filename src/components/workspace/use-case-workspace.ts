'use client';

import { download } from '@/lib/client/download';
import { workspaceFetch } from '@/lib/client/runtime';
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport, generateId } from 'ai';
import { recoverGeneration, rememberGeneration } from './generation-retry';
import { useCallback, useMemo, useRef, useState } from 'react';
import { maxRequirementLength } from '@/lib/agent/contracts';
import { answeredRequirement, conversationTranscript, recentMaterialSources, type ConversationMessage, type RetryRequest } from '@/lib/agent/conversation';
import type { Extensions } from '@/lib/agent/extensionContracts';
import { normalizeMindMap, readMindMap, toCsv } from '@/lib/agent/mindMap';
import type { ModelSettings } from '@/lib/agent/modelConfig';
import type { MindMapNode } from '@/lib/agent/types';
import type { SavedWorkspace } from '@/lib/workspaces/types';

type Pending = { retry: RetryRequest; extensions: Extensions; errors: string[] };
type Run = { interruption?: string; incomplete?: ConversationMessage; completed?: boolean; staleReply?: ConversationMessage; staleEdit?: boolean; startedAt: number; extensions: Extensions; atRevision: number; requirement: string; previous?: Pending; pending: Pending | null };

export function useCaseWorkspace(
  session: SavedWorkspace, settings: ModelSettings, extensions: Extensions,
  readEditor: () => MindMapNode | undefined, isEditorEditing: () => boolean,
) {
  const [mindMap, setMindMap] = useState(() => normalizeMindMap(session.mindMap));
  const [mode, setMode] = useState<'generate' | 'chat' | null>(null);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');
  const [retry, setRetry] = useState<Pending | null>(() => recoverGeneration(session));
  const [exporting, setExporting] = useState(false);
  const active = useRef<Run | null>(null);
  const mapRef = useRef(mindMap);
  const revision = useRef(0);

  const commitMap = useCallback((next: MindMapNode) => {
    const normalized = normalizeMindMap(next);
    if (JSON.stringify(normalized) === JSON.stringify(mapRef.current)) return;
    mapRef.current = normalized;
    revision.current++;
    setMindMap(normalized);
  }, []);
  const { cases } = useMemo(() => readMindMap(mindMap), [mindMap]);
  const priorities = { P0: 0, P1: 0, P2: 0, P3: 0 };
  for (const row of cases) priorities[row.priority]++;

  const transport = useMemo(() => new DefaultChatTransport<ConversationMessage>({
    api: '/api/test-case-agent/conversation',
    fetch: workspaceFetch,
    prepareSendMessagesRequest({ body, messages }) {
      return { body: { ...body, ...conversationTranscript(messages), materialSources: recentMaterialSources(messages) } };
    },
  }), []);

  const chat = useChat<ConversationMessage>({
    id: session.id,
    messages: session.messages,
    transport,
    onError(err) {
      let message = err.message;
      try { message = JSON.parse(message).error ?? message; } catch { /* Transport errors are plain text. */ }
      if (active.current) active.current.interruption = message.slice(0, 300);
      setError(message);
    },
    onFinish({ message, isAbort, isError, isDisconnect }) {
      const run = active.current;
      if (!run) return;
      if (run.staleEdit) run.staleReply = message;
      if (message.metadata?.execution || !(isAbort || isError || isDisconnect)) return;
      run.interruption ??= isAbort ? '已停止，当前脑图仍保留。' : '对话连接中断，请稍后重试。';
      run.incomplete = message;
    },
    onData(part) {
      const run = active.current;
      if (!run || part.type !== 'data-workspace') return;
      const event = part.data;
      switch (event.type) {
        case 'progress': setProgress(event.message); break;
        case 'warning': setWarning(event.message); break;
        case 'plan':
          run.pending = {
            retry: { requirement: run.requirement, plan: {
              modules: event.modules, sourceHash: event.sourceHash,
              failedIds: run.previous?.retry.plan?.failedIds ?? event.modules.map(({ id }) => id),
            } },
            extensions: run.extensions,
            errors: [],
          };
          if (!run.previous?.retry.plan) commitMap(event.mindMap);
          break;
        case 'module': {
          const current = mapRef.current;
          commitMap({ ...current, children: current.children.map((node) => node.data.uid === event.id && !node.children.length
            ? { ...event.mindMap, data: node.data } : node) });
          const plan = run.pending?.retry.plan;
          if (plan) plan.failedIds = plan.failedIds.filter((id) => id !== event.id);
          break;
        }
        case 'module-error': run.pending?.errors.push(event.message); break;
        case 'complete':
          run.completed = true;
          if (event.mindMap) commitMap(event.mindMap);
          break;
        case 'error': setError(event.message); break;
        case 'edit': {
          const current = readEditor();
          if (current) commitMap(current);
          if (isEditorEditing() || revision.current !== run.atRevision) {
            run.staleEdit = true;
            setError('等待回复期间脑图已编辑。本次建议未应用，请重新发送指令。');
          } else commitMap(event.mindMap);
          break;
        }
      }
    },
  });

  async function send(text: string, previous?: Pending, selectedNodeId?: string) {
    if (active.current || !text.trim()) return;
    const current = readEditor();
    if (current) commitMap(current);
    const generating = !!previous || !mapRef.current.children.length;
    const requirement = previous?.retry.requirement ?? (generating ? answeredRequirement(chat.messages.at(-1), text) : text);
    const run: Run = {
      startedAt: performance.now(),
      extensions: previous?.extensions ?? extensions,
      atRevision: revision.current,
      requirement,
      previous,
      pending: previous?.retry.plan ? { ...previous, retry: { ...previous.retry, plan: { ...previous.retry.plan } }, errors: [] } : null,
    };
    active.current = run;
    const messageId = generateId();
    if (generating && !previous?.retry.plan) {
      rememberGeneration(session.id, { messageId, requirement, extensions: run.extensions });
      if (!previous) setRetry(null);
    }
    setMode(generating ? 'generate' : 'chat');
    setProgress('');
    setError('');
    setWarning('');
    try {
      await chat.sendMessage({ id: messageId, role: 'user', parts: [{ type: 'text', text }] }, {
        body: { settings, extensions: run.extensions, currentMindMap: mapRef.current, selectedNodeId, retry: previous?.retry,
          ...(!previous && requirement !== text && { answeredRequirement: requirement }) },
      });
    } catch {
      setError('对话连接中断，请稍后重试。');
    } finally {
      const stale = run.staleReply;
      if (stale?.metadata?.followUps) {
        chat.setMessages((messages) => messages.map((message) => message.id === stale.id
          ? { ...message, metadata: { ...message.metadata, followUps: undefined } } : message));
      }
      if (run.incomplete) {
        const elapsedMs = Math.round(performance.now() - run.startedAt);
        const finished = { ...run.incomplete, metadata: { ...run.incomplete.metadata, interruption: run.interruption, execution: { elapsedMs } } };
        chat.setMessages((messages) => messages.some(({ id }) => id === finished.id)
          ? messages.map((item) => item.id === finished.id ? finished : item)
          : [...messages, finished]);
      }
      if (run.completed || run.pending?.retry.plan) rememberGeneration(session.id);
      if (run.pending?.retry.plan?.failedIds.length) setRetry(run.pending);
      else if (generating) {
        setRetry(run.completed ? null : { retry: { requirement }, extensions: run.extensions, errors: [] });
      }
      active.current = null;
      setMode(null);
    }
  }

  function exportCsv() {
    const current = readEditor();
    if (current) commitMap(current);
    const rows = readMindMap(mapRef.current).cases;
    if (!rows.length) { setError('当前脑图里没有可导出的用例'); return; }
    download(new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8;' }), 'test-cases.csv');
  }

  async function exportXmind() {
    const current = readEditor();
    if (current) commitMap(current);
    if (!readMindMap(mapRef.current).cases.length) { setError('当前脑图里没有可导出的用例'); return; }
    setExporting(true);
    try {
      const result = await workspaceFetch('/api/test-case-agent/export-xmind', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mindMap: mapRef.current }),
      });
      if (!result.ok) throw new Error((await result.json().catch(() => null))?.error ?? 'XMind 导出失败');
      download(await result.blob(), 'test-cases.xmind');
    } catch (err) {
      setError(err instanceof Error ? err.message : '导出失败');
    } finally {
      setExporting(false);
    }
  }

  const availableRetry = !mindMap.children.length || retry?.retry.plan ? retry : null;
  function sendInput(text: string, selectedNodeId?: string) {
    const wantsRetry = /^(?:请)?(?:重试|重试生成|重新生成|再试一次)[。！!]?$/u.test(text.trim());
    if (wantsRetry && !availableRetry && !mindMap.children.length) {
      setError('没有可恢复的生成请求，请重新输入原需求。');
      return false;
    }
    if (!wantsRetry && !mindMap.children.length && answeredRequirement(chat.messages.at(-1), text).length > maxRequirementLength) {
      setError('原需求和补充内容合计超过 40,000 个字符，请精简补充内容或新建会话。');
      return false;
    }
    if (active.current) return false;
    void send(text, wantsRetry ? availableRetry ?? undefined : undefined, selectedNodeId);
    return true;
  }
  return {
    mindMap, commitMap, messages: chat.messages, send: sendInput,
    progress, mode, error, setError, warning, retry: availableRetry, exporting, exportCsv, exportXmind,
    stats: { caseCount: cases.length, priorities },
    retryFailed: () => availableRetry && send(availableRetry.retry.plan ? '重试未完成的模块' : '重试生成', availableRetry),
    cancel: () => { void chat.stop(); setError('已停止，当前脑图仍保留。'); },
  };
}
