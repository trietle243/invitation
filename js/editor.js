import { EditorState } from '../vendor/codemirror/codemirror-state.js';
import {
  EditorView,
  Decoration,
  ViewPlugin,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
  drawSelection
} from '../vendor/codemirror/codemirror-view.js';
import {
  defaultKeymap,
  history,
  historyKeymap
} from '../vendor/codemirror/codemirror-commands.js';
import {
  HighlightStyle,
  bracketMatching,
  indentOnInput,
  syntaxHighlighting
} from '../vendor/codemirror/codemirror-language.js';
import { autocompletion, completionKeymap } from '../vendor/codemirror/codemirror-autocomplete.js';
import { SQLite, sql } from '../vendor/codemirror/codemirror-lang-sql.js';
import { tags } from '../vendor/codemirror/lezer-highlight.js';
import { DB_SCHEMAS } from './state.js';

const magicMark = Decoration.mark({ class: 'cm-magic' });

const sqlMagicDecorator = ViewPlugin.fromClass(
  class {
    constructor(view) {
      this.decorations = this.build(view);
    }
    update(update) {
      if (update.docChanged || update.viewportChanged) {
        this.decorations = this.build(update.view);
      }
    }
    build(view) {
      const firstLine = view.state.doc.line(1);
      const match = firstLine.text.match(/^\s*%%sql\b/i);
      if (!match) return Decoration.none;
      const start = firstLine.from + firstLine.text.indexOf('%%');
      return Decoration.set([magicMark.range(start, start + 5)]);
    }
  },
  { decorations: v => v.decorations }
);

const latteHighlight = HighlightStyle.define([
  { tag: tags.keyword, color: 'var(--mauve)', fontWeight: '500' },
  { tag: [tags.name, tags.propertyName, tags.typeName], color: 'var(--blue)' },
  { tag: [tags.string, tags.special(tags.string)], color: 'var(--string)' },
  { tag: [tags.number, tags.bool, tags.null], color: 'var(--magic)' },
  { tag: [tags.comment, tags.lineComment, tags.blockComment], color: 'var(--subtext0)', fontStyle: 'italic' },
  { tag: [tags.operator, tags.punctuation], color: 'var(--subtext)' }
]);

const latteEditorTheme = EditorView.theme({
  '&': {
    backgroundColor: 'var(--base)',
    color: 'var(--text)',
    fontFamily: 'var(--font-mono)',
    fontSize: '13px',
    border: '1px solid var(--surface0)',
    borderRadius: '2px'
  },
  '&.cm-focused': {
    outline: '2px solid var(--blue)',
    outlineOffset: '-1px',
    borderColor: 'var(--blue)'
  },
  '.cm-scroller': {
    fontFamily: 'var(--font-mono)',
    lineHeight: '1.6',
    overflowX: 'auto'
  },
  '.cm-content': {
    padding: '8px 4px',
    minHeight: '78px',
    caretColor: 'var(--blue)'
  },
  '.cm-line': {
    padding: '0 8px'
  },
  '.cm-gutters': {
    backgroundColor: 'var(--mantle)',
    color: 'var(--subtext0)',
    borderRight: '1px solid var(--surface0)',
    fontSize: '11.5px',
    userSelect: 'none'
  },
  '.cm-gutterElement': {
    padding: '0 6px 0 8px'
  },
  '.cm-activeLine': {
    backgroundColor: 'rgba(30, 102, 245, 0.06)'
  },
  '.cm-activeLineGutter': {
    backgroundColor: 'var(--crust)',
    color: 'var(--text)',
    fontWeight: '600'
  },
  '.cm-selectionBackground, ::selection': {
    backgroundColor: 'rgba(30, 102, 245, 0.16)'
  },
  '.cm-matchingBracket': {
    backgroundColor: 'rgba(136, 57, 239, 0.16)',
    outline: '1px solid var(--mauve)'
  },
  '.cm-magic': {
    color: 'var(--magic)',
    fontWeight: '600'
  },
  '.cm-tooltip': {
    backgroundColor: 'var(--paper)',
    border: '1px solid var(--surface1)',
    borderRadius: '2px',
    boxShadow: '0 4px 12px rgba(76, 79, 105, 0.14)',
    fontFamily: 'var(--font-mono)',
    fontSize: '12px'
  },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
    backgroundColor: '#e4ecfd',
    color: 'var(--text)'
  }
});

/**
 * Create a CodeMirror 6 SQL editor configured with SQLite dialect,
 * live table/column schema autocomplete, Catppuccin Latte styling, and Jupyter shortcuts.
 */
export function createSqlEditor(
  parent,
  { initialValue, ariaLabel, onChange, onRunAdvance, onRunStay, onFocus, onEscape }
) {
  const cellKeymap = keymap.of([
    {
      key: 'Shift-Enter',
      run: () => {
        onRunAdvance?.();
        return true;
      }
    },
    {
      key: 'Mod-Enter',
      run: () => {
        onRunStay?.();
        return true;
      }
    },
    {
      key: 'Escape',
      run: view => {
        view.contentDOM.blur();
        onEscape?.();
        return true;
      }
    }
  ]);

  const extensions = [
    cellKeymap,
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightActiveLine(),
    history(),
    drawSelection(),
    indentOnInput(),
    bracketMatching(),
    sql({
      dialect: SQLite,
      schema: DB_SCHEMAS,
      upperCaseKeywords: true
    }),
    autocompletion(),
    syntaxHighlighting(latteHighlight),
    sqlMagicDecorator,
    latteEditorTheme,
    keymap.of([...completionKeymap, ...defaultKeymap, ...historyKeymap]),
    EditorView.contentAttributes.of({ 'aria-label': ariaLabel || 'SQL query editor' }),
    EditorView.updateListener.of(update => {
      if (update.docChanged) onChange?.(update.state.doc.toString());
      if (update.focusChanged && update.view.hasFocus) onFocus?.();
    })
  ];

  const view = new EditorView({
    state: EditorState.create({ doc: initialValue, extensions }),
    parent
  });

  return {
    getValue: () => view.state.doc.toString(),
    setValue: next => {
      const current = view.state.doc.toString();
      if (current === next) return;
      view.dispatch({
        changes: { from: 0, to: current.length, insert: next }
      });
    },
    focus: () => view.focus(),
    destroy: () => view.destroy()
  };
}
