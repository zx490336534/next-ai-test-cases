import type { FollowUp } from './follow-ups';

export type TestCaseItem = {
  id: string;
  category: string;
  topic: string;
  precondition: string;
  steps: string;
  expected: string;
  priority: 'P0' | 'P1' | 'P2' | 'P3';
};

export type TestCaseModulePlan = {
  id: string;
  title: string;
  description: string;
  riskPoints: string[];
};

export type MindMapNodeData = {
  text: string;
  uid?: string;
  id?: string;
  tag?: string[];
  priority?: 'P0' | 'P1' | 'P2' | 'P3';
};

export type MindMapNode = {
  data: MindMapNodeData;
  children: MindMapNode[];
};

export type TestCaseAgentResult = {
  summary: string;
  questions?: string[];
  followUps?: FollowUp[];
  cases: TestCaseItem[];
  mindMap: MindMapNode;
};

export type TestCasePlanResult = {
  summary: string;
  questions?: string[];
  modules: TestCaseModulePlan[];
  mindMap: MindMapNode;
};

export type ModuleTestCaseResult = {
  summary: string;
  questions?: string[];
  module: TestCaseModulePlan;
  cases: TestCaseItem[];
  mindMap: MindMapNode;
};

export type ChatRole = 'user' | 'assistant';

export type ChatMessage = {
  role: ChatRole;
  content: string;
};

export type MindMapChatResult = {
  assistantReply: string;
  questions?: string[];
  followUps?: FollowUp[];
  mindMap: MindMapNode;
};
