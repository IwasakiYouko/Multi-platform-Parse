import React, { useEffect, useRef, useState } from 'react';
import { Check, Eye, EyeOff, Loader2, X } from 'lucide-react';
import type { FieldSaveState } from '../types';

export const SaveBadge: React.FC<{ state: FieldSaveState }> = ({ state }) => {
  if (state === 'saving') {
    return (
      <span className="save-tag saving">
        <Loader2 size={11} className="spin" />
        生效中
      </span>
    );
  }
  if (state === 'saved') {
    return (
      <span className="save-tag saved">
        <Check size={11} />
        已生效
      </span>
    );
  }
  if (state === 'error') {
    return <span className="save-tag error">未生效</span>;
  }
  return null;
};

interface InstantSwitchProps {
  label: React.ReactNode;
  description?: React.ReactNode;
  checked: boolean;
  saveState?: FieldSaveState;
  onChange: (next: boolean) => Promise<unknown> | void;
  fullSpan?: boolean;
}

export const InstantSwitch: React.FC<InstantSwitchProps> = ({
  label,
  description,
  checked,
  saveState = 'idle',
  onChange,
  fullSpan = false,
}) => {
  const [optimistic, setOptimistic] = useState(checked);
  useEffect(() => {
    setOptimistic(checked);
  }, [checked]);

  const handleToggle = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = e.target.checked;
    setOptimistic(next);
    const res = await onChange(next);
    if (res === null) {
      setOptimistic(checked);
    }
  };

  return (
    <div className="switch-row" style={fullSpan ? { gridColumn: '1 / -1' } : undefined}>
      <div className="switch-row-text">
        <strong>
          {label}
          <SaveBadge state={saveState} />
        </strong>
        {description ? <span>{description}</span> : null}
      </div>
      <label className="switch">
        <input type="checkbox" checked={optimistic} onChange={handleToggle} />
        <span className="switch-slider" />
      </label>
    </div>
  );
};

interface InstantSelectProps {
  label: React.ReactNode;
  hint?: React.ReactNode;
  value: string | number;
  options: Array<{ value: string | number; label: string }>;
  saveState?: FieldSaveState;
  onChange: (next: string) => Promise<unknown> | void;
}

export const InstantSelect: React.FC<InstantSelectProps> = ({
  label,
  hint,
  value,
  options,
  saveState = 'idle',
  onChange,
}) => {
  return (
    <label className="field">
      <div className="field-head">
        <span className="field-label">{label}</span>
        <SaveBadge state={saveState} />
      </div>
      <select value={String(value)} onChange={(e) => void onChange(e.target.value)}>
        {options.map((opt) => (
          <option key={String(opt.value)} value={String(opt.value)}>
            {opt.label}
          </option>
        ))}
      </select>
      {hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
};

interface InstantNumberProps {
  label: React.ReactNode;
  hint?: React.ReactNode;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  saveState?: FieldSaveState;
  onCommit: (next: number) => Promise<unknown> | void;
  debounceMs?: number;
}

export const InstantNumber: React.FC<InstantNumberProps> = ({
  label,
  hint,
  value,
  min,
  max,
  step = 1,
  saveState = 'idle',
  onCommit,
  debounceMs = 600,
}) => {
  const [text, setText] = useState(String(value));
  const [errMsg, setErrMsg] = useState('');
  const focusedRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const lastCommittedRef = useRef(value);

  useEffect(() => {
    lastCommittedRef.current = value;
    if (!focusedRef.current) {
      setText(String(value));
      setErrMsg('');
    }
  }, [value]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  const parseAndValidate = (raw: string): number | null => {
    if (raw.trim() === '') {
      setErrMsg('请输入有效数值');
      return null;
    }
    const n = Number(raw);
    if (Number.isNaN(n)) {
      setErrMsg('请输入合法数字');
      return null;
    }
    if (min !== undefined && n < min) {
      setErrMsg(`不能小于 ${min}`);
      return null;
    }
    if (max !== undefined && n > max) {
      setErrMsg(`不能大于 ${max}`);
      return null;
    }
    setErrMsg('');
    return step === 1 ? Math.trunc(n) : n;
  };

  const commit = (raw: string) => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const parsed = parseAndValidate(raw);
    if (parsed === null || parsed === lastCommittedRef.current) return;
    lastCommittedRef.current = parsed;
    void onCommit(parsed);
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    setText(raw);
    const parsed = parseAndValidate(raw);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    if (parsed !== null && parsed !== lastCommittedRef.current) {
      timerRef.current = window.setTimeout(() => commit(raw), debounceMs);
    }
  };

  return (
    <label className="field">
      <div className="field-head">
        <span className="field-label">{label}</span>
        <SaveBadge state={saveState} />
      </div>
      <input
        type="number"
        className={errMsg ? 'invalid' : undefined}
        value={text}
        min={min}
        max={max}
        step={step}
        onFocus={() => {
          focusedRef.current = true;
        }}
        onChange={handleChange}
        onBlur={() => {
          focusedRef.current = false;
          commit(text);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit(text);
        }}
      />
      {errMsg ? <span className="field-error-text">{errMsg}</span> : hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
};

interface InstantTextProps {
  label: React.ReactNode;
  hint?: React.ReactNode;
  value: string;
  placeholder?: string;
  mono?: boolean;
  password?: boolean;
  saveState?: FieldSaveState;
  validate?: (v: string) => string;
  onCommit: (next: string) => Promise<unknown> | void;
  debounceMs?: number;
  rightSlot?: React.ReactNode;
}

export const InstantText: React.FC<InstantTextProps> = ({
  label,
  hint,
  value,
  placeholder,
  mono = false,
  password = false,
  saveState = 'idle',
  validate,
  onCommit,
  debounceMs = 650,
  rightSlot,
}) => {
  const [text, setText] = useState(value);
  const [showPwd, setShowPwd] = useState(false);
  const [errMsg, setErrMsg] = useState('');
  const focusedRef = useRef(false);
  const composingRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const lastCommittedRef = useRef(value);

  useEffect(() => {
    lastCommittedRef.current = value;
    if (!focusedRef.current) {
      setText(value);
      setErrMsg('');
    }
  }, [value]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  const commit = (raw: string) => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const err = validate ? validate(raw) : '';
    setErrMsg(err);
    if (err || raw === lastCommittedRef.current) return;
    lastCommittedRef.current = raw;
    void onCommit(raw);
  };

  const scheduleCommit = (raw: string) => {
    const err = validate ? validate(raw) : '';
    setErrMsg(err);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    if (!err && raw !== lastCommittedRef.current) {
      timerRef.current = window.setTimeout(() => commit(raw), debounceMs);
    }
  };

  return (
    <label className="field">
      <div className="field-head">
        <span className="field-label">{label}</span>
        <SaveBadge state={saveState} />
      </div>
      <div className="input-group">
        <input
          type={password && !showPwd ? 'password' : 'text'}
          className={`${mono ? 'mono ' : ''}${errMsg ? 'invalid' : ''}`.trim() || undefined}
          value={text}
          placeholder={placeholder}
          onFocus={() => {
            focusedRef.current = true;
          }}
          onCompositionStart={() => {
            composingRef.current = true;
          }}
          onCompositionEnd={(e) => {
            composingRef.current = false;
            scheduleCommit(e.currentTarget.value);
          }}
          onChange={(e) => {
            const raw = e.target.value;
            setText(raw);
            if (!composingRef.current) {
              scheduleCommit(raw);
            }
          }}
          onBlur={() => {
            focusedRef.current = false;
            commit(text);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit(text);
          }}
        />
        {password ? (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setShowPwd((v) => !v)}
            title={showPwd ? '隐藏' : '显示'}
          >
            {showPwd ? <EyeOff size={14} /> : <Eye size={14} />}
          </button>
        ) : null}
        {rightSlot}
      </div>
      {errMsg ? <span className="field-error-text">{errMsg}</span> : hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
};

interface ChipInputProps {
  label: React.ReactNode;
  hint?: React.ReactNode;
  values: string[];
  placeholder?: string;
  saveState?: FieldSaveState;
  validateItem?: (item: string) => string;
  onChange: (next: string[]) => Promise<unknown> | void;
}

export const ChipInput: React.FC<ChipInputProps> = ({
  label,
  hint,
  values,
  placeholder = '输入后按回车或逗号添加，支持批量粘贴…',
  saveState = 'idle',
  validateItem,
  onChange,
}) => {
  const [draft, setDraft] = useState('');
  const [errMsg, setErrMsg] = useState('');

  const addTokens = (raw: string) => {
    const parts = raw
      .split(/[\n,\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return;
    const next = [...values];
    for (const part of parts) {
      if (validateItem) {
        const err = validateItem(part);
        if (err) {
          setErrMsg(`${part}: ${err}`);
          return;
        }
      }
      if (!next.includes(part)) {
        next.push(part);
      }
    }
    setErrMsg('');
    setDraft('');
    if (next.length !== values.length) {
      void onChange(next);
    }
  };

  const removeItem = (target: string) => {
    void onChange(values.filter((v) => v !== target));
  };

  return (
    <div className="field">
      <div className="field-head">
        <span className="field-label">{label}</span>
        <SaveBadge state={saveState} />
      </div>
      <div className="chip-box">
        {values.map((item) => (
          <span key={item} className="chip-item">
            {item}
            <button type="button" className="chip-remove" onClick={() => removeItem(item)} aria-label={`删除 ${item}`}>
              <X size={12} />
            </button>
          </span>
        ))}
        <input
          type="text"
          className="chip-input mono"
          value={draft}
          placeholder={placeholder}
          onChange={(e) => {
            setDraft(e.target.value);
            if (errMsg) setErrMsg('');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault();
              addTokens(draft);
            } else if (e.key === 'Backspace' && draft === '' && values.length > 0) {
              removeItem(values[values.length - 1]);
            }
          }}
          onPaste={(e) => {
            const pasted = e.clipboardData.getData('text');
            if (/[\n,]/.test(pasted)) {
              e.preventDefault();
              addTokens(pasted);
            }
          }}
          onBlur={() => {
            if (draft.trim()) addTokens(draft);
          }}
        />
      </div>
      {errMsg ? <span className="field-error-text">{errMsg}</span> : hint ? <span className="field-hint">{hint}</span> : null}
    </div>
  );
};
