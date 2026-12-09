import React from 'react';
import { RAW_VARS, STYLED_VARS } from '../utils/constants';

interface VarToolbarProps {
  onInsert: (token: string) => void;
}

export const VarToolbar: React.FC<VarToolbarProps> = ({ onInsert }) => {
  return (
    <div className="var-toolbar">
      <div className="var-group-label">点击插入消息块变量（空值行自动智能折叠，不留空行）：</div>
      {STYLED_VARS.map((v) => (
        <button
          key={v.token}
          type="button"
          className="var-pill"
          title={v.desc}
          onClick={() => onInsert(v.token)}
        >
          <span>{v.label}</span>
          <code>{v.token}</code>
        </button>
      ))}
      <div className="var-group-label" style={{ marginTop: 4 }}>
        纯文本原子变量（适合搭配自定义前缀与 Emoji）：
      </div>
      {RAW_VARS.map((v) => (
        <button key={v.token} type="button" className="var-pill" onClick={() => onInsert(v.token)}>
          <span>{v.label}</span>
          <code>{v.token}</code>
        </button>
      ))}
    </div>
  );
};
