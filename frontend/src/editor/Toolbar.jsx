import { useEditorState } from '@tiptap/react';
import {
  Bold,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  List,
  ListOrdered,
  Pilcrow,
  Quote,
  Redo2,
  Strikethrough,
  Underline,
  Undo2,
} from 'lucide-react';
import { cx } from '../components/ui';

function ToolButton({ onClick, active, disabled, title, icon: Icon }) {
  return (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()} // keep editor focus/selection
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={title}
      aria-pressed={!!active}
      className={cx(
        'flex h-8 w-8 items-center justify-center rounded-md transition-colors disabled:cursor-not-allowed disabled:opacity-35',
        active ? 'bg-brand-50 text-brand-700' : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900',
      )}
    >
      <Icon className="h-4 w-4" />
    </button>
  );
}

const Divider = () => <span className="mx-1 h-5 w-px bg-zinc-200" />;

export default function Toolbar({ editor, disabled }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      e
        ? {
            bold: e.isActive('bold'),
            italic: e.isActive('italic'),
            underline: e.isActive('underline'),
            strike: e.isActive('strike'),
            h1: e.isActive('heading', { level: 1 }),
            h2: e.isActive('heading', { level: 2 }),
            h3: e.isActive('heading', { level: 3 }),
            paragraph: e.isActive('paragraph'),
            bullet: e.isActive('bulletList'),
            ordered: e.isActive('orderedList'),
            quote: e.isActive('blockquote'),
            canUndo: e.can().undo(),
            canRedo: e.can().redo(),
          }
        : {},
  });
  if (!editor) return null;
  const run = (fn) => () => fn(editor.chain().focus()).run();
  const d = disabled;

  return (
    <div className="flex flex-wrap items-center gap-0.5" role="toolbar" aria-label="Formatting">
      <ToolButton title="Undo (Ctrl+Z)" icon={Undo2} disabled={d || !s.canUndo} onClick={run((c) => c.undo())} />
      <ToolButton title="Redo (Ctrl+Shift+Z)" icon={Redo2} disabled={d || !s.canRedo} onClick={run((c) => c.redo())} />
      <Divider />
      <ToolButton title="Paragraph" icon={Pilcrow} active={s.paragraph} disabled={d} onClick={run((c) => c.setParagraph())} />
      <ToolButton title="Heading 1" icon={Heading1} active={s.h1} disabled={d} onClick={run((c) => c.toggleHeading({ level: 1 }))} />
      <ToolButton title="Heading 2" icon={Heading2} active={s.h2} disabled={d} onClick={run((c) => c.toggleHeading({ level: 2 }))} />
      <ToolButton title="Heading 3" icon={Heading3} active={s.h3} disabled={d} onClick={run((c) => c.toggleHeading({ level: 3 }))} />
      <Divider />
      <ToolButton title="Bold (Ctrl+B)" icon={Bold} active={s.bold} disabled={d} onClick={run((c) => c.toggleBold())} />
      <ToolButton title="Italic (Ctrl+I)" icon={Italic} active={s.italic} disabled={d} onClick={run((c) => c.toggleItalic())} />
      <ToolButton title="Underline (Ctrl+U)" icon={Underline} active={s.underline} disabled={d} onClick={run((c) => c.toggleUnderline())} />
      <ToolButton title="Strikethrough" icon={Strikethrough} active={s.strike} disabled={d} onClick={run((c) => c.toggleStrike())} />
      <Divider />
      <ToolButton title="Bullet list" icon={List} active={s.bullet} disabled={d} onClick={run((c) => c.toggleBulletList())} />
      <ToolButton title="Numbered list" icon={ListOrdered} active={s.ordered} disabled={d} onClick={run((c) => c.toggleOrderedList())} />
      <ToolButton title="Blockquote" icon={Quote} active={s.quote} disabled={d} onClick={run((c) => c.toggleBlockquote())} />
    </div>
  );
}
