import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';

interface MarkdownRendererProps {
  content: string;
  className?: string;
}

function renderInline(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // Match inline code, bold, italic, or [Document, p. X] citations safely
  const tokenRegex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+,\s*p\.\s*\d+\])/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={`c-${keyIdx++}`}
          className="px-1.5 py-0.5 rounded bg-violet-50 dark:bg-violet-950/60 text-violet-800 dark:text-violet-200 font-mono text-[0.85em] border border-violet-200/70 dark:border-violet-800/70"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={`b-${keyIdx++}`} className="font-semibold text-slate-900 dark:text-white">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={`i-${keyIdx++}`} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    } else if (token.startsWith('[') && token.endsWith(']')) {
      nodes.push(
        <span
          key={`cit-${keyIdx++}`}
          className="inline-flex items-center px-1.5 py-0.5 mx-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-medium text-[0.85em] border border-blue-200 dark:border-blue-800"
        >
          {token}
        </span>
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="my-3 rounded-xl overflow-hidden border border-slate-800 bg-[#0B1221] text-slate-100 shadow-sm">
      <div className="px-3.5 py-2 bg-[#131D35] border-b border-slate-800 flex items-center justify-between text-xs">
        <span className="font-mono text-violet-300 uppercase tracking-wide">{lang || 'code'}</span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="p-4 overflow-x-auto text-xs leading-relaxed font-mono text-slate-100">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function MarkdownRenderer({ content, className = '' }: MarkdownRendererProps) {
  const normalized = (content || '').replace(/\r\n/g, '\n');
  const segments: Array<{ type: 'text' | 'code'; lang?: string; body: string }> = [];

  const codeFenceRegex = /```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g;
  let cursor = 0;
  let fenceMatch: RegExpExecArray | null;

  while ((fenceMatch = codeFenceRegex.exec(normalized)) !== null) {
    if (fenceMatch.index > cursor) {
      segments.push({ type: 'text', body: normalized.slice(cursor, fenceMatch.index) });
    }
    segments.push({ type: 'code', lang: fenceMatch[1] || 'text', body: fenceMatch[2].replace(/\n$/, '') });
    cursor = fenceMatch.index + fenceMatch[0].length;
  }
  if (cursor < normalized.length) {
    segments.push({ type: 'text', body: normalized.slice(cursor) });
  }

  const renderTextBlock = (block: string, blockKey: number) => {
    const lines = block.split('\n');
    const elements: React.ReactNode[] = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        i++;
        continue;
      }

      if (/^---+$|^\*\*\*+$/.test(trimmed)) {
        elements.push(<hr key={`hr-${blockKey}-${i}`} className="my-4 border-slate-200 dark:border-slate-800" />);
        i++;
        continue;
      }

      // Headings
      const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        const text = headingMatch[2];
        const cls =
          level === 1
            ? 'text-lg font-bold text-slate-900 dark:text-white mt-4 mb-2'
            : level === 2
            ? 'text-base font-bold text-slate-900 dark:text-white mt-3.5 mb-1.5'
            : 'text-sm font-semibold text-blue-700 dark:text-violet-300 mt-3 mb-1';
        elements.push(
          <div key={`h-${blockKey}-${i}`} className={cls}>
            {renderInline(text)}
          </div>
        );
        i++;
        continue;
      }

      // Markdown tables
      if (trimmed.startsWith('|') && i + 1 < lines.length && /^\|[\s:|-]+\|?$/.test(lines[i + 1].trim())) {
        const parseRow = (rowLine: string) =>
          rowLine
            .trim()
            .replace(/^\|/, '')
            .replace(/\|$/, '')
            .split('|')
            .map((cell) => cell.trim());

        const headers = parseRow(trimmed);
        i += 2; // skip header & separator row
        const rows: string[][] = [];
        while (i < lines.length && lines[i].trim().startsWith('|')) {
          rows.push(parseRow(lines[i]));
          i++;
        }
        elements.push(
          <div key={`tbl-${blockKey}-${i}`} className="my-3 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
            <table className="w-full text-xs text-start">
              <thead className="bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200">
                <tr>
                  {headers.map((h, hi) => (
                    <th key={hi} className="px-3 py-2 font-semibold">
                      {renderInline(h)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {rows.map((r, ri) => (
                  <tr key={ri} className="bg-white dark:bg-slate-950/60">
                    {r.map((cell, ci) => (
                      <td key={ci} className="px-3 py-2 text-slate-700 dark:text-slate-300">
                        {renderInline(cell)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
        continue;
      }

      // Blockquotes
      if (trimmed.startsWith('>')) {
        const quoteLines: string[] = [];
        while (i < lines.length && lines[i].trim().startsWith('>')) {
          quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
          i++;
        }
        elements.push(
          <blockquote
            key={`bq-${blockKey}-${i}`}
            className="my-2.5 ps-3.5 border-s-4 border-violet-500 bg-violet-50/70 dark:bg-violet-950/30 py-2 pe-3 rounded-e-lg text-slate-700 dark:text-slate-200 text-sm"
          >
            {renderInline(quoteLines.join(' '))}
          </blockquote>
        );
        continue;
      }

      // Unordered list
      if (/^[-*•]\s+/.test(trimmed)) {
        const items: string[] = [];
        while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
          items.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
          i++;
        }
        elements.push(
          <ul key={`ul-${blockKey}-${i}`} className="my-2 ps-5 space-y-1.5 list-disc marker:text-violet-500">
            {items.map((item, idx) => (
              <li key={idx} className="leading-relaxed">
                {renderInline(item)}
              </li>
            ))}
          </ul>
        );
        continue;
      }

      // Ordered list
      if (/^\d+\.\s+/.test(trimmed)) {
        const items: string[] = [];
        while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
          items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
          i++;
        }
        elements.push(
          <ol key={`ol-${blockKey}-${i}`} className="my-2 ps-5 space-y-1.5 list-decimal marker:font-semibold marker:text-blue-600 dark:marker:text-violet-400">
            {items.map((item, idx) => (
              <li key={idx} className="leading-relaxed">
                {renderInline(item)}
              </li>
            ))}
          </ol>
        );
        continue;
      }

      // Paragraph accumulation
      const paraLines: string[] = [];
      while (
        i < lines.length &&
        lines[i].trim() !== '' &&
        !/^(#{1,4}\s+|[-*•]\s+|\d+\.\s+|>\s?|\||---+$|\*\*\*+$)/.test(lines[i].trim())
      ) {
        paraLines.push(lines[i].trim());
        i++;
      }
      elements.push(
        <p key={`p-${blockKey}-${i}`} className="my-2 leading-relaxed">
          {renderInline(paraLines.join(' '))}
        </p>
      );
    }

    return elements;
  };

  return (
    <div dir="auto" className={`text-sm text-slate-800 dark:text-slate-100 space-y-1 break-words ${className}`}>
      {segments.map((seg, idx) =>
        seg.type === 'code' ? (
          <CodeBlock key={`cb-${idx}`} lang={seg.lang || 'code'} code={seg.body} />
        ) : (
          <React.Fragment key={`tb-${idx}`}>{renderTextBlock(seg.body, idx)}</React.Fragment>
        )
      )}
    </div>
  );
}
