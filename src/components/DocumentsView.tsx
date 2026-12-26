import { useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  FileText,
  GitCompare,
  Menu,
  MessageSquarePlus,
  Trash2,
  Upload,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { DocumentChunkItem, DocumentItem, ProjectItem } from '../types.ts';

interface DocumentsViewProps {
  documents: DocumentItem[];
  projects: ProjectItem[];
  onRefresh: () => void;
  onAskDocument: (docId: number) => void;
  onCompareDocuments: (docIds: number[]) => void;
  onOpenMobileMenu: () => void;
  onToast: (msg: string, kind?: 'info' | 'error') => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function DocumentsView({
  documents,
  projects,
  onRefresh,
  onAskDocument,
  onCompareDocuments,
  onOpenMobileMenu,
  onToast,
}: DocumentsViewProps) {
  const [uploading, setUploading] = useState(false);
  const [uploadProjectId, setUploadProjectId] = useState<string>('');
  const [filterProjectId, setFilterProjectId] = useState<string>('all');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [expandedDocId, setExpandedDocId] = useState<number | null>(null);
  const [chunksByDoc, setChunksByDoc] = useState<Record<number, DocumentChunkItem[]>>({});
  const [loadingChunksId, setLoadingChunksId] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      if (uploadProjectId) fd.append('projectId', uploadProjectId);
      const res = await authFetch('/api/documents/upload', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed.');
      onToast(`Indexed ${file.name} (${data.document.chunkCount} chunks).`);
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Document upload failed.', 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleAssignProject = async (docId: number, projectIdVal: string) => {
    const projectId = projectIdVal ? Number(projectIdVal) : null;
    try {
      const res = await authFetch(`/api/documents/${docId}`, {
        method: 'PATCH',
        body: JSON.stringify({ projectId }),
      });
      if (!res.ok) throw new Error('Update failed.');
      onRefresh();
      onToast(projectId ? 'Linked document to project.' : 'Unlinked document from project.');
    } catch {
      onToast('Could not update document project.', 'error');
    }
  };

  const handleToggleChunks = async (docId: number) => {
    if (expandedDocId === docId) {
      setExpandedDocId(null);
      return;
    }
    setExpandedDocId(docId);
    if (chunksByDoc[docId]) return;
    setLoadingChunksId(docId);
    try {
      const res = await authFetch(`/api/documents/${docId}/chunks`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load chunks.');
      setChunksByDoc((prev) => ({ ...prev, [docId]: data.chunks ?? [] }));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not load document chunks.', 'error');
    } finally {
      setLoadingChunksId(null);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      const res = await authFetch(`/api/documents/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Delete failed.');
      setSelectedIds((prev) => prev.filter((x) => x !== id));
      if (expandedDocId === id) setExpandedDocId(null);
      onRefresh();
      onToast('Document removed.');
    } catch {
      onToast('Could not delete document.', 'error');
    }
  };

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id].slice(0, 5)
    );
  };

  const visibleDocs =
    filterProjectId === 'all'
      ? documents
      : filterProjectId === 'none'
        ? documents.filter((d) => !d.projectId)
        : documents.filter((d) => d.projectId === Number(filterProjectId));

  return (
    <div className="flex h-full flex-col bg-[var(--bg-main)]">
      <header className="flex h-[56px] min-h-[56px] shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3 sm:gap-3 sm:px-4">
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open menu"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] lg:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>
          <h1 className="min-w-0 truncate font-display text-sm font-semibold text-[var(--text-primary)]">
            Documents & Knowledge Base
          </h1>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {projects.length > 0 && (
            <select
              value={uploadProjectId}
              onChange={(e) => setUploadProjectId(e.target.value)}
              aria-label="Target project for upload"
              className="hidden rounded-lg bg-[var(--bg-input)] px-2.5 py-1.5 text-xs text-[var(--text-secondary)] focus:outline-none sm:block"
            >
              <option value="">No project</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
          <input
            ref={inputRef}
            type="file"
            className="hidden"
            accept=".pdf,.docx,.txt,.md,.csv,.json,.xml,.html,.htm,.js,.ts,.tsx,.jsx,.py,.cs,.sql,.java,.php,.c,.cpp,.h,.css"
            onChange={handleUpload}
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
            className="flex items-center gap-2 rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{uploading ? 'Indexing…' : 'Upload Document'}</span>
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-6">
        <div className="mx-auto max-w-4xl space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-xl text-sm text-[var(--text-secondary)]">
              Upload documents to index chunks for semantic retrieval, inspect extracted sections, link files to projects, or compare multiple documents in chat.
            </p>
            <div className="flex items-center gap-2">
              {selectedIds.length >= 2 && (
                <button
                  type="button"
                  onClick={() => {
                    onCompareDocuments(selectedIds);
                    setSelectedIds([]);
                  }}
                  className="flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-white hover:opacity-90 whitespace-nowrap"
                >
                  <GitCompare className="h-3.5 w-3.5" />
                  <span>Compare selected ({selectedIds.length})</span>
                </button>
              )}
              {projects.length > 0 && (
                <select
                  value={filterProjectId}
                  onChange={(e) => setFilterProjectId(e.target.value)}
                  aria-label="Filter by project"
                  className="rounded-lg bg-[var(--bg-input)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none"
                >
                  <option value="all">All projects</option>
                  <option value="none">Unassigned</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {visibleDocs.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--border-strong)] p-12 text-center">
              <FileText className="mx-auto mb-3 h-8 w-8 text-[var(--text-muted)]" />
              <h2 className="text-sm font-medium text-[var(--text-primary)]">
                {documents.length === 0 ? 'No documents uploaded yet' : 'No documents in this filter'}
              </h2>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                Upload PDF, DOCX, TXT, CSV, JSON, XML, HTML, or source code files (up to 10 MB).
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              {visibleDocs.map((doc) => {
                const isExpanded = expandedDocId === doc.id;
                const chunks = chunksByDoc[doc.id] ?? [];
                return (
                  <div key={doc.id} className="p-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(doc.id)}
                          onChange={() => toggleSelect(doc.id)}
                          aria-label={`Select ${doc.filename} for comparison`}
                          className="mt-1 h-4 w-4 shrink-0 accent-[var(--accent)]"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <FileText className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                            <h3 className="truncate text-sm font-medium text-[var(--text-primary)]">
                              {doc.filename}
                            </h3>
                          </div>
                          <p className="mt-1 text-xs text-[var(--text-muted)] tabular-nums">
                            {formatBytes(doc.fileSize)} · {doc.chunkCount} chunks ·{' '}
                            {doc.charCount.toLocaleString()} chars ·{' '}
                            {new Date(doc.createdAt).toLocaleDateString()}
                          </p>
                          {doc.summary && (
                            <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                              {doc.summary}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {projects.length > 0 && (
                          <select
                            value={doc.projectId ?? ''}
                            onChange={(e) => handleAssignProject(doc.id, e.target.value)}
                            aria-label={`Link ${doc.filename} to project`}
                            className="rounded-lg bg-[var(--bg-input)] px-2 py-1.5 text-xs text-[var(--text-secondary)] focus:outline-none"
                          >
                            <option value="">No project</option>
                            {projects.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                        )}
                        <button
                          type="button"
                          onClick={() => handleToggleChunks(doc.id)}
                          className="flex items-center gap-1 rounded-lg bg-[var(--bg-input)] px-2.5 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] whitespace-nowrap"
                          title="Preview extracted chunks"
                        >
                          {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                          <span>Chunks</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onAskDocument(doc.id)}
                          className="flex items-center gap-1.5 rounded-lg bg-[var(--bg-input)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] whitespace-nowrap"
                        >
                          <MessageSquarePlus className="h-3.5 w-3.5" />
                          <span>Ask</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(doc.id)}
                          className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-red-500"
                          title="Delete document"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="mt-4 border-t border-[var(--border-subtle)] pt-3">
                        {loadingChunksId === doc.id ? (
                          <p className="text-xs text-[var(--text-muted)]">Loading extracted chunks…</p>
                        ) : chunks.length === 0 ? (
                          <p className="text-xs text-[var(--text-muted)]">No indexed chunks found.</p>
                        ) : (
                          <div className="max-h-80 space-y-2.5 overflow-y-auto pr-1">
                            {chunks.map((c) => (
                              <div
                                key={c.id}
                                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-main)] p-3 text-xs"
                              >
                                <div className="mb-1 flex items-center justify-between text-[11px] text-[var(--text-muted)] tabular-nums">
                                  <span>
                                    Chunk #{c.chunkIndex + 1} · {c.pageRef ?? 'Section'}
                                  </span>
                                  <span>~{c.tokenEstimate} tokens</span>
                                </div>
                                <p className="whitespace-pre-wrap leading-relaxed text-[var(--text-secondary)]">
                                  {c.content}
                                </p>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
