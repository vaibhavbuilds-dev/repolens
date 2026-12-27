"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  Copy,
  FileCode2,
  Info,
  Loader2,
  MessageSquarePlus,
  Send,
  Trash2,
} from "lucide-react";
import { MarkdownRenderer } from "../MarkdownRenderer";
import { ErrorBanner } from "../ErrorBanner";
import type { ErrorDetail, SourceCitation } from "@/lib/types";

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)]";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources: SourceCitation[];
  aiProvider: string | null;
  isVerified?: boolean;
  createdAt: string;
}

interface ConversationItem {
  id: string;
  title: string;
  messages: ChatMessage[];
  updatedAt: string;
}

const SUGGESTED_QUESTIONS = [
  "Explain the overall architecture.",
  "Where is authentication implemented?",
  "How does the frontend communicate with the backend?",
  "Which file handles database connections?",
  "How do I run this project locally?",
  "What happens during file upload or webhooks?",
];

export function AskView({
  projectId,
  aiStatus,
  onOpenFile,
}: {
  projectId: string;
  aiStatus: { configured: boolean; provider: string | null; model: string | null; envHint: string } | null;
  onOpenFile: (path: string, line?: number) => void;
}) {
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const [sending, setSending] = useState(false);
  const [loadingConversations, setLoadingConversations] = useState(true);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<ErrorDetail | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const loadConversations = useCallback(async () => {
    setLoadingConversations(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/conversations`);
      const data = (await res.json().catch(() => ({}))) as {
        conversations?: ConversationItem[];
        error?: ErrorDetail;
      };
      if (!res.ok) {
        setError(data.error ?? {
          code: "CONVERSATIONS_LOAD_FAILED",
          message: "Could not load your conversation history.",
          recoveryAction: "Retry loading the conversation list.",
          retryable: true,
        });
        return;
      }
      const list = data.conversations ?? [];
      setConversations(list);
      setActiveConvId((prev) => prev ?? list[0]?.id ?? null);
    } catch {
      setError({
        code: "NETWORK_ERROR",
        message: "Failed to load conversation history.",
        recoveryAction: "Check your connection and retry.",
        retryable: true,
      });
    } finally {
      setLoadingConversations(false);
    }
  }, [projectId]);

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [conversations, activeConvId, sending]);

  const activeConversation =
    conversations.find((c) => c.id === activeConvId) ?? null;

  async function submitQuestion(text: string) {
    const q = text.trim();
    if (!q || sending) return;
    setSending(true);
    setError(null);

    try {
      const res = await fetch(`/api/projects/${projectId}/ask`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: q,
          conversationId: activeConvId ?? undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        conversationId?: string;
        assistantMessage?: ChatMessage;
        error?: ErrorDetail;
      };
      if (!res.ok || !data.conversationId) {
        setQuestion(q);
        setError(
          data.error ?? {
            code: "ASK_FAILED",
            message: "Unable to answer right now.",
            recoveryAction: "Your question has been kept in the input. Retry when the service is available.",
            retryable: true,
          }
        );
        return;
      }

      setQuestion("");
      setActiveConvId(data.conversationId);
      await loadConversations();
    } catch {
      setQuestion(q);
      setError({
        code: "NETWORK_ERROR",
        message: "Failed to reach the server.",
        recoveryAction: "Your question has been kept in the input. Check your connection and retry.",
        retryable: true,
      });
    } finally {
      setSending(false);
    }
  }

  async function handleDeleteConversation(convId: string) {
    if (deletingId) return;
    setDeletingId(convId);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/conversations/${convId}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        setError({
          code: "DELETE_CONVERSATION_FAILED",
          message: "Could not delete this conversation.",
          recoveryAction: "Refresh the conversation list and try again.",
          retryable: true,
        });
        return;
      }
      setConversations((prev) => prev.filter((conversation) => conversation.id !== convId));
      if (activeConvId === convId) setActiveConvId(null);
    } catch {
      setError({
        code: "NETWORK_ERROR",
        message: "Failed to delete the conversation.",
        recoveryAction: "Check your connection and try again.",
        retryable: true,
      });
    } finally {
      setDeletingId(null);
    }
  }

  async function handleCopyAnswer(msg: ChatMessage) {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedId(msg.id);
      window.setTimeout(() => setCopiedId(null), 1500);
    } catch {
      setError({
        code: "CLIPBOARD_UNAVAILABLE",
        message: "Could not copy this answer.",
        recoveryAction: "Select the answer text and copy it manually.",
        retryable: false,
      });
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-3 sm:p-4 md:flex-row">
      {/* Conversation History Sidebar */}
      <aside className="rl-panel rl-panel-flush flex max-h-44 w-full shrink-0 flex-col overflow-hidden rounded-3xl bg-[var(--bg-surface)] md:max-h-none md:w-64">
        <div className="space-y-3 p-4 pb-2">
          <p className="rl-eyebrow text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">Conversations</p>
          <button
            type="button"
            onClick={() => {
              setActiveConvId(null);
              setError(null);
            }}
            className="rl-btn rl-btn-primary w-full"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            New Chat
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto px-2 pb-3">
          {loadingConversations ? (
            <p className="flex items-center gap-2 px-3 py-4 text-xs text-[var(--text-muted)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Loading conversations…
            </p>
          ) : conversations.length === 0 ? (
            <p className="px-3 py-4 text-xs leading-5 text-[var(--text-muted)]">
              No conversations yet.
            </p>
          ) : (
            conversations.map((c) => (
              <div
                key={c.id}
                className={`group flex items-center justify-between gap-1 rounded-full py-1 pl-3.5 pr-1.5 text-xs transition-colors ${
                  c.id === activeConvId
                    ? "bg-[var(--bg-subtle)] font-semibold text-[var(--accent)] shadow-[inset_2px_0_0_var(--accent)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                }`}
              >
                <button
                  type="button"
                  aria-current={c.id === activeConvId ? "true" : undefined}
                  onClick={() => setActiveConvId(c.id)}
                  className={`min-w-0 flex-1 truncate rounded-full py-1 text-left ${focusRing}`}
                >
                  {c.title}
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteConversation(c.id)}
                  aria-label={`Delete conversation: ${c.title}`}
                  disabled={deletingId === c.id || sending}
                  className={`shrink-0 rounded-full p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-red-500 disabled:opacity-40 ${focusRing}`}
                >
                  {deletingId === c.id ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Trash2 className="h-3 w-3" />
                  )}
                </button>
              </div>
            ))
          )}
        </div>
      </aside>

      {/* Main Chat Pane */}
      <div className="rl-panel rl-panel-flush flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-3xl bg-[var(--bg-surface)]">
        {aiStatus && !aiStatus.configured && (
          <div className="mx-4 mt-4 flex items-start gap-2.5 rounded-3xl bg-amber-500/10 px-5 py-4 text-xs leading-5 text-amber-800 dark:text-amber-300 sm:mx-6">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <p>
              <strong>No AI provider configured:</strong> RepoLens runs in{" "}
              <strong>Deterministic Static Retrieval</strong> mode and returns verified matching source files &amp; line ranges. To enable natural-language AI synthesis, set{" "}
              <code className="font-mono">OPENAI_API_KEY</code>,{" "}
              <code className="font-mono">ANTHROPIC_API_KEY</code>, or{" "}
              <code className="font-mono">GEMINI_API_KEY</code> in <code className="font-mono">.env</code>.
            </p>
          </div>
        )}

        {/* Messages */}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-8">
          <div className="mx-auto max-w-3xl space-y-6">
            {!activeConversation || activeConversation.messages.length === 0 ? (
              <div className="py-10 text-center sm:py-14">
                <p className="rl-eyebrow text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">Evidence first</p>
                <h1 className="rl-display mt-3 text-4xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-5xl">Ask RepoLens</h1>
                <p className="mx-auto mt-4 max-w-md text-sm leading-6 text-[var(--text-secondary)]">
                  Ask questions about this repository. RepoLens shows clickable file and line references when it can verify them, and tells you when the available code is not enough.
                </p>
                <div className="mt-8 grid grid-cols-1 gap-3 text-left sm:grid-cols-2">
                  {SUGGESTED_QUESTIONS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => submitQuestion(q)}
                      className={`rounded-3xl bg-[var(--bg-subtle)] px-5 py-4 text-sm leading-6 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] ${focusRing}`}
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              activeConversation.messages.map((msg) => (
                <div
                  key={msg.id}
                  className={msg.role === "user" ? "flex justify-end" : "flex justify-start"}
                >
                  {msg.role === "user" ? (
                    <div className="max-w-[85%] rounded-3xl rounded-br-lg bg-[var(--text-primary)] px-5 py-3 text-sm leading-6 text-[var(--bg-canvas)]">
                      {msg.content}
                    </div>
                  ) : (
                    <div className="w-full min-w-0 rounded-3xl bg-[var(--bg-canvas)] p-5 sm:p-6">
                      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="rl-chip font-mono uppercase">
                            {msg.aiProvider ?? "repolens"}
                          </span>
                          <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold ${msg.isVerified
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                            : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                          }`}>
                            {msg.isVerified ? (
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <Info className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            {msg.isVerified ? "Evidence checked" : "Not verified"}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopyAnswer(msg)}
                          className="rl-chip"
                        >
                          {copiedId === msg.id ? (
                            <Check className="h-3 w-3 text-emerald-500" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          Copy
                        </button>
                      </div>

                      <MarkdownRenderer content={msg.content} onOpenFile={onOpenFile} />

                      {msg.sources && msg.sources.length > 0 ? (
                        <div className="mt-6">
                          <p className="rl-eyebrow text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)] mb-3">
                            Verified Source References ({msg.sources.length})
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {msg.sources.map((src, idx) => (
                              <button
                                key={`${src.filePath}-${src.startLine}-${idx}`}
                                type="button"
                                onClick={() => onOpenFile(src.filePath, src.startLine)}
                                className="rl-citation text-left font-medium"
                              >
                                <FileCode2 className="h-3.5 w-3.5 shrink-0" />
                                {src.filePath}
                                {src.startLine ? `:${src.startLine}` : ""}
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <p className="mt-5 rounded-2xl bg-amber-500/10 px-4 py-3 text-xs leading-5 text-amber-800 dark:text-amber-300">
                          No source citation was verified for this response. Treat repository-specific details as unconfirmed.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}

            {sending && (
              <div role="status" aria-live="polite" className="flex items-center gap-2.5 rounded-full bg-[var(--bg-canvas)] px-5 py-3 text-xs text-[var(--text-muted)]">
                <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
                Retrieving repository evidence…
              </div>
            )}

            {error && (
              <ErrorBanner
                error={error}
                onRetry={question.trim() ? () => submitQuestion(question) : loadConversations}
              />
            )}
            <div ref={bottomRef} />
          </div>
        </div>

        {/* Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitQuestion(question);
          }}
          className="px-4 pb-4 pt-2 sm:px-6 sm:pb-6"
        >
          <div className="mx-auto flex max-w-3xl items-center gap-2.5">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              disabled={sending}
              aria-label="Ask a question about this repository"
              placeholder="Ask about this repository's code, routes, auth, database, or setup…"
              className="rl-input min-w-0 flex-1 rounded-full"
            />
            <button
              type="submit"
              disabled={sending || !question.trim()}
              aria-label="Send question"
              className="rl-btn rl-btn-primary shrink-0 disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              <span className="hidden sm:inline">Ask</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
