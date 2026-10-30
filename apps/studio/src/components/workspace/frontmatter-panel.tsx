'use client';

import { Input, Label, cn } from '@knowledge-arch/ui/react';
import { AlertTriangle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useMemo, useState, type KeyboardEvent } from 'react';
import {
  parseFrontmatter,
  updateFrontmatter,
  validateField,
  type FrontmatterError,
  type FrontmatterField,
  type FrontmatterValues,
} from '@/lib/frontmatter';

interface Props {
  source: string;
  readOnly: boolean;
  onChange(next: string): void;
}

type FieldKind = 'text' | 'textarea' | 'number' | 'tags';

const FIELDS: { name: FrontmatterField; kind: FieldKind }[] = [
  { name: 'title', kind: 'text' },
  { name: 'description', kind: 'textarea' },
  { name: 'sidebar_position', kind: 'number' },
  { name: 'tags', kind: 'tags' },
  { name: 'slug', kind: 'text' },
];

function toText(value: FrontmatterValues[FrontmatterField]): string {
  if (value === undefined) return '';
  return Array.isArray(value) ? value.join(', ') : String(value);
}

/** Teks input → nilai frontmatter; kosong = hapus field. */
function fromText(kind: FieldKind, text: string): FrontmatterValues[FrontmatterField] {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  if (kind === 'number') return Number(trimmed);
  if (kind === 'tags') {
    const tags = trimmed
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    return tags.length ? tags : undefined;
  }
  return trimmed;
}

/**
 * Form frontmatter (SPEC 5.4 no. 5), sinkron dua arah dengan YAML: perubahan di Source
 * langsung tampil di form, dan field yang diedit ditulis saat input selesai (blur/Enter)
 * dengan hanya mengganti teks nilai field itu (lib/frontmatter).
 */
export function FrontmatterPanel({ source, readOnly, onChange }: Props) {
  const t = useTranslations('frontmatter');
  const parsed = useMemo(() => parseFrontmatter(source), [source]);

  if (!parsed.ok) {
    return (
      <div role="alert" className="m-3 flex gap-2 rounded-md border border-border p-3 text-sm">
        <AlertTriangle className="size-4 shrink-0 text-warning" />
        <span>{t('invalidYaml')}</span>
      </div>
    );
  }

  const commit = (field: FrontmatterField, value: FrontmatterValues[FrontmatterField]) => {
    const next = updateFrontmatter(source, field, value);
    if (next !== source) onChange(next);
  };

  return (
    <form className="space-y-3 p-3" onSubmit={(e) => e.preventDefault()} aria-label={t('title')}>
      {!parsed.block ? <p className="text-xs text-muted-foreground">{t('none')}</p> : null}
      {FIELDS.map(({ name, kind }) => (
        <FieldInput
          key={name}
          name={name}
          kind={kind}
          value={parsed.values[name]}
          sourceError={parsed.errors[name] ?? null}
          readOnly={readOnly}
          onCommit={(value) => commit(name, value)}
        />
      ))}
      {parsed.otherKeys.length > 0 ? (
        <p className="text-xs text-muted-foreground">
          {t('otherKeys', { keys: parsed.otherKeys.join(', ') })}
        </p>
      ) : null}
    </form>
  );
}

function FieldInput({
  name,
  kind,
  value,
  sourceError,
  readOnly,
  onCommit,
}: {
  name: FrontmatterField;
  kind: FieldKind;
  value: FrontmatterValues[FrontmatterField];
  sourceError: FrontmatterError | null;
  readOnly: boolean;
  onCommit(value: FrontmatterValues[FrontmatterField]): void;
}) {
  const t = useTranslations('frontmatter');
  const id = useId();
  const external = toText(value);
  const [text, setText] = useState(external);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<FrontmatterError | null>(null);

  // Perubahan dari Source (atau mode lain) tampil di form, kecuali sedang diketik.
  useEffect(() => {
    if (!editing) {
      setText(external);
      setError(null);
    }
  }, [external, editing]);

  const commit = () => {
    setEditing(false);
    const next = fromText(kind, text);
    const problem = validateField(name, next);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    if (toText(next) !== external || (next === undefined) !== (value === undefined)) {
      onCommit(next);
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && kind !== 'textarea') {
      e.preventDefault();
      commit();
    } else if (e.key === 'Escape') {
      setText(external);
      setEditing(false);
      setError(null);
    }
  };

  const shown = error ?? (editing ? null : sourceError);
  const common = {
    id,
    value: text,
    disabled: readOnly,
    'aria-invalid': shown !== null,
    'aria-describedby': shown ? `${id}-error` : undefined,
    onFocus: () => setEditing(true),
    onBlur: commit,
    onKeyDown,
  };

  return (
    <div>
      <Label htmlFor={id} className="mb-1 block text-xs font-medium">
        {t(`fields.${name}`)}
        <span className="ml-1 font-mono text-[11px] font-normal text-muted-foreground">{name}</span>
      </Label>
      {kind === 'textarea' ? (
        <textarea
          {...common}
          rows={3}
          onChange={(e) => setText(e.target.value)}
          className={cn(
            'w-full resize-y rounded-md border border-border bg-background px-2.5 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-60',
            shown && 'border-danger',
          )}
        />
      ) : (
        <Input
          {...common}
          type={kind === 'number' ? 'number' : 'text'}
          inputMode={kind === 'number' ? 'decimal' : undefined}
          placeholder={kind === 'tags' ? t('tagsPlaceholder') : undefined}
          onChange={(e) => setText(e.target.value)}
          className={cn('h-8 text-sm', shown && 'border-danger')}
        />
      )}
      {shown ? (
        <p id={`${id}-error`} role="alert" className="mt-1 text-xs text-danger">
          {t(`errors.${shown}`)}
        </p>
      ) : null}
    </div>
  );
}
