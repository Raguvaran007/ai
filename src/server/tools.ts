import { create, all } from 'mathjs';
import { z } from 'zod';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { documentChunks, documents, userMemories } from '../db/schema.ts';
import { cosineSimilarity, embedTexts, lexicalOverlapScore } from './ai-client.ts';
import { getWeatherForLocation, searchLocations } from './location-weather.ts';
import { stripHtmlToText, validatePublicUrl } from './security.ts';

// Restricted mathjs instance for safe deterministic evaluation
const math = create(all, {});
const limitedEvaluate = math.evaluate;

export interface ChartSpec {
  type: 'bar' | 'line' | 'pie';
  title: string;
  xKey: string;
  yKeys: string[];
  data: Array<Record<string, string | number>>;
}

export interface ToolContext {
  userId: number;
  memoryEnabled: boolean;
  onChart?: (chart: ChartSpec) => void;
  onSource?: (source: { url: string; title: string; snippet?: string; retrievedAt: string }) => void;
}

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  timeoutMs: number;
  permission: 'read' | 'network' | 'compute';
  execute: (args: Record<string, unknown>, ctx: ToolContext) => Promise<Record<string, unknown>>;
}

export interface ToolExecutionRecord {
  name: string;
  status: 'ok' | 'error';
  summary: string;
  durationMs: number;
}

const calcSchema = z.object({
  expression: z.string().min(1).max(400),
});

const dateTimeSchema = z.object({
  timezone: z.string().max(80).optional(),
  operation: z.enum(['now', 'diff_days', 'add_days']).optional(),
  startDate: z.string().max(40).optional(),
  endDate: z.string().max(40).optional(),
  days: z.number().min(-36500).max(36500).optional(),
});

const webReaderSchema = z.object({
  url: z.string().url().max(2000),
});

const searchSchema = z.object({
  query: z.string().min(1).max(400),
  limit: z.number().int().min(1).max(8).optional(),
});

const codeCheckSchema = z.object({
  language: z.string().max(40),
  code: z.string().min(1).max(20000),
});

const chartSchema = z.object({
  type: z.enum(['bar', 'line', 'pie']),
  title: z.string().min(1).max(160),
  xKey: z.string().min(1).max(40),
  yKeys: z.array(z.string().min(1).max(40)).min(1).max(4),
  data: z.array(z.record(z.string(), z.union([z.string(), z.number()]))).min(1).max(50),
});

const currencySchema = z.object({
  amount: z.number().finite().positive().max(1_000_000_000),
  from: z.string().trim().min(3).max(3).transform((s) => s.toUpperCase()),
  to: z.string().trim().min(3).max(3).transform((s) => s.toUpperCase()),
});

const weatherSchema = z.object({
  location: z.string().trim().min(2).max(120),
});

const dataStatsSchema = z.object({
  values: z.array(z.number().finite()).min(2).max(500),
  forecastSteps: z.number().int().min(0).max(12).optional(),
  label: z.string().max(80).optional(),
});

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export const TOOL_REGISTRY: ToolDefinition[] = [
  {
    name: 'CalculatorTool',
    description:
      'Perform exact deterministic math calculations, algebra evaluation, percentages, statistics (mean, median, std, sum), matrix math, and unit conversions (e.g. "125 km to miles", "mean([10, 20, 30])", "(15% * 2400) + 120"). Always use this tool for arithmetic and numerical verification.',
    parameters: {
      type: 'object',
      properties: {
        expression: {
          type: 'string',
          description: 'A valid mathematical expression or unit conversion.',
        },
      },
      required: ['expression'],
    },
    timeoutMs: 3000,
    permission: 'compute',
    execute: async (rawArgs) => {
      const { expression } = calcSchema.parse(rawArgs);
      if (/\b(import|evaluate|parse|simplify|compile|createUnit|derivative|resolve)\b/i.test(expression)) {
        throw new Error('Unsupported math function in expression.');
      }
      const value = limitedEvaluate(expression);
      const formatted = math.format(value, { precision: 14 });
      return { expression, result: formatted, deterministic: true };
    },
  },
  {
    name: 'DateTimeTool',
    description:
      'Get the current UTC or timezone date/time, compute difference in days between two ISO dates, or add/subtract days from a date.',
    parameters: {
      type: 'object',
      properties: {
        timezone: { type: 'string', description: 'IANA timezone like Asia/Kolkata or UTC.' },
        operation: { type: 'string', enum: ['now', 'diff_days', 'add_days'] },
        startDate: { type: 'string', description: 'ISO date string YYYY-MM-DD.' },
        endDate: { type: 'string', description: 'ISO date string YYYY-MM-DD.' },
        days: { type: 'number', description: 'Number of days to add or subtract.' },
      },
    },
    timeoutMs: 2000,
    permission: 'compute',
    execute: async (rawArgs) => {
      const args = dateTimeSchema.parse(rawArgs);
      const op = args.operation ?? 'now';
      const now = new Date();
      if (op === 'now') {
        const tz = args.timezone || 'UTC';
        let formatted: string;
        try {
          formatted = new Intl.DateTimeFormat('en-US', {
            dateStyle: 'full',
            timeStyle: 'long',
            timeZone: tz,
          }).format(now);
        } catch {
          formatted = now.toISOString();
        }
        return { utcIso: now.toISOString(), timezone: tz, formatted, deterministic: true };
      }
      if (op === 'diff_days' && args.startDate && args.endDate) {
        const a = Date.parse(args.startDate);
        const b = Date.parse(args.endDate);
        if (Number.isNaN(a) || Number.isNaN(b)) throw new Error('Invalid date format.');
        const days = Math.round((b - a) / 86_400_000);
        return { startDate: args.startDate, endDate: args.endDate, diffDays: days, deterministic: true };
      }
      if (op === 'add_days' && args.startDate && typeof args.days === 'number') {
        const a = Date.parse(args.startDate);
        if (Number.isNaN(a)) throw new Error('Invalid start date format.');
        const target = new Date(a + args.days * 86_400_000);
        return {
          startDate: args.startDate,
          daysAdded: args.days,
          resultDate: target.toISOString().slice(0, 10),
          deterministic: true,
        };
      }
      return { utcIso: now.toISOString(), deterministic: true };
    },
  },
  {
    name: 'WebPageReaderTool',
    description:
      'Safely fetch and extract readable text from a single public http/https webpage. Content is untrusted external data. Blocks private networks and loopback addresses.',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Public http/https URL to read.' },
      },
      required: ['url'],
    },
    timeoutMs: 10000,
    permission: 'network',
    execute: async (rawArgs, ctx) => {
      const { url } = webReaderSchema.parse(rawArgs);
      const check = await validatePublicUrl(url);
      if (!check.safe || !check.url) {
        throw new Error(check.reason ?? 'URL blocked by network policy.');
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 9000);
      try {
        const res = await fetch(check.url.toString(), {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'User-Agent': 'VektorAssistant/1.0 (+public-reader)',
            Accept: 'text/html,text/plain;q=0.9',
          },
        });
        if (res.status >= 300 && res.status < 400) {
          const location = res.headers.get('location');
          if (location) {
            const redirectUrl = new URL(location, check.url).toString();
            const rCheck = await validatePublicUrl(redirectUrl);
            if (!rCheck.safe) throw new Error('Redirect blocked: destination is not public.');
            throw new Error(`Redirected to ${redirectUrl}. Retry with the direct URL.`);
          }
        }
        if (!res.ok) {
          throw new Error(`Upstream returned HTTP ${res.status}.`);
        }
        const contentType = res.headers.get('content-type') ?? '';
        if (!contentType.includes('text/') && !contentType.includes('json') && !contentType.includes('xml')) {
          throw new Error(`Unsupported content type: ${contentType}`);
        }
        const rawBody = (await res.text()).slice(0, 120_000);
        const titleMatch = rawBody.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim().slice(0, 160) : check.url.hostname;
        const extracted = (contentType.includes('html') ? stripHtmlToText(rawBody) : rawBody).slice(0, 8000);
        ctx.onSource?.({
          url: check.url.toString(),
          title,
          snippet: extracted.slice(0, 220),
          retrievedAt: new Date().toISOString(),
        });
        return {
          url: check.url.toString(),
          title,
          untrustedExternalData: true,
          content: extracted,
        };
      } finally {
        clearTimeout(timeout);
      }
    },
  },
  {
    name: 'MemorySearchTool',
    description:
      'Search the current user’s saved long-term preferences, project notes, and explicitly remembered facts.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search phrase to match against saved memories.' },
        limit: { type: 'number', description: 'Maximum results (1-8).' },
      },
      required: ['query'],
    },
    timeoutMs: 5000,
    permission: 'read',
    execute: async (rawArgs, ctx) => {
      if (!ctx.memoryEnabled) return { memories: [], note: 'Memory is disabled by user preference.' };
      const { query, limit = 5 } = searchSchema.parse(rawArgs);
      const rows = await db
        .select({
          id: userMemories.id,
          category: userMemories.category,
          content: userMemories.content,
          embedding: userMemories.embedding,
          updatedAt: userMemories.updatedAt,
        })
        .from(userMemories)
        .where(and(eq(userMemories.userId, ctx.userId), eq(userMemories.isActive, true)))
        .orderBy(desc(userMemories.updatedAt))
        .limit(80);

      if (rows.length === 0) return { memories: [] };
      const [qVec] = await embedTexts([query]);
      const scored = rows
        .map((row) => {
          const vecScore = qVec ? cosineSimilarity(qVec, row.embedding as number[] | null) : 0;
          const lexScore = lexicalOverlapScore(query, `${row.category} ${row.content}`);
          return {
            id: row.id,
            category: row.category,
            content: row.content,
            score: qVec ? vecScore * 0.72 + lexScore * 0.28 : lexScore,
          };
        })
        .sort((a, b) => b.score - a.score)
        .slice(0, limit);

      return { memories: scored.map(({ id, category, content }) => ({ id, category, content })) };
    },
  },
  {
    name: 'KnowledgeSearchTool',
    description:
      'Retrieve relevant passages and references from the current user’s uploaded documents and knowledge base.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Question or keywords to find in uploaded documents.' },
        limit: { type: 'number', description: 'Maximum passages to return (1-8).' },
      },
      required: ['query'],
    },
    timeoutMs: 6000,
    permission: 'read',
    execute: async (rawArgs, ctx) => {
      const { query, limit = 5 } = searchSchema.parse(rawArgs);
      const chunks = await db
        .select({
          id: documentChunks.id,
          documentId: documentChunks.documentId,
          filename: documents.filename,
          pageRef: documentChunks.pageRef,
          content: documentChunks.content,
          embedding: documentChunks.embedding,
        })
        .from(documentChunks)
        .innerJoin(documents, eq(documentChunks.documentId, documents.id))
        .where(eq(documentChunks.userId, ctx.userId))
        .limit(180);

      if (chunks.length === 0) return { passages: [], note: 'No documents have been uploaded yet.' };
      const [qVec] = await embedTexts([query]);
      const scored = chunks
        .map((chunk) => {
          const vecScore = qVec ? cosineSimilarity(qVec, chunk.embedding as number[] | null) : 0;
          const lexScore = lexicalOverlapScore(query, `${chunk.filename} ${chunk.content}`);
          return {
            documentId: chunk.documentId,
            filename: chunk.filename,
            pageRef: chunk.pageRef ?? 'Section 1',
            excerpt: chunk.content.slice(0, 1200),
            score: qVec ? vecScore * 0.75 + lexScore * 0.25 : lexScore,
          };
        })
        .filter((c) => c.score > 0.05)
        .sort((a, b) => b.score - a.score)
        .slice(0, limit);

      return {
        passages: scored.map(({ documentId, filename, pageRef, excerpt }) => ({
          documentId,
          filename,
          pageRef,
          excerpt,
        })),
      };
    },
  },
  {
    name: 'CodeAnalysisTool',
    description:
      'Perform static structural and safety analysis on a snippet of source code (balanced delimiters, common risky patterns, line count, TODOs). Never executes code.',
    parameters: {
      type: 'object',
      properties: {
        language: { type: 'string', description: 'Programming language name.' },
        code: { type: 'string', description: 'Source code snippet to inspect.' },
      },
      required: ['language', 'code'],
    },
    timeoutMs: 3000,
    permission: 'compute',
    execute: async (rawArgs) => {
      const { language, code } = codeCheckSchema.parse(rawArgs);
      const issues: string[] = [];
      const stack: string[] = [];
      const pairs: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
      const closers = new Set([')', ']', '}']);
      for (const ch of code) {
        if (ch in pairs) stack.push(pairs[ch]);
        else if (closers.has(ch)) {
          if (stack.pop() !== ch) {
            issues.push(`Unbalanced delimiter '${ch}' detected.`);
            break;
          }
        }
      }
      if (stack.length > 0) issues.push(`Unclosed delimiter(s): expecting ${stack.reverse().join(' ')}.`);
      if (/\beval\s*\(/.test(code) || /\bnew\s+Function\s*\(/.test(code)) {
        issues.push('Dynamic code execution pattern detected (eval / new Function).');
      }
      if (/dangerouslySetInnerHTML|innerHTML\s*=/.test(code)) {
        issues.push('Direct HTML injection sink detected; prefer safe escaped rendering.');
      }
      if (/\b(SELECT|INSERT|UPDATE|DELETE)\b.*\$\{|\+\s*req\./i.test(code)) {
        issues.push('Potential string-interpolated SQL query; use parameterized queries.');
      }
      const lineCount = code.split(/\r?\n/).length;
      return {
        language,
        lineCount,
        issues,
        status: issues.length === 0 ? 'no_static_issues' : 'review_recommended',
      };
    },
  },
  {
    name: 'ChartBuilderTool',
    description:
      'Emit a structured chart (bar, line, or pie) to visualize numerical data directly inside the chat response.',
    parameters: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: ['bar', 'line', 'pie'] },
        title: { type: 'string' },
        xKey: { type: 'string', description: 'Property name for category/label axis.' },
        yKeys: { type: 'array', items: { type: 'string' }, description: 'Numeric series property names.' },
        data: {
          type: 'array',
          items: { type: 'object', additionalProperties: true },
          description: 'Array of row objects.',
        },
      },
      required: ['type', 'title', 'xKey', 'yKeys', 'data'],
    },
    timeoutMs: 2000,
    permission: 'compute',
    execute: async (rawArgs, ctx) => {
      const spec = chartSchema.parse(rawArgs);
      ctx.onChart?.(spec);
      return { created: true, type: spec.type, title: spec.title, points: spec.data.length };
    },
  },
  {
    name: 'CurrencyConverterTool',
    description:
      'Convert real-world currencies using live exchange rates (e.g., USD to INR, EUR to USD) via the free Frankfurter API. Never invent exchange rates.',
    parameters: {
      type: 'object',
      properties: {
        amount: { type: 'number', description: 'Positive monetary amount to convert.' },
        from: { type: 'string', description: '3-letter ISO source currency code, e.g. USD.' },
        to: { type: 'string', description: '3-letter ISO target currency code, e.g. INR.' },
      },
      required: ['amount', 'from', 'to'],
    },
    timeoutMs: 6000,
    permission: 'network',
    execute: async (rawArgs, ctx) => {
      const { amount, from, to } = currencySchema.parse(rawArgs);
      if (from === to) {
        return { amount, from, to, converted: amount, rate: 1, date: new Date().toISOString().slice(0, 10), deterministic: true };
      }
      const url = `https://api.frankfurter.app/latest?amount=${encodeURIComponent(String(amount))}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!res.ok) {
        throw new Error(`Currency API unavailable or unsupported currency pair (${from} → ${to}).`);
      }
      const data = (await res.json()) as { date?: string; rates?: Record<string, number> };
      const converted = data.rates?.[to];
      if (typeof converted !== 'number') {
        throw new Error(`No exchange rate returned for ${from} → ${to}.`);
      }
      const rate = Number((converted / amount).toFixed(6));
      ctx.onSource?.({
        url: 'https://www.frankfurter.app/',
        title: `Frankfurter FX Rate (${from}/${to}, ${data.date || 'latest'})`,
        snippet: `1 ${from} = ${rate} ${to}`,
        retrievedAt: new Date().toISOString(),
      });
      return { amount, from, to, converted, rate, date: data.date || null, source: 'Frankfurter ECB rates', deterministic: true };
    },
  },
  {
    name: 'LocationWeatherTool',
    description:
      'Resolve any city/location to coordinates and timezone, and fetch real-time verified weather (temperature, feels-like, condition, rain probability, humidity, wind, sunrise/sunset) from Open-Meteo.',
    parameters: {
      type: 'object',
      properties: {
        location: { type: 'string', description: 'City or place name, e.g. Coimbatore, Chennai, London.' },
      },
      required: ['location'],
    },
    timeoutMs: 8000,
    permission: 'network',
    execute: async (rawArgs, ctx) => {
      const { location } = weatherSchema.parse(rawArgs);
      const matches = await searchLocations(location);
      if (!matches.length) {
        throw new Error(`Could not resolve location "${location}".`);
      }
      const place = matches[0];
      const weather = await getWeatherForLocation({
        latitude: place.latitude,
        longitude: place.longitude,
        timezone: place.timezone,
        city: place.city || place.name,
        state: place.state,
        country: place.country,
      });
      ctx.onSource?.({
        url: 'https://open-meteo.com/',
        title: `Open-Meteo Weather (${place.name})`,
        snippet: weather.ok
          ? `${weather.temperature}°C, ${weather.condition}, humidity ${weather.humidity}%`
          : place.name,
        retrievedAt: new Date().toISOString(),
      });
      return {
        place: {
          name: place.name,
          city: place.city,
          state: place.state,
          country: place.country,
          latitude: place.latitude,
          longitude: place.longitude,
          timezone: place.timezone,
        },
        weather,
        deterministic: true,
      };
    },
  },
  {
    name: 'DataStatsTool',
    description:
      'Compute exact descriptive statistics, IQR outliers, linear regression trend slope/R², and optional simple linear forecast for a numeric series.',
    parameters: {
      type: 'object',
      properties: {
        values: { type: 'array', items: { type: 'number' }, description: 'Numeric data series (2-500 points).' },
        forecastSteps: { type: 'number', description: 'Optional number of future steps to forecast (0-12).' },
        label: { type: 'string', description: 'Optional series label.' },
      },
      required: ['values'],
    },
    timeoutMs: 3000,
    permission: 'compute',
    execute: async (rawArgs) => {
      const { values, forecastSteps = 0, label } = dataStatsSchema.parse(rawArgs);
      const n = values.length;
      const sorted = [...values].sort((a, b) => a - b);
      const sum = values.reduce((acc, v) => acc + v, 0);
      const mean = sum / n;
      const median =
        n % 2 === 1 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
      const variance = values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / n;
      const stdDev = Math.sqrt(variance);
      const q1 = sorted[Math.floor((n - 1) * 0.25)];
      const q3 = sorted[Math.floor((n - 1) * 0.75)];
      const iqr = q3 - q1;
      const lowFence = q1 - 1.5 * iqr;
      const highFence = q3 + 1.5 * iqr;
      const outliers = values.filter((v) => v < lowFence || v > highFence);

      // Ordinary least squares trend line y = intercept + slope * x
      const xMean = (n - 1) / 2;
      let num = 0;
      let den = 0;
      for (let i = 0; i < n; i++) {
        num += (i - xMean) * (values[i] - mean);
        den += (i - xMean) ** 2;
      }
      const slope = den === 0 ? 0 : num / den;
      const intercept = mean - slope * xMean;
      let ssRes = 0;
      let ssTot = 0;
      for (let i = 0; i < n; i++) {
        const pred = intercept + slope * i;
        ssRes += (values[i] - pred) ** 2;
        ssTot += (values[i] - mean) ** 2;
      }
      const rSquared = ssTot === 0 ? 1 : 1 - ssRes / ssTot;
      const forecast = Array.from({ length: forecastSteps }, (_, idx) => ({
        step: n + idx + 1,
        predicted: Number((intercept + slope * (n + idx)).toFixed(4)),
      }));

      return {
        label: label || 'series',
        count: n,
        min: sorted[0],
        max: sorted[n - 1],
        range: Number((sorted[n - 1] - sorted[0]).toFixed(6)),
        sum: Number(sum.toFixed(6)),
        mean: Number(mean.toFixed(6)),
        median: Number(median.toFixed(6)),
        variance: Number(variance.toFixed(6)),
        stdDev: Number(stdDev.toFixed(6)),
        q1,
        q3,
        outliers,
        trend: {
          slope: Number(slope.toFixed(6)),
          intercept: Number(intercept.toFixed(6)),
          rSquared: Number(rSquared.toFixed(4)),
          direction: slope > 0.0001 ? 'increasing' : slope < -0.0001 ? 'decreasing' : 'flat',
        },
        ...(forecast.length > 0 ? { forecast } : {}),
        deterministic: true,
      };
    },
  },
];

export function getFunctionToolDeclarations() {
  return TOOL_REGISTRY.map((t) => ({
    type: 'function' as const,
    name: t.name,
    description: t.description,
    parameters: t.parameters,
  }));
}

export async function executeRegisteredTool(
  name: string,
  args: Record<string, unknown>,
  ctx: ToolContext
): Promise<{ output: Record<string, unknown>; record: ToolExecutionRecord }> {
  const def = TOOL_REGISTRY.find((t) => t.name === name);
  const start = Date.now();
  if (!def) {
    return {
      output: { error: `Unknown tool: ${name}` },
      record: { name, status: 'error', summary: `Tool not registered`, durationMs: 0 },
    };
  }
  try {
    const output = await withTimeout(def.execute(args, ctx), def.timeoutMs, def.name);
    const durationMs = Date.now() - start;
    const summary =
      name === 'CalculatorTool'
        ? `${String(args.expression ?? '')} = ${String(output.result ?? '')}`
        : name === 'DateTimeTool'
          ? String(output.formatted ?? output.resultDate ?? output.diffDays ?? 'Checked date/time')
          : name === 'WebPageReaderTool'
            ? `Read ${String(output.title ?? args.url ?? 'webpage')}`
            : name === 'MemorySearchTool'
              ? `Found ${Array.isArray(output.memories) ? output.memories.length : 0} memory item(s)`
              : name === 'KnowledgeSearchTool'
                ? `Found ${Array.isArray(output.passages) ? output.passages.length : 0} document passage(s)`
                : name === 'ChartBuilderTool'
                  ? `Built ${String(output.type)} chart: ${String(output.title)}`
                  : name === 'CurrencyConverterTool'
                    ? `${String(args.amount)} ${String(args.from)} = ${String(output.converted)} ${String(args.to)}`
                    : name === 'LocationWeatherTool'
                      ? `Weather for ${String((output.place as { name?: string } | undefined)?.name ?? args.location ?? 'location')}`
                      : name === 'DataStatsTool'
                        ? `Analyzed ${String(output.count ?? 0)} data point(s) (mean ${String(output.mean ?? '')})`
                        : `Analyzed ${String(output.lineCount ?? 0)} line(s)`;
    return { output, record: { name, status: 'ok', summary, durationMs } };
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Tool execution failed.';
    return {
      output: { error: msg },
      record: { name, status: 'error', summary: msg.slice(0, 120), durationMs: Date.now() - start },
    };
  }
}
