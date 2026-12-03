"use client";

import React, { useEffect, useState, useCallback } from "react";
import {
  X,
  Heart,
  Send,
  CornerDownRight,
  MessageCircle,
  Film,
  ExternalLink,
  RefreshCw,
  Hammer,
  Gem,
  Coins,
} from "lucide-react";
import type { Comment, Project } from "@/lib/types";
import { fetchComments, postComment, toggleCommentLike } from "@/lib/api";
import { formatCompact, formatRelativeTime, initialsOf, levelFromXP } from "@/lib/format";
import { getTokenBalance } from "@/lib/nearly";
import { extractXClipFromMessage } from "@/lib/social";
import { logAppError, type ParsedAppError } from "@/lib/error-logger";
import { ErrorBanner } from "./ErrorBanner";

interface CommentsDrawerProps {
  project: Project;
  onClose: () => void;
  onCommentPosted: (projectId: string, xpDelta: number) => void;
}

const QUICK_MESSAGE_CHIPS = [
  "🔥 Shipping fast",
  "💎 Holding & backing",
  "🎬 Drop next update?",
  "🛠️ Real NEAR code",
];

function collectAuthorIds(list: Comment[]): string[] {
  const seen = new Set<string>();
  const add = (id?: string) => {
    const clean = (id || "").trim().toLowerCase();
    if (/^[0-9a-f]{64}$/.test(clean) || clean.endsWith(".near")) {
      seen.add(clean);
    }
  };
  for (const c of list) {
    add(c.userId);
    for (const r of c.replies ?? []) add(r.userId);
  }
  return Array.from(seen).slice(0, 24);
}

/**
 * Crypto-Social Thread & Messaging Panel:
 * - Docked right sidebar on desktop (w-[396px]), slide-up sheet on mobile
 * - Skin-in-the-Game Badges: 🛠️ Builder, 💎 Holder / 🐋 Whale (live on-chain), LVL, and Vote Stance
 * - Supports 1-tap quick messages, nested replies, X video clip reply previews, and structured errors
 */
export function CommentsDrawer({
  project,
  onClose,
  onCommentPosted,
}: CommentsDrawerProps) {
  const [comments, setComments] = useState<Comment[]>([]);
  const [total, setTotal] = useState(project.commentsCount);
  const [sort, setSort] = useState<"top" | "newest">("top");
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState<ParsedAppError | string | null>(null);
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<{ id: string; handle: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [postErr, setPostErr] = useState<ParsedAppError | string | null>(null);
  const [holderBalances, setHolderBalances] = useState<Record<string, bigint>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setLoadErr(null);
    try {
      const res = await fetchComments(project.slug, sort);
      setComments(res.comments);
      setTotal(res.total);
    } catch (err) {
      setLoadErr(logAppError(err, "fetchComments", { slug: project.slug }));
    } finally {
      setLoading(false);
    }
  }, [project.slug, sort]);

  useEffect(() => {
    void load();
  }, [load]);

  // Batch-check live on-chain NEP-141 token holdings for Skin-in-the-Game badges
  useEffect(() => {
    const tokenAccount = project.tokenAccount?.trim();
    if (!tokenAccount || comments.length === 0) return;
    const ids = collectAuthorIds(comments).filter((id) => holderBalances[id] === undefined);
    if (ids.length === 0) return;

    let cancelled = false;
    void Promise.all(
      ids.map(async (id) => {
        const raw = await getTokenBalance(tokenAccount, id);
        let val = 0n;
        try {
          val = BigInt(raw || "0");
        } catch {
          val = 0n;
        }
        return [id, val] as const;
      }),
    ).then((pairs) => {
      if (cancelled) return;
      setHolderBalances((prev) => {
        const next = { ...prev };
        for (const [id, val] of pairs) {
          next[id] = val;
        }
        return next;
      });
    });

    return () => {
      cancelled = true;
    };
  }, [project.tokenAccount, comments, holderBalances]);

  const sendMessage = async (rawBody: string) => {
    const text = rawBody.trim();
    if (!text || submitting) return;
    setSubmitting(true);
    setPostErr(null);
    try {
      const res = await postComment(project.slug, text, replyTo?.id);
      if (replyTo) {
        setComments((prev) =>
          prev.map((c) =>
            c.id === replyTo.id
              ? {
                  ...c,
                  repliesCount: c.repliesCount + 1,
                  replies: [...(c.replies ?? []), res.comment],
                }
              : c,
          ),
        );
      } else {
        setComments((prev) => [res.comment, ...prev]);
      }
      setTotal((t) => t + 1);
      setDraft("");
      setReplyTo(null);
      onCommentPosted(project.id, res.xpDelta);
    } catch (err) {
      setPostErr(logAppError(err, "postComment", { slug: project.slug }));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await sendMessage(draft);
  };

  const handleLike = async (commentId: string, parentId?: string) => {
    try {
      const res = await toggleCommentLike(commentId);
      setComments((prev) =>
        prev.map((c) => {
          if (!parentId && c.id === commentId) {
            return { ...c, likedByMe: res.likedByMe, likesCount: res.likesCount };
          }
          if (parentId && c.id === parentId) {
            return {
              ...c,
              replies: (c.replies ?? []).map((r) =>
                r.id === commentId
                  ? { ...r, likedByMe: res.likedByMe, likesCount: res.likesCount }
                  : r,
              ),
            };
          }
          return c;
        }),
      );
    } catch (err) {
      setPostErr(logAppError(err, "toggleCommentLike", { commentId }));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/55 backdrop-blur-[2px] lg:static lg:inset-auto lg:z-20 lg:h-dvh lg:w-[396px] lg:shrink-0 lg:bg-transparent lg:backdrop-blur-none">
      {/* Mobile backdrop tap to close */}
      <div className="flex-1 lg:hidden" onClick={onClose} />

      <section className="flex h-[76dvh] w-full flex-col rounded-t-[28px] border-t-2 border-[#2A3E49] bg-[#131F24] shadow-2xl overscroll-contain lg:h-full lg:rounded-none lg:border-l-2 lg:border-t-0">
        {/* Drawer Header */}
        <div className="flex shrink-0 items-center justify-between border-b-2 border-[#20323C] px-4 py-3.5">
          <div className="flex items-center gap-2">
            <MessageCircle className="size-5 text-[#1CB0F6]" strokeWidth={2.5} />
            <div>
              <h3 className="font-display text-[17px] font-bold leading-none text-white">
                {formatCompact(total)} {total === 1 ? "Message" : "Messages"}
              </h3>
              <p className="mt-0.5 text-[10.5px] font-bold text-[#7A919E]">
                Builders &amp; Backers
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex rounded-xl border border-[#2A3E49] bg-[#0E171D] p-0.5 text-[11px] font-extrabold">
              <button
                type="button"
                onClick={() => setSort("top")}
                className={`min-h-[30px] rounded-lg px-2.5 py-1 transition ${
                  sort === "top" ? "bg-[#1CB0F6] text-[#062130]" : "text-[#9EB3BF] hover:text-white"
                }`}
              >
                Top
              </button>
              <button
                type="button"
                onClick={() => setSort("newest")}
                className={`min-h-[30px] rounded-lg px-2.5 py-1 transition ${
                  sort === "newest" ? "bg-[#1CB0F6] text-[#062130]" : "text-[#9EB3BF] hover:text-white"
                }`}
              >
                New
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close messages"
              className="flex size-9 items-center justify-center rounded-xl border border-[#2A3E49] bg-[#1A2A32] text-[#9EB3BF] transition hover:text-white"
            >
              <X className="size-4" strokeWidth={2.6} />
            </button>
          </div>
        </div>

        {/* Project mini context strip */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#20323C] bg-[#0E171D]/60 px-4 py-2 text-[11.5px] font-bold text-[#9EB3BF]">
          <div className="min-w-0 truncate">
            <span className="text-white">{project.name}</span>
            {project.ownerXHandle && (
              <span className="ml-1.5 text-[#00EC97]">@{project.ownerXHandle}</span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {project.tokenSymbol && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#FFC800]/15 px-2 py-0.5 text-[10px] font-black text-[#FFC800]">
                <Coins className="size-2.5" /> ${project.tokenSymbol}
              </span>
            )}
            <span className="rounded-full bg-[#58CC02]/15 px-2 py-0.5 text-[10px] font-black text-[#89E219]">
              AI {Math.round(project.aiJudgement?.overallScore ?? project.aiScore ?? 0)}
            </span>
          </div>
        </div>

        {/* Thread List */}
        <div className="no-scrollbar flex-1 space-y-4 overflow-y-auto px-4 py-4">
          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((k) => (
                <div key={k} className="flex animate-pulse gap-3">
                  <div className="size-9 rounded-full bg-[#20323C]" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3 w-28 rounded bg-[#20323C]" />
                    <div className="h-4 w-full rounded bg-[#20323C]" />
                  </div>
                </div>
              ))}
            </div>
          ) : loadErr ? (
            <div className="space-y-3 py-6">
              <ErrorBanner error={loadErr} />
              <button
                type="button"
                onClick={() => void load()}
                className="btn-duo btn-duo-slate h-10 w-full gap-1.5 text-[12.5px]"
              >
                <RefreshCw className="size-3.5" />
                <span>Retry loading messages</span>
              </button>
            </div>
          ) : comments.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <div className="flex size-14 items-center justify-center rounded-2xl border-2 border-[#2A3E49] bg-[#1A2A32] text-[24px]">
                💬
              </div>
              <p className="mt-3 font-display text-[17px] font-bold text-white">
                Kick off the live thread!
              </p>
              <p className="mt-1 max-w-[260px] text-[12px] font-semibold leading-relaxed text-[#9EB3BF]">
                Message the builder, share your verdict, or paste an{" "}
                <span className="text-[#1CB0F6]">𝕏 clip link</span> to drop a video reply (+10 XP).
              </p>
            </div>
          ) : (
            comments.map((c) => (
              <div key={c.id} className="space-y-2.5">
                <CommentItem
                  comment={c}
                  project={project}
                  holderBalance={holderBalances[c.userId.toLowerCase()]}
                  onLike={() => void handleLike(c.id)}
                  onReply={() => setReplyTo({ id: c.id, handle: c.authorHandle })}
                />
                {c.replies && c.replies.length > 0 && (
                  <div className="ml-10 space-y-2.5 border-l-2 border-[#20323C] pl-3">
                    {c.replies.map((r) => (
                      <CommentItem
                        key={r.id}
                        comment={r}
                        project={project}
                        holderBalance={holderBalances[r.userId.toLowerCase()]}
                        compact
                        onLike={() => void handleLike(r.id, c.id)}
                        onReply={() => setReplyTo({ id: c.id, handle: r.authorHandle })}
                      />
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        {/* Bottom Composer */}
        <form
          onSubmit={handleSubmit}
          className="shrink-0 space-y-2 border-t-2 border-[#20323C] bg-[#0E171D] px-3.5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        >
          {postErr && <ErrorBanner error={postErr} />}

          {/* Quick-Reaction Strip */}
          {!replyTo && !draft && (
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {QUICK_MESSAGE_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  disabled={submitting}
                  onClick={() => void sendMessage(chip)}
                  className="shrink-0 rounded-full border border-[#2A3E49] bg-[#131F24] px-2.5 py-1 text-[10.5px] font-extrabold text-[#B8CBD5] transition hover:border-[#58CC02] hover:text-white disabled:opacity-45"
                >
                  {chip}
                </button>
              ))}
            </div>
          )}

          {replyTo && (
            <div className="flex items-center justify-between rounded-xl bg-[#1A2A32] px-3 py-1.5 text-[11.5px] font-bold text-[#9EB3BF]">
              <span className="inline-flex items-center gap-1">
                <CornerDownRight className="size-3.5 text-[#1CB0F6]" />
                Replying to <span className="text-white">@{replyTo.handle}</span>
              </span>
              <button
                type="button"
                onClick={() => setReplyTo(null)}
                className="text-[#9EB3BF] hover:text-white"
              >
                <X className="size-3.5" />
              </button>
            </div>
          )}

          <div className="flex items-center gap-2">
            <input
              type="text"
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                if (postErr) setPostErr(null);
              }}
              maxLength={600}
              placeholder={
                replyTo
                  ? `Reply to @${replyTo.handle}...`
                  : "Message builder, drop alpha, or paste 𝕏 clip URL..."
              }
              className="h-11 min-w-0 flex-1 rounded-2xl border-2 border-[#2A3E49] bg-[#131F24] px-3.5 text-[13.5px] font-semibold text-white placeholder:text-[#6F8795] focus:border-[#58CC02] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!draft.trim() || submitting}
              className="btn-duo btn-duo-green size-11 shrink-0 disabled:opacity-45"
              aria-label="Send message"
            >
              <Send className="size-4" strokeWidth={2.8} />
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

function CommentItem({
  comment,
  project,
  holderBalance,
  compact = false,
  onLike,
  onReply,
}: {
  comment: Comment;
  project: Project;
  holderBalance?: bigint;
  compact?: boolean;
  onLike: () => void;
  onReply: () => void;
}) {
  const isBuilder =
    Boolean(comment.isBuilder) ||
    (Boolean(project.ownerUserId) &&
      comment.userId.toLowerCase() === project.ownerUserId!.toLowerCase());
  const isHolder = holderBalance !== undefined && holderBalance > 0n;
  // Treat >= 1,000,000 tokens (1e24 units at 18 decimals) as Whale / Top Holder
  const isWhale = holderBalance !== undefined && holderBalance >= 10n ** 24n;
  const clip = extractXClipFromMessage(comment.body);
  const lvl = comment.authorXp ? levelFromXP(comment.authorXp).level : null;

  return (
    <div className="flex items-start gap-2.5">
      <div
        className={`${
          compact ? "size-7 text-[10px]" : "size-9 text-[12px]"
        } flex shrink-0 items-center justify-center rounded-full border-2 border-[#0E171D] font-display font-bold text-[#0B1C04]`}
        style={{ backgroundColor: comment.authorColor || "#58CC02" }}
      >
        {initialsOf(comment.authorHandle)}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[12.5px] font-extrabold text-[#DCE8EE]">
            {comment.authorHandle}
          </span>
          {comment.authorXHandle && (
            <span className="rounded-md bg-[#1CB0F6]/15 px-1.5 py-0.5 text-[9.5px] font-extrabold text-[#7AD9FF]">
              @{comment.authorXHandle}
            </span>
          )}
          {isBuilder && (
            <span className="inline-flex items-center gap-0.5 rounded-md border border-[#00EC97]/40 bg-[#00EC97]/15 px-1.5 py-0.5 text-[9.5px] font-black uppercase tracking-wider text-[#00EC97]">
              <Hammer className="size-2.5" /> Builder
            </span>
          )}
          {isHolder && (
            <span className="inline-flex items-center gap-0.5 rounded-md border border-[#FFC800]/45 bg-[#FFC800]/15 px-1.5 py-0.5 text-[9.5px] font-black uppercase tracking-wider text-[#FFD94A]">
              <Gem className="size-2.5" /> {isWhale ? "Whale" : "Holder"}
            </span>
          )}
          {comment.userVerdict === "correct" && (
            <span className="rounded-md bg-[#58CC02]/20 px-1.5 py-0.5 text-[9.5px] font-black uppercase tracking-wider text-[#89E219]">
              ✓ AI Right
            </span>
          )}
          {comment.userVerdict === "incorrect" && (
            <span className="rounded-md bg-[#FF4B4B]/20 px-1.5 py-0.5 text-[9.5px] font-black uppercase tracking-wider text-[#FF8080]">
              {comment.userVerdictDirection === "higher"
                ? "✗ Too Low ↑"
                : comment.userVerdictDirection === "lower"
                  ? "✗ Too High ↓"
                  : "✗ Disputed AI"}
            </span>
          )}
          {lvl && lvl >= 2 && (
            <span className="rounded bg-[#20323C] px-1.5 py-0.5 text-[9px] font-black text-[#9EB3BF]">
              LVL {lvl}
            </span>
          )}
          <span className="text-[11px] font-bold text-[#6F8795]">
            {formatRelativeTime(comment.createdAt)}
          </span>
        </div>

        <p className="mt-0.5 break-words text-[13.5px] font-semibold leading-snug text-[#F3F8FA]">
          {comment.body}
        </p>

        {clip && (
          <a
            href={clip.url}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1.5 inline-flex items-center gap-1.5 rounded-xl border border-[#1CB0F6]/45 bg-[#1CB0F6]/12 px-2.5 py-1 text-[11px] font-extrabold text-[#7AD9FF] transition hover:bg-[#1CB0F6]/25"
          >
            <Film className="size-3.5" />
            <span>Watch 𝕏 Clip Reply ({clip.authorHandle})</span>
            <ExternalLink className="size-3" />
          </a>
        )}

        <div className="mt-1 flex items-center gap-3 text-[11.5px] font-extrabold text-[#6F8795]">
          <button
            type="button"
            onClick={onReply}
            className="transition hover:text-[#1CB0F6]"
          >
            Reply
          </button>
        </div>
      </div>

      {/* TikTok-style right-aligned Heart + Count */}
      <button
        type="button"
        onClick={onLike}
        className="flex shrink-0 flex-col items-center gap-0.5 pt-1 text-[#9EB3BF] transition hover:text-[#FF4B4B]"
        aria-label="Like message"
      >
        <Heart
          className={`size-4 transition-transform active:scale-125 ${
            comment.likedByMe ? "fill-[#FF4B4B] text-[#FF4B4B]" : ""
          }`}
        />
        <span className="text-[11px] font-extrabold tabular-nums">
          {formatCompact(comment.likesCount)}
        </span>
      </button>
    </div>
  );
}
