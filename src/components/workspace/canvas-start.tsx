'use client';

import { useState } from 'react';
import { ArrowRight, GitBranch, PencilLine } from 'lucide-react';
import { requirementExamples } from './chat-support';

const examples = [
  { priority: 'P1', title: '有效邀请允许加入', step: '用受邀邮箱打开有效链接', result: '成功加入团队' },
  { priority: 'P0', title: '撤销后拒绝加入', step: '打开已撤销的邀请链接', result: '邀请失效，无法加入团队' },
];

export function CanvasStart({ hasDraft, compose, edit }: { hasDraft: boolean; compose: (example?: string) => void; edit: () => void }) {
  const [selected, setSelected] = useState(examples[0]);
  return (
    <div className="canvas-start mindmap-grid">
      <div className="canvas-intro">
        <h2>从需求生成用例脑图</h2>
        <p>点选示例用例，查看测试步骤和预期结果。</p>
        <div className="example-diagram" role="group" aria-label="团队邀请用例示例">
          <div className="example-root"><GitBranch size={17} aria-hidden="true" />团队邀请</div>
          <div className="example-branches">
            {examples.map((item) => <button type="button" className="example-node" key={item.priority}
              aria-pressed={selected === item} onClick={() => setSelected(item)}>
              <span className="example-marker">{item.priority}</span>{item.title}
            </button>)}
          </div>
        </div>
        <dl className="example-detail" aria-live="polite">
          <dt>步骤</dt><dd>{selected.step}</dd>
          <dt>预期</dt><dd>{selected.result}</dd>
        </dl>
        <div className="intro-actions">
          <button className="intro-primary" type="button" onClick={() => compose()}>{hasDraft ? '继续填写需求' : '输入需求'}<ArrowRight size={16} aria-hidden="true" /></button>
          {!hasDraft && <button className="intro-secondary" type="button" onClick={() => compose(requirementExamples[0].text)}>使用邀请示例</button>}
        </div>
        <button className="intro-manual" type="button" onClick={edit}><PencilLine size={14} aria-hidden="true" />手动编辑空白脑图</button>
      </div>
    </div>
  );
}
