'use client';

import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { priorities } from '@/lib/agent/contracts';
import type { TestCaseItem } from '@/lib/agent/types';

type Fields = Omit<TestCaseItem, 'id'>;

export function CaseEditor({ entry, save, close, pending, error }: {
  entry?: Fields;
  save: (fields: Fields) => void;
  close: () => void;
  pending?: boolean;
  error?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [invalid, setInvalid] = useState('');
  useEffect(() => { dialog.current?.showModal(); }, []);

  return (
    <dialog ref={dialog} className="case-editor" aria-labelledby="case-editor-title"
      onCancel={(event) => { event.preventDefault(); if (!pending) close(); }}>
      <form onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        const fields = Object.fromEntries(new FormData(event.currentTarget)) as Fields;
        if (Object.values(fields).some((value) => !value.trim())) {
          setInvalid('请填完所有字段，不能只输入空格。');
          return;
        }
        setInvalid('');
        save(fields);
      }}>
        <header>
          <h2 id="case-editor-title">{entry ? '编辑用例' : '新增用例'}</h2>
          <button type="button" aria-label="关闭用例编辑" onClick={close} disabled={pending}><X size={18} /></button>
        </header>
        <fieldset disabled={pending}>
          <label>用例标题<input name="topic" defaultValue={entry?.topic} maxLength={200} required placeholder="例如，撤销后拒绝加入" /></label>
          <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-3">
            <label>类别<input name="category" defaultValue={entry?.category} maxLength={120} required placeholder="例如，团队邀请" /></label>
            <label>优先级<select name="priority" defaultValue={entry?.priority ?? 'P2'}>{priorities.map((value) => <option key={value}>{value}</option>)}</select></label>
          </div>
          <label>前置条件<textarea name="precondition" rows={2} defaultValue={entry?.precondition ?? '无'} maxLength={2000} required /></label>
          <p>每行写一步，预期结果逐行对应。保存时自动编号。</p>
          <label>测试步骤<textarea name="steps" rows={3} defaultValue={entry?.steps} maxLength={8000} required placeholder="打开已撤销的邀请链接" /></label>
          <label>预期结果<textarea name="expected" rows={3} defaultValue={entry?.expected} maxLength={8000} required placeholder="页面提示邀请已失效" /></label>
        </fieldset>
        <footer>
          {(invalid || error) && <p role="alert">{invalid || error}</p>}
          <button type="button" onClick={close} disabled={pending}>取消</button>
          <button type="submit" disabled={pending}>{pending ? '保存中…' : entry ? '保存修改' : '添加到脑图'}</button>
        </footer>
      </form>
    </dialog>
  );
}
