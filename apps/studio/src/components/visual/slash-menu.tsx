'use client';

import type { DocFormat } from '@knowledge-arch/mdx-kit/format';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import {
  LexicalTypeaheadMenuPlugin,
  MenuOption,
  useBasicTypeaheadTriggerMatch,
} from '@lexical/react/LexicalTypeaheadMenuPlugin';
import {
  addComposerChild$,
  insertMarkdown$,
  openNewImageDialog$,
  readOnly$,
  realmPlugin,
  useCellValue,
  usePublisher,
} from '@mdxeditor/editor';
import { cn } from '@knowledge-arch/ui/react';
import { useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  matchSlashCommand,
  slashCommandsFor,
  toPlainMarkdown,
  type SlashCommand,
} from '@/lib/slash-commands';

class SlashOption extends MenuOption {
  constructor(
    readonly command: SlashCommand,
    readonly label: string,
  ) {
    super(command.id);
  }
}

function SlashMenu({ format }: { format: DocFormat }) {
  const t = useTranslations('slash');
  const [editor] = useLexicalComposerContext();
  const readOnly = useCellValue(readOnly$);
  const insertMarkdown = usePublisher(insertMarkdown$);
  const openImageDialog = usePublisher(openNewImageDialog$);
  const [query, setQuery] = useState<string | null>(null);
  const triggerFn = useBasicTypeaheadTriggerMatch('/', { minLength: 0, maxLength: 20 });

  const options = useMemo(
    () =>
      slashCommandsFor(format, 'visual')
        .map((command) => new SlashOption(command, t(command.id)))
        .filter((o) => matchSlashCommand(o.command, o.label, query ?? '')),
    [format, query, t],
  );

  if (readOnly) return null;

  return (
    <LexicalTypeaheadMenuPlugin<SlashOption>
      options={options}
      triggerFn={triggerFn}
      onQueryChange={setQuery}
      onSelectOption={(option, textNode, closeMenu) => {
        // Hapus teks `/query` lalu sisipkan konstruksi lewat importer markdown MDXEditor,
        // sehingga hasilnya sama persis dengan dokumen yang dibuka dari file.
        editor.update(() => textNode?.remove());
        closeMenu();
        if (option.command.markdown === null) openImageDialog();
        else insertMarkdown(toPlainMarkdown(option.command.markdown));
      }}
      menuRenderFn={(anchor, { selectedIndex, selectOptionAndCleanUp, setHighlightedIndex }) =>
        anchor.current && options.length > 0
          ? createPortal(
              <div
                role="listbox"
                aria-label={t('title')}
                className="ka-slash-menu z-50 mt-6 max-h-72 w-56 overflow-auto rounded-md border border-border bg-background p-1 text-sm shadow-md"
              >
                {options.map((option, i) => (
                  <div
                    key={option.key}
                    ref={(el) => option.setRefElement(el)}
                    role="option"
                    aria-selected={selectedIndex === i}
                    tabIndex={-1}
                    onMouseEnter={() => setHighlightedIndex(i)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => selectOptionAndCleanUp(option)}
                    className={cn(
                      'cursor-default rounded-sm px-2 py-1.5',
                      selectedIndex === i && 'bg-muted',
                    )}
                  >
                    {option.label}
                  </div>
                ))}
              </div>,
              anchor.current,
            )
          : null
      }
    />
  );
}

/** Slash menu di editor visual: `/` di awal kata membuka daftar sisipan (SPEC 5.4 no. 4). */
export const slashMenuPlugin = realmPlugin<{ format: DocFormat }>({
  init(realm, params) {
    const format = params?.format ?? 'md';
    const SlashMenuChild = () => <SlashMenu format={format} />;
    realm.pubIn({ [addComposerChild$]: SlashMenuChild });
  },
});
