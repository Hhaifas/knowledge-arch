'use client';

import { Button, DialogFooter, DialogTitle, Input, cn } from '@knowledge-arch/ui/react';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { validateName } from '@/lib/paths';
import { TEMPLATE_IDS, type TemplateId } from '@/lib/templates';
import type { TreeNode } from '@/lib/tree';

/** Isi dialog file/folder baru: nama, plus pilihan template untuk file. */
export function NameForm({
  title,
  placeholder,
  withTemplate,
  pending,
  onCancel,
  onSubmit,
}: {
  title: string;
  placeholder: string;
  withTemplate: boolean;
  pending: boolean;
  onCancel(): void;
  onSubmit(name: string, template: TemplateId): void;
}) {
  const t = useTranslations();
  const [value, setValue] = useState('');
  const [template, setTemplate] = useState<TemplateId>('blank');
  const [touched, setTouched] = useState(false);
  const problem = validateName(value);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!problem) onSubmit(value.trim(), template);
  };
  return (
    <form onSubmit={submit}>
      <DialogTitle>{title}</DialogTitle>
      <Input
        className="mt-4"
        value={value}
        placeholder={placeholder}
        aria-label={t('explorer.nameLabel')}
        aria-invalid={touched && !!problem}
        autoFocus
        onChange={(e) => setValue(e.target.value)}
      />
      {touched && problem ? (
        <p role="alert" className="mt-1.5 text-xs text-danger">
          {t(`explorer.invalid.${problem}`)}
        </p>
      ) : null}
      {withTemplate ? (
        <fieldset className="mt-4">
          <legend className="mb-2 text-xs font-medium text-muted-foreground">
            {t('templates.label')}
          </legend>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
            {TEMPLATE_IDS.map((id) => (
              <label
                key={id}
                className={cn(
                  'flex cursor-pointer flex-col rounded-md border border-border px-2.5 py-2 text-xs hover:bg-muted has-focus-visible:ring-2 has-focus-visible:ring-accent',
                  template === id && 'border-accent bg-accent-subtle',
                )}
              >
                <input
                  type="radio"
                  name="template"
                  value={id}
                  checked={template === id}
                  onChange={() => setTemplate(id)}
                  className="sr-only"
                />
                <span className="font-medium text-foreground">{t(`templates.${id}.name`)}</span>
                <span className="text-muted-foreground">{t(`templates.${id}.hint`)}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      <DialogFooter>
        <Button onClick={onCancel}>{t('common.cancel')}</Button>
        <Button type="submit" variant="primary" disabled={pending}>
          {t('common.create')}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Input ganti nama di dalam baris pohon (F2 / menu konteks). */
export function RenameInput({
  node,
  style,
  pending,
  onCancel,
  onSubmit,
}: {
  node: TreeNode;
  style: { paddingLeft: string };
  pending: boolean;
  onCancel(): void;
  onSubmit(name: string): void;
}) {
  const t = useTranslations();
  const [value, setValue] = useState(node.name);
  const problem = validateName(value);
  return (
    <form
      style={style}
      className="py-0.5 pr-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (problem) return;
        if (value.trim() === node.name) onCancel();
        else onSubmit(value.trim());
      }}
    >
      <Input
        className="h-7 text-[13px]"
        value={value}
        disabled={pending}
        aria-label={t('common.rename')}
        aria-invalid={!!problem}
        autoFocus
        onFocus={(e) => {
          // Pilih nama tanpa ekstensi, seperti editor desktop.
          const dot = node.type === 'file' ? node.name.lastIndexOf('.') : -1;
          e.target.setSelectionRange(0, dot > 0 ? dot : node.name.length);
        }}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && onCancel()}
        onBlur={onCancel}
      />
    </form>
  );
}
