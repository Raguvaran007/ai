import { useState } from 'react';
import {
  Archive,
  Check,
  Code2,
  Copy,
  Download,
  Eye,
  FilePlus2,
  Loader2,
  Redo2,
  Undo2,
  X,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { CanvasFile } from '../types.ts';
import { MarkdownRenderer } from './MarkdownRenderer.tsx';

interface CanvasDrawerProps {
  open: boolean;
  files: CanvasFile[];
  activeFileId: string | null;
  onClose: () => void;
  onSelectFile: (id: string) => void;
  onAddFile: () => void;
  onCloseFile: (id: string) => void;
  onRenameFile: (id: string, filename: string) => void;
  onUpdateContent: (id: string, content: string) => void;
  onUndo: (id: string) => void;
  onRedo: (id: string) => void;
  onToast: (msg: string, kind?: 'info' | 'error') => void;
}

function buildSandboxedHtml(language: string, content: string): string {
  const lower = language.toLowerCase();
  if (lower === 'svg' || (lower === 'xml' && content.trim().startsWith('<svg'))) {
    return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:16px;display:flex;align-items:center;justify-content:center;min-height:100%;box-sizing:border-box;background:#ffffff;}svg{max-width:100%;height:auto;}</style></head><body>${content}</body></html>`;
  }
  return content;
}

export function CanvasDrawer({
  open,
  files,
  activeFileId,
  onClose,
  onSelectFile,
  onAddFile,
  onCloseFile,
  onRenameFile,
  onUpdateContent,
  onUndo,
  onRedo,
  onToast,
}: CanvasDrawerProps) {
  const [mode, setMode] = useState<'edit' | 'preview'>('edit');
  const [copied, setCopied] = useState(false);
  const [zipping, setZipping] = useState(false);

  if (!open) return null;

  const activeFile = files.find((f) => f.id === activeFileId) || files[0] || null;
  const lowerLang = (activeFile?.language || '').toLowerCase();
  const isHtmlOrSvg =
    lowerLang === 'html' ||
    lowerLang === 'svg' ||
    (lowerLang === 'xml' && (activeFile?.content || '').trim().startsWith('<svg'));
  const isMarkdown = lowerLang === 'md' || lowerLang === 'markdown';

  const canUndo = activeFile ? activeFile.historyIndex > 0 : false;
  const canRedo = activeFile ? activeFile.historyIndex < activeFile.history.length - 1 : false;

  const handleCopy = async () => {
    if (!activeFile) return;
    await navigator.clipboard.writeText(activeFile.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const handleDownloadSingle = () => {
    if (!activeFile) return;
    const blob = new Blob([activeFile.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFile.filename || 'snippet.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadZip = async () => {
    if (!files.length || zipping) return;
    setZipping(true);
    try {
      const res = await authFetch('/api/artifacts/zip', {
        method: 'POST',
        body: JSON.stringify({
          archiveName: 'vektor-canvas-project',
          files: files.map((f) => ({ filename: f.filename, content: f.content })),
        }),
      });
      if (!res.ok) throw new Error('ZIP export failed.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'vektor-canvas-project.zip';
      a.click();
      URL.revokeObjectURL(url);
      onToast(`Exported ${files.length} file(s) as ZIP.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'ZIP export failed.', 'error');
    } finally {
      setZipping(false);
    }
  };

  return (
    <aside className="fixed inset-0 z-40 flex flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-sidebar)] lg:static lg:w-[46%] lg:max-w-[680px] lg:min-w-[380px]">
      {/* Header */}
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-3">
        <div className="flex items-center gap-2 min-w-0">
          <Code2 className="h-4 w-4 shrink-0 text-[var(--accent)]" />
          <span className="truncate font-display text-sm font-semibold text-[var(--text-primary)]">
            Canvas
          </span>
          <span className="text-xs text-[var(--text-muted)] tabular-nums">
            · {files.length} file{files.length === 1 ? '' : 's'}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onAddFile}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
            title="New file"
          >
            <FilePlus2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={files.length === 0 || zipping}
            onClick={handleDownloadZip}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--bg-input)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-40 whitespace-nowrap"
            title="Export all files as ZIP"
          >
            {zipping ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Archive className="h-3.5 w-3.5" />}
            <span>ZIP</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
            title="Close Canvas"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* File Tabs */}
      <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-[var(--border-subtle)] bg-[var(--bg-main)] px-2 py-1.5">
        {files.map((file) => {
          const active = activeFile?.id === file.id;
          return (
            <div
              key={file.id}
              className={`group flex shrink-0 items-center gap-1 rounded-md px-2.5 py-1 text-xs transition-colors ${
                active
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium'
                  : 'text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectFile(file.id)}
                className="max-w-[140px] truncate"
              >
                {file.filename}
              </button>
              <button
                type="button"
                onClick={() => onCloseFile(file.id)}
                className="rounded p-0.5 opacity-60 hover:bg-[var(--bg-input)] hover:opacity-100"
                title="Close tab"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          );
        })}
      </div>

      {/* Active File Toolbar */}
      {activeFile ? (
        <>
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3 py-2">
            <input
              type="text"
              value={activeFile.filename}
              onChange={(e) => onRenameFile(activeFile.id, e.target.value)}
              aria-label="Filename"
              className="w-40 rounded-md bg-[var(--bg-input)] px-2 py-1 font-mono text-xs text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
            />
            <div className="flex items-center gap-1">
              <div className="mr-1 flex items-center rounded-md bg-[var(--bg-input)] p-0.5">
                <button
                  type="button"
                  onClick={() => setMode('edit')}
                  className={`rounded px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${
                    mode === 'edit' ? 'bg-[var(--bg-surface)] text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
                  }`}
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => setMode('preview')}
                  className={`flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${
                    mode === 'preview' ? 'bg-[var(--bg-surface)] text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
                  }`}
                >
                  <Eye className="h-3 w-3" />
                  <span>Preview</span>
                </button>
              </div>
              <button
                type="button"
                disabled={!canUndo}
                onClick={() => onUndo(activeFile.id)}
                className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-30"
                title="Undo"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={!canRedo}
                onClick={() => onRedo(activeFile.id)}
                className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-30"
                title="Redo"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleCopy}
                className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]"
                title="Copy"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={handleDownloadSingle}
                className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]"
                title="Download file"
              >
                <Download className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Body */}
          <div className="min-h-0 flex-1 overflow-auto bg-[var(--code-bg)]">
            {mode === 'preview' ? (
              isHtmlOrSvg ? (
                <iframe
                  title="Canvas sandboxed preview"
                  sandbox=""
                  srcDoc={buildSandboxedHtml(activeFile.language, activeFile.content)}
                  className="h-full w-full border-0 bg-white"
                />
              ) : isMarkdown ? (
                <div className="p-5 bg-[var(--bg-main)] min-h-full">
                  <MarkdownRenderer content={activeFile.content} />
                </div>
              ) : (
                <pre className="p-4 font-mono text-xs leading-relaxed text-[var(--text-primary)] whitespace-pre-wrap">
                  {activeFile.content}
                </pre>
              )
            ) : (
              <textarea
                value={activeFile.content}
                onChange={(e) => onUpdateContent(activeFile.id, e.target.value)}
                spellCheck={false}
                className="h-full w-full resize-none bg-transparent p-4 font-mono text-[13px] leading-relaxed text-[var(--text-primary)] focus:outline-none"
              />
            )}
          </div>

          <div className="flex shrink-0 items-center justify-between border-t border-[var(--border-subtle)] px-3 py-1.5 text-[11px] text-[var(--text-muted)] tabular-nums">
            <span>{activeFile.language}</span>
            <span>
              {activeFile.content.split('\n').length} lines · {activeFile.content.length} chars · v{activeFile.historyIndex + 1}/{activeFile.history.length}
            </span>
          </div>
        </>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-xs text-[var(--text-muted)]">
          <p>Open any code block or create a new file to edit, preview, undo/redo, and export as ZIP.</p>
          <button
            type="button"
            onClick={onAddFile}
            className="mt-3 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-medium text-white"
          >
            Create File
          </button>
        </div>
      )}
    </aside>
  );
}
