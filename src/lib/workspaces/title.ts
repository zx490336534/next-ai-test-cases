import { conversationText } from '@/lib/agent/conversation';
import { stripCategory } from '@/lib/agent/mindMap';
import type { WorkspaceSnapshot } from './types';

export function titleFor(snapshot: WorkspaceSnapshot) {
  const first = snapshot.messages.find(({ role }) => role === 'user');
  const text = first ? conversationText(first) : stripCategory(snapshot.mindMap.children[0]?.data.text ?? '');
  return Array.from(text.replace(/\s+/g, ' ')).slice(0, 42).join('') || '新会话';
}
