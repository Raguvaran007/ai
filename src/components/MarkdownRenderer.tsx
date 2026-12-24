import { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Highlight, themes } from 'prism-react-renderer';
import { Check, ChevronDown, ChevronUp, Code2, Copy, Download, Eye, PanelRightOpen } from 'lucide-react';

const LANG_ALIASES: Record<string, string> = {
  ts: 'typescript',
  tsx: 'tsx',
  js: 'javascript',
  jsx: 'jsx',
  py: 'python',
  cs: 'csharp',
  'c#': 'csharp',
  sh: 'bash',
  shell: 'bash',
  yml: 'yaml',
  md: 'markdown',
  htm: 'markup',
  html: 'markup',
  xml: 'markup',
  svg: 'markup',
};

function useIsDarkMode(): boolean {
  const [isDark, setIsDark] = useState(() =>
    typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : true
  );
  useEffect(() => {
    const observer = new MutationObserver(() => {
      setIsDark(document.documentElement.classList.contains('dark'));
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);
  return isDark;
}

function buildPreviewDoc(language: string, code: string): string {
  const lower = language.toLowerCase();
  if (lower === 'svg' || (lower === 'xml' && code.trim().startsWith('<svg'))) {
    return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:16px;display:flex;align-items:center;justify-content:center;min-height:100%;box-sizing:border-box;background:#ffffff;font-family:system-ui,sans-serif;}svg{max-width:100%;height:auto;}</style></head><body>${code}</body></html>`;
  }
  return code;
}

function CodeBlock({
  language,
  code,
  onOpenInCanvas,
}: {
  language: string;
  code: string;
  onOpenInCanvas?: (code: string, language: string) => void;
}) {
  const isDark = useIsDarkMode();
  const [copied, setCopied] = useState(false);
  const [viewMode, setViewMode] = useState<'code' | 'preview'>('code');
  const lines = code.split('\n').length;
  const [expanded, setExpanded] = useState(lines <= 28);

  const lowerLang = (language || '').toLowerCase();
  const isPreviewable =
    lowerLang === 'svg' ||
    lowerLang === 'html' ||
    (lowerLang === 'xml' && code.trim().startsWith('<svg'));
  const prismLang = LANG_ALIASES[lowerLang] ?? (lowerLang || 'typescript');

  const handleCopy = async () => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = () => {
    const extMap: Record<string, string> = {
      typescript: 'ts',
      ts: 'ts',
      tsx: 'tsx',
      javascript: 'js',
      js: 'js',
      jsx: 'jsx',
      python: 'py',
      py: 'py',
      sql: 'sql',
      csharp: 'cs',
      cs: 'cs',
      java: 'java',
      html: 'html',
      svg: 'svg',
      css: 'css',
      json: 'json',
      xml: 'xml',
      php: 'php',
      c: 'c',
      cpp: 'cpp',
      bash: 'sh',
      sh: 'sh',
    };
    const ext = extMap[lowerLang] ?? 'txt';
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `snippet.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--code-bg)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3.5 py-2 text-xs text-[var(--text-secondary)]">
        <span className="font-mono">
          {language || 'text'} · {lines} lines
        </span>
        <div className="flex items-center gap-1">
          {isPreviewable && (
            <div className="mr-1 flex items-center rounded-md bg-[var(--bg-input)] p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('code')}
                className={`flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  viewMode === 'code'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Code2 className="h-3 w-3" />
                <span>Code</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('preview')}
                className={`flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  viewMode === 'preview'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Eye className="h-3 w-3" />
                <span>Preview</span>
              </button>
            </div>
          )}
          {lines > 28 && viewMode === 'code' && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="flex items-center gap-1 rounded-md px-2 py-1 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] transition-colors whitespace-nowrap shrink-0"
              title={expanded ? 'Collapse code' : 'Expand code'}
            >
              {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              {expanded ? 'Collapse' : 'Expand'}
            </button>
          )}
          <button
            type="button"
            onClick={handleDownload}
            className="flex items-center gap-1 rounded-md px-2 py-1 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] transition-colors whitespace-nowrap shrink-0"
            title="Download code"
          >
            <Download className="h-3.5 w-3.5" />
          </button>
          {onOpenInCanvas && (
            <button
              type="button"
              onClick={() => onOpenInCanvas(code, language || 'text')}
              className="flex items-center gap-1 rounded-md px-2 py-1 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--accent)] transition-colors whitespace-nowrap shrink-0"
              title="Open in Canvas"
            >
              <PanelRightOpen className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Canvas</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleCopy}
            className="flex items-center gap-1 rounded-md px-2 py-1 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] transition-colors whitespace-nowrap shrink-0"
            title="Copy code"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
      </div>

      {isPreviewable && viewMode === 'preview' ? (
        <div className="bg-white">
          <iframe
            title="Sandboxed SVG/HTML preview"
            sandbox=""
            srcDoc={buildPreviewDoc(lowerLang, code)}
            className="h-80 w-full border-0"
          />
        </div>
      ) : (
        <div className={expanded ? 'overflow-x-auto p-3.5' : 'max-h-72 overflow-auto p-3.5'}>
          <Highlight
            theme={isDark ? themes.nightOwl : themes.github}
            code={code}
            language={prismLang}
          >
            {({ tokens, getLineProps, getTokenProps }) => (
              <pre
                className="m-0 bg-transparent p-0 font-mono text-[13px] leading-relaxed"
                style={{ backgroundColor: 'transparent' }}
              >
                {tokens.map((line, i) => (
                  <div key={i} {...getLineProps({ line })}>
                    <span className="mr-4 inline-block w-6 select-none text-right text-[11px] opacity-35 tabular-nums">
                      {i + 1}
                    </span>
                    {line.map((token, key) => (
                      <span key={key} {...getTokenProps({ token })} />
                    ))}
                  </div>
                ))}
              </pre>
            )}
          </Highlight>
        </div>
      )}
    </div>
  );
}

export function MarkdownRenderer({
  content,
  onOpenInCanvas,
}: {
  content: string;
  onOpenInCanvas?: (code: string, language: string) => void;
}) {
  return (
    <div className="md-prose break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        components={{
          a({ href, children }) {
            const safeHref = href && /^https?:\/\//i.test(href) ? href : undefined;
            if (!safeHref) return <span>{children}</span>;
            return (
              <a href={safeHref} target="_blank" rel="noopener noreferrer">
                {children}
              </a>
            );
          },
          code({ className, children, ...props }) {
            const match = /language-([\w+#-]+)/.exec(className || '');
            const text = String(children).replace(/\n$/, '');
            const isBlock = Boolean(match) || text.includes('\n');
            if (isBlock) {
              return (
                <CodeBlock
                  language={match?.[1] ?? 'text'}
                  code={text}
                  onOpenInCanvas={onOpenInCanvas}
                />
              );
            }
            return (
              <code
                className="rounded bg-[var(--bg-input)] px-1.5 py-0.5 font-mono text-[0.85em] text-[var(--text-primary)]"
                {...props}
              >
                {children}
              </code>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
