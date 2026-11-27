import { useEffect } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCaret from '@tiptap/extension-collaboration-caret';
import Placeholder from '@tiptap/extension-placeholder';

function renderCaret(user) {
  const caret = document.createElement('span');
  caret.classList.add('collaboration-carets__caret');
  caret.setAttribute('style', `border-color: ${user.color}`);
  const label = document.createElement('div');
  label.classList.add('collaboration-carets__label');
  label.setAttribute('style', `background-color: ${user.color}`);
  label.insertBefore(document.createTextNode(user.name), null);
  caret.insertBefore(label, null);
  return caret;
}

/**
 * TipTap editor bound to a shared Y.Doc. Content is never loaded via `content`:
 * the Collaboration extension syncs it from Yjs (ProseMirror <-> Y.XmlFragment "default").
 */
export function useCollaborativeEditor({ doc, provider, user, readOnly }) {
  const editor = useEditor(
    {
      extensions: [
        // Collaboration provides its own Yjs-aware undo/redo (only your own changes are undone).
        StarterKit.configure({ undoRedo: false, link: false }),
        Placeholder.configure({ placeholder: 'Start writing… use headings to create sections the AI agent can rewrite.' }),
        Collaboration.configure({ document: doc }),
        CollaborationCaret.configure({ provider, user, render: renderCaret }),
      ],
      editable: !readOnly,
      editorProps: {
        attributes: { class: 'tiptap', spellcheck: 'true', 'aria-label': 'Document editor' },
      },
    },
    [doc, provider],
  );

  useEffect(() => {
    if (editor && editor.isEditable === readOnly) editor.setEditable(!readOnly);
  }, [editor, readOnly]);

  return editor;
}

export function EditorSurface({ editor }) {
  return <EditorContent editor={editor} />;
}

/** Top-level sections (headings) of the document, numbered like the backend ("section:N"). */
export function getSections(editor) {
  if (!editor) return [];
  const sections = [];
  editor.state.doc.forEach((node) => {
    if (node.type.name === 'heading') {
      sections.push({ number: sections.length + 1, level: node.attrs.level, title: node.textContent || 'Untitled' });
    }
  });
  return sections;
}

/** Top-level block range covered by the current selection, as "blocks:A-B" (or null). */
export function getSelectionBlocks(editor) {
  if (!editor) return null;
  const { from, to, empty } = editor.state.selection;
  const doc = editor.state.doc;
  if (empty || doc.childCount === 0) return null;
  const a = doc.resolve(from).index(0);
  const b = Math.min(doc.resolve(Math.max(from, to - 1)).index(0), doc.childCount - 1);
  return { id: `blocks:${a}-${b}`, start: a, end: b };
}
