import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckSquare,
  Copy,
  FileText,
  Loader2,
  Pencil,
  RefreshCw,
  RotateCcw,
  Scale,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  AIAnalyzeResponse,
  ChatMessageItem,
  ExtractedCaseData,
} from '../types/case';
import {
  ApiRequestError,
  NonJsonResponseError,
  parseJsonResponseSafe,
} from '../utils/safeFetchJson';

interface AIIntakeWorkspaceProps {
  jurisdiction: string;
  onJurisdictionChange: (value: string) => void;
  messages: ChatMessageItem[];
  onMessagesChange: React.Dispatch<React.SetStateAction<ChatMessageItem[]>>;
  extractedCase: ExtractedCaseData | null;
  onExtractedCaseChange: (data: ExtractedCaseData | null) => void;
  onProceedToFile: (data: ExtractedCaseData) => void;
}

const JURISDICTIONS = [
  'India (BNS / BNSS / IT Act / Consumer Protection)',
  'United States (Federal & State Statutes)',
  'United Kingdom (England & Wales Law)',
];

const QUICK_SCENARIOS = [
  {
    label: 'Online UPI / Bank Fraud',
    prompt:
      'Someone posing as a bank KYC officer tricked me into approving a UPI collect request of Rs. 42,000 two hours ago. I have the transaction UTR number and caller phone number.',
  },
  {
    label: 'Workplace Harassment (POSH)',
    prompt:
      'My senior manager has been making repeated inappropriate remarks and sending late-night intimidating messages after work hours despite my clear objections.',
  },
  {
    label: 'Cyberstalking & Online Harassment',
    prompt:
      'An unknown account has been repeatedly messaging threats, morphed photos, and defamatory comments to me and my contacts on social media over the past week.',
  },
  {
    label: 'Security Deposit Withheld',
    prompt:
      'My landlord is refusing to return my Rs. 85,000 rental security deposit even though I vacated the flat 45 days ago and handed over all keys without any damage.',
  },
  {
    label: 'Unpaid Salary & Relieving Letter',
    prompt:
      'My former employer has withheld my last two months of salary and is refusing to issue my relieving letter after I served the full 30-day notice period.',
  },
  {
    label: 'Defective Appliance Refund Refusal',
    prompt:
      'I bought a refrigerator online 3 weeks ago that stopped cooling on day 4. The brand service center declared it defective, yet the seller is refusing a replacement or refund.',
  },
];

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to execCommand copy below
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

function formatCaseBriefForCopy(brief: ExtractedCaseData): string {
  const sectionsText = brief.legalSections
    .map((s) => `- ${s.code} (${s.title}): ${s.relevance}`)
    .join('\n');
  const evidenceText = brief.evidenceChecklist.map((e) => `- ${e}`).join('\n');
  const planText = brief.actionPlan.map((step, i) => `${i + 1}. ${step}`).join('\n');

  return [
    `CASE TITLE: ${brief.title}`,
    `CATEGORY: ${brief.category} | URGENCY: ${brief.urgency}`,
    `RECOMMENDED ROUTE: ${brief.recommendedAuthority === 'both' ? 'Police & Lawyer' : brief.recommendedAuthority}`,
    `DATE: ${brief.incidentDate} | LOCATION: ${brief.location}`,
    '',
    'SUMMARY OF FACTS:',
    brief.summary,
    '',
    'APPLICABLE LEGAL SECTIONS:',
    sectionsText,
    '',
    'EVIDENCE CHECKLIST:',
    evidenceText,
    '',
    'RECOMMENDED ACTION PLAN:',
    planText,
    '',
    'FORMAL COMPLAINT DRAFT:',
    brief.formalDraft,
  ].join('\n');
}

export const AIIntakeWorkspace: React.FC<AIIntakeWorkspaceProps> = ({
  jurisdiction,
  onJurisdictionChange,
  messages,
  onMessagesChange,
  extractedCase,
  onExtractedCaseChange,
  onProceedToFile,
}) => {
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [streamingReplyId, setStreamingReplyId] = useState<string | null>(null);
  const [retryStatusMsg, setRetryStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  // Copy & Edit states
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');

  const threadRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (copyTimerRef.current) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const scrollThreadToBottom = () => {
    window.requestAnimationFrame(() => {
      if (threadRef.current) {
        threadRef.current.scrollTop = threadRef.current.scrollHeight;
      }
    });
  };

  const handleCopy = async (id: string, text: string) => {
    const ok = await copyTextToClipboard(text);
    if (!ok) return;
    setCopiedId(id);
    if (copyTimerRef.current) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedId((prev) => (prev === id ? null : prev));
    }, 1800);
  };

  const upsertStreamingAssistantMessage = (
    assistantId: string,
    patch: Partial<ChatMessageItem> & { text: string }
  ) => {
    onMessagesChange((prev) => {
      const idx = prev.findIndex((m) => m.id === assistantId);
      if (idx === -1) {
        return [
          ...prev,
          {
            id: assistantId,
            role: 'assistant',
            text: patch.text,
            isEmergency: patch.isEmergency,
            emergencyNote: patch.emergencyNote,
          },
        ];
      }
      const next = [...prev];
      next[idx] = { ...next[idx], ...patch };
      return next;
    });
  };

  const requestAnalysis = async (conversation: ChatMessageItem[]) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setErrorMsg(null);
    setRetryStatusMsg(null);
    setLoading(true);
    const assistantId = `a_${Date.now()}`;
    setStreamingReplyId(assistantId);
    scrollThreadToBottom();

    let analysisCompleted = false;

    const applyCompletedAnalysis = (data: AIAnalyzeResponse) => {
      analysisCompleted = true;
      upsertStreamingAssistantMessage(assistantId, {
        text: data.assistantReply || '',
        isEmergency: Boolean(data.isEmergency),
        emergencyNote: data.emergencyNote || '',
      });
      if (data.extractedCase) {
        onExtractedCaseChange(data.extractedCase);
      }
      scrollThreadToBottom();
    };

    const requestStandardJson = async () => {
      const jsonResponse = await fetch('/api/ai/analyze-chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        signal: controller.signal,
        body: JSON.stringify({
          jurisdiction,
          messages: conversation.map((m) => ({ role: m.role, text: m.text })),
        }),
      });
      const data = await parseJsonResponseSafe<AIAnalyzeResponse>(
        jsonResponse,
        'Unable to analyze your complaint right now.'
      );
      applyCompletedAnalysis(data);
    };

    const runSingleAttempt = async () => {
      const response = await fetch('/api/ai/analyze-chat?stream=1', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream, application/json',
        },
        signal: controller.signal,
        body: JSON.stringify({
          jurisdiction,
          messages: conversation.map((m) => ({ role: m.role, text: m.text })),
        }),
      });

      const contentType = response.headers.get('content-type') || '';

      if (contentType.includes('text/event-stream') && response.body && response.ok) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let sseBuffer = '';
        let streamCompleted = false;

        const processEventBlock = (block: string) => {
          const lines = block.split('\n');
          let eventName = 'message';
          const dataLines: string[] = [];

          for (const line of lines) {
            if (line.startsWith('event:')) {
              eventName = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              dataLines.push(line.slice(5).trim());
            }
          }

          if (dataLines.length === 0) return;
          const rawData = dataLines.join('\n');
          let parsed: Partial<AIAnalyzeResponse> & {
            error?: string;
            retryAfterSeconds?: number;
            isDailyQuota?: boolean;
          };
          try {
            parsed = JSON.parse(rawData) as Partial<AIAnalyzeResponse> & {
              error?: string;
              retryAfterSeconds?: number;
              isDailyQuota?: boolean;
            };
          } catch {
            return;
          }

          if (eventName === 'reply' && typeof parsed.assistantReply === 'string') {
            upsertStreamingAssistantMessage(assistantId, {
              text: parsed.assistantReply,
            });
            scrollThreadToBottom();
          } else if (eventName === 'complete') {
            streamCompleted = true;
            analysisCompleted = true;
            upsertStreamingAssistantMessage(assistantId, {
              text: parsed.assistantReply || '',
              isEmergency: Boolean(parsed.isEmergency),
              emergencyNote: parsed.emergencyNote || '',
            });
            if (parsed.extractedCase) {
              onExtractedCaseChange(parsed.extractedCase);
            }
            scrollThreadToBottom();
          } else if (eventName === 'error') {
            throw new ApiRequestError(
              parsed.error || 'Unable to analyze your complaint right now.',
              parsed.isDailyQuota ? 429 : 503,
              parsed.retryAfterSeconds,
              parsed.isDailyQuota
            );
          }
        };

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          sseBuffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');

          let separatorIdx = sseBuffer.indexOf('\n\n');
          while (separatorIdx !== -1) {
            const eventBlock = sseBuffer.slice(0, separatorIdx).trim();
            sseBuffer = sseBuffer.slice(separatorIdx + 2);
            if (eventBlock) {
              processEventBlock(eventBlock);
            }
            separatorIdx = sseBuffer.indexOf('\n\n');
          }
        }

        if (sseBuffer.trim()) {
          processEventBlock(sseBuffer.trim());
        }

        if (!streamCompleted) {
          await requestStandardJson();
        }
      } else {
        try {
          const data = await parseJsonResponseSafe<AIAnalyzeResponse>(
            response,
            'Unable to analyze your complaint right now.'
          );
          applyCompletedAnalysis(data);
        } catch (parseErr) {
          if (parseErr instanceof NonJsonResponseError && parseErr.isHtml) {
            await requestStandardJson();
          } else {
            throw parseErr;
          }
        }
      }
    };

    try {
      const maxAutoRetries = 1;
      for (let retryIdx = 0; retryIdx <= maxAutoRetries; retryIdx += 1) {
        try {
          await runSingleAttempt();
          setRetryStatusMsg(null);
          break;
        } catch (attemptErr) {
          if (controller.signal.aborted) return;

          const isRetryableTransient =
            !analysisCompleted &&
            attemptErr instanceof ApiRequestError &&
            (attemptErr.status === 429 || attemptErr.status === 503) &&
            !attemptErr.isDailyQuota &&
            retryIdx < maxAutoRetries;

          if (!isRetryableTransient) {
            throw attemptErr;
          }

          onMessagesChange((prev) => prev.filter((m) => m.id !== assistantId));
          const waitSec = Math.min(Math.max(attemptErr.retryAfterSeconds ?? 3, 2), 6);
          setRetryStatusMsg(
            `AI service is briefly busy — retrying automatically in ${waitSec}s...`
          );
          await new Promise<void>((resolve, reject) => {
            const timer = window.setTimeout(() => {
              controller.signal.removeEventListener('abort', onAbort);
              resolve();
            }, waitSec * 1000);
            const onAbort = () => {
              window.clearTimeout(timer);
              reject(new DOMException('Aborted', 'AbortError'));
            };
            controller.signal.addEventListener('abort', onAbort, { once: true });
          });
          setRetryStatusMsg(null);
        }
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      if (!analysisCompleted) {
        onMessagesChange((prev) => prev.filter((m) => m.id !== assistantId));
      }
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Network error while contacting legal analysis service.'
      );
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setRetryStatusMsg(null);
      setLoading(false);
      setStreamingReplyId(null);
    }
  };

  const sendMessage = async (textToSend: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed || loading) return;

    const userMessage: ChatMessageItem = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: trimmed,
    };

    const nextMessages = [...messages, userMessage];
    setEditingMessageId(null);
    setEditDraft('');
    onMessagesChange(nextMessages);
    setInput('');
    await requestAnalysis(nextMessages);
  };

  const handleStartEdit = (msg: ChatMessageItem) => {
    if (loading) return;
    setEditingMessageId(msg.id);
    setEditDraft(msg.text);
    setErrorMsg(null);
  };

  const handleCancelEdit = () => {
    setEditingMessageId(null);
    setEditDraft('');
  };

  const handleSaveEdit = async (messageId: string) => {
    const trimmed = editDraft.trim();
    if (!trimmed || loading) return;

    const idx = messages.findIndex((m) => m.id === messageId);
    if (idx === -1) return;

    // Keep conversation history up to the edited user message, then regenerate AI guidance
    const truncatedHistory: ChatMessageItem[] = [
      ...messages.slice(0, idx),
      {
        ...messages[idx],
        text: trimmed,
      },
    ];

    setEditingMessageId(null);
    setEditDraft('');
    onMessagesChange(truncatedHistory);
    await requestAnalysis(truncatedHistory);
  };

  const handleResetChat = () => {
    abortRef.current?.abort();
    setLoading(false);
    setStreamingReplyId(null);
    setErrorMsg(null);
    setEditingMessageId(null);
    setEditDraft('');
    onMessagesChange([]);
    onExtractedCaseChange(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  return (
    <div className="space-y-8">
      {/* Editorial Hero Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="lg:col-span-7 p-8 lg:p-10 flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
              <span>Citizen Legal Intake</span>
              <span aria-hidden="true">·</span>
              <span>Statutory Triage</span>
              <span aria-hidden="true">·</span>
              <span>Authority Routing</span>
            </div>
            <h1 className="text-3xl lg:text-4xl font-bold tracking-tight text-slate-900 dark:text-white leading-tight [text-wrap:balance]">
              Understand your legal rights and file structured complaints with confidence
            </h1>
            <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
              Describe your issue in plain language. Case Assist identifies applicable statutory
              sections, prepares an evidence checklist, drafts a formal complaint, and connects
              you with verified lawyers or police liaison desks.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-slate-100 dark:border-slate-800">
            <div>
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Step 01</div>
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                Describe the Incident
              </div>
            </div>
            <div>
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Step 02</div>
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                Review Legal Sections
              </div>
            </div>
            <div>
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Step 03</div>
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                File & Track Resolution
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 relative min-h-[240px] lg:min-h-full bg-slate-900">
          {!heroImgFailed ? (
            <img
              src="/src/assets/images/hero_civic_justice_1796579461292.jpg"
              alt="Civic courthouse and legal assistance atrium"
              referrerPolicy="no-referrer"
              onError={() => setHeroImgFailed(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-slate-900 text-slate-300 p-8">
              <div className="text-center space-y-2">
                <Scale className="w-8 h-8 mx-auto text-indigo-400" />
                <div className="text-sm font-semibold">Case Assist Legal Center</div>
              </div>
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/35 to-transparent flex items-end p-6">
            <div className="text-white space-y-1">
              <div className="text-xs font-medium text-slate-300">
                Informational Legal Guidance
              </div>
              <div className="text-sm font-semibold">
                Structured preparation for FIRs, legal notices, and consumer filings
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Main 2-Column Workbench */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: AI Legal Intake Chat */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                AI Legal Assistant
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Describe what happened, edit your prompt anytime, or copy AI guidance.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <label
                htmlFor="jurisdiction-select"
                className="text-xs font-medium text-slate-600 dark:text-slate-400"
              >
                Jurisdiction
              </label>
              <select
                id="jurisdiction-select"
                value={jurisdiction}
                onChange={(e) => onJurisdictionChange(e.target.value)}
                className="text-xs font-medium text-slate-800 dark:text-slate-100 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {JURISDICTIONS.map((j) => (
                  <option key={j} value={j}>
                    {j}
                  </option>
                ))}
              </select>
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={handleResetChat}
                  title="Start a new chat"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  New Chat
                </button>
              )}
            </div>
          </div>

          {/* Scenario Starters */}
          {messages.length === 0 && (
            <div className="px-6 pt-5 pb-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2.5">
                Common issues to explore
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pb-3">
                {QUICK_SCENARIOS.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => void sendMessage(item.prompt)}
                    className="text-left p-3 bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg hover:border-indigo-500 dark:hover:border-indigo-400 hover:bg-indigo-50/30 dark:hover:bg-slate-800 transition-colors group"
                  >
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 group-hover:text-indigo-700 dark:group-hover:text-indigo-300">
                      {item.label}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                      {item.prompt}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Conversation Thread */}
          <div
            ref={threadRef}
            className="p-6 space-y-4 min-h-[340px] max-h-[540px] overflow-y-auto"
          >
            {messages.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <Scale className="w-7 h-7 text-slate-400 dark:text-slate-500 mx-auto" />
                <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                  Start by describing your situation below or choose an example above.
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  Case Assist extracts applicable legal sections, urgency level, and a ready-to-file
                  complaint brief on the right panel.
                </p>
              </div>
            ) : (
              messages.map((msg) => {
                const isUser = msg.role === 'user';
                const isEditing = isUser && editingMessageId === msg.id;
                const isCopied = copiedId === msg.id;
                const isStreamingThis = msg.id === streamingReplyId && loading;

                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                  >
                    <div className="text-[11px] font-medium text-slate-400 dark:text-slate-500 mb-1">
                      {isUser ? 'You' : 'Case Assist AI'}
                    </div>

                    {msg.isEmergency && msg.emergencyNote && (
                      <div className="mb-2 w-full bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800/80 rounded-lg p-3.5 flex items-start gap-2.5 text-red-900 dark:text-red-200">
                        <AlertTriangle className="w-4 h-4 text-red-700 dark:text-red-400 shrink-0 mt-0.5" />
                        <div className="text-xs leading-relaxed">
                          <span className="font-semibold block mb-0.5">
                            Immediate Action Recommended
                          </span>
                          {msg.emergencyNote}
                        </div>
                      </div>
                    )}

                    {isEditing ? (
                      <div className="w-full max-w-[92%] bg-slate-50 dark:bg-slate-800/90 border border-indigo-300 dark:border-indigo-700 rounded-xl p-3 space-y-2.5">
                        <textarea
                          rows={3}
                          autoFocus
                          value={editDraft}
                          onChange={(e) => setEditDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey) {
                              e.preventDefault();
                              void handleSaveEdit(msg.id);
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              handleCancelEdit();
                            }
                          }}
                          aria-label="Edit your legal chat message"
                          className="w-full resize-y bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={handleCancelEdit}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                          >
                            <X className="w-3.5 h-3.5" />
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={loading || !editDraft.trim()}
                            onClick={() => void handleSaveEdit(msg.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                          >
                            <Send className="w-3.5 h-3.5" />
                            Save & Re-send
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div
                          className={`rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-line max-w-[92%] ${
                            isUser
                              ? 'bg-indigo-600 text-white'
                              : 'bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100'
                          }`}
                        >
                          {msg.text}
                          {isStreamingThis && (
                            <span
                              aria-hidden="true"
                              className="inline-block w-1.5 h-3.5 ml-1 align-middle bg-indigo-500 dark:bg-indigo-400 animate-pulse"
                            />
                          )}
                        </div>

                        {!isStreamingThis && (
                          <div className="mt-1.5 flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleCopy(msg.id, msg.text)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md transition-colors"
                            >
                              {isCopied ? (
                                <>
                                  <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                                  <span className="text-emerald-700 dark:text-emerald-300">
                                    Copied
                                  </span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>

                            {isUser && (
                              <button
                                type="button"
                                disabled={loading}
                                onClick={() => handleStartEdit(msg)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-indigo-700 dark:hover:text-indigo-300 bg-slate-50 dark:bg-slate-800/70 hover:bg-indigo-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                              >
                                <Pencil className="w-3 h-3" />
                                <span>Edit</span>
                              </button>
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })
            )}

            {loading && !messages.some((m) => m.id === streamingReplyId) && (
              <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400 py-2">
                <Loader2 className="w-4 h-4 animate-spin text-indigo-600 dark:text-indigo-400" />
                {retryStatusMsg || 'Analyzing statutory sections and complaint structure...'}
              </div>
            )}

            {errorMsg && (
              <div className="bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-lg p-3 text-xs text-red-800 dark:text-red-200 flex items-center justify-between gap-3">
                <span>{errorMsg}</span>
                {messages.length > 0 && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void requestAnalysis(messages)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white dark:bg-slate-900 border border-red-200 dark:border-red-700 text-red-800 dark:text-red-200 font-semibold hover:bg-red-100 dark:hover:bg-red-900/50 transition-colors whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Retry
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Input Bar */}
          <form
            onSubmit={handleSubmit}
            className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 rounded-b-xl flex items-end gap-3"
          >
            <textarea
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void sendMessage(input);
                }
              }}
              placeholder="Describe what happened, approximate date, city/platform, and parties involved..."
              className="flex-1 resize-none bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg shadow-sm disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
            >
              <Send className="w-4 h-4" />
              Analyze
            </button>
          </form>
        </div>

        {/* Right: Structured Legal Brief Panel */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Structured Case Brief
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Auto-populated from your AI consultation
              </p>
            </div>
            {extractedCase && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void handleCopy('case_brief', formatCaseBriefForCopy(extractedCase))
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
                >
                  {copiedId === 'case_brief' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span className="text-emerald-700 dark:text-emerald-300">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy Brief</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => onProceedToFile(extractedCase)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-900/70 transition-colors whitespace-nowrap shrink-0"
                >
                  Review & File
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {!extractedCase ? (
            <div className="py-12 text-center space-y-2.5">
              <FileText className="w-7 h-7 text-slate-300 dark:text-slate-600 mx-auto" />
              <div className="text-sm font-medium text-slate-700 dark:text-slate-200">
                No case brief extracted yet
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto leading-relaxed">
                Once you describe your issue, applicable legal sections, evidence checklist,
                and authority routing will appear here.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mb-1.5">
                  <span>{extractedCase.category}</span>
                  <span aria-hidden="true">·</span>
                  <span
                    className={`font-semibold ${
                      extractedCase.urgency === 'Emergency' || extractedCase.urgency === 'High'
                        ? 'text-red-700 dark:text-red-400'
                        : 'text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    Urgency: {extractedCase.urgency}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="capitalize">
                    Route:{' '}
                    {extractedCase.recommendedAuthority === 'both'
                      ? 'Police & Lawyer'
                      : extractedCase.recommendedAuthority}
                  </span>
                </div>
                <h3 className="text-lg font-semibold text-slate-900 dark:text-white leading-snug">
                  {extractedCase.title}
                </h3>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Date: {extractedCase.incidentDate} · Location: {extractedCase.location}
                </div>
              </div>

              <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                  Applicable Legal Sections
                </div>
                <div className="space-y-2.5">
                  {extractedCase.legalSections.map((sec, idx) => (
                    <div
                      key={`${sec.code}-${idx}`}
                      className="p-3 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg"
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-mono-tabular text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                          {sec.code}
                        </span>
                        <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                          {sec.title}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                        {sec.relevance}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                  Evidence Checklist
                </div>
                <ul className="space-y-1.5">
                  {extractedCase.evidenceChecklist.map((item, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300"
                    >
                      <CheckSquare className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                  Recommended Action Plan
                </div>
                <ol className="space-y-1.5 list-decimal list-inside text-xs text-slate-700 dark:text-slate-300">
                  {extractedCase.actionPlan.map((step, idx) => (
                    <li key={idx} className="leading-relaxed">
                      {step}
                    </li>
                  ))}
                </ol>
              </div>

              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                  <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <span>Informational guidance only</span>
                </div>
                <button
                  type="button"
                  onClick={() => onProceedToFile(extractedCase)}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg shadow-sm transition-colors whitespace-nowrap shrink-0"
                >
                  Prepare Formal Filing
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
