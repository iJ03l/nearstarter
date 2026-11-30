"use client";

import React, { useEffect, useState, useCallback } from "react";
import { X, Heart, Send, CornerDownRight, MessageCircle } from "lucide-react";
import type { Comment, Project } from "@/lib/types";
import { fetchComments, postComment, toggleCommentLike } from "@/lib/api";
import { formatCompact, formatRelativeTime, initialsOf } from "@/lib/format";

interface CommentsDrawerProps {
  project: Project;
  onClose: () => void;
  onCommentPosted: (projectId: string, xpDelta: number) => void;
}

/**
 * Exact TikTok Comments Panel:
 * - Docked right sidebar on desktop (w-[390px])
 * - Slide-up bottom sheet on mobile (74dvh)
 * Supports Top/Newest sorting, threaded replies, comment likes, and AI Judge stance badges.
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
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<{ id: string; handle: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchComments(project.slug, sort);
      setComments(res.comments);
      setTotal(res.total);
    } catch {
      // Keep current state
    } finally {
      setLoading(false);
    }
  }, [project.slug, sort]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || submitting) return;
    setSubmitting(true);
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
    } finally {
      setSubmitting(false);
    }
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
    } catch {
      // ignore transient error
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/55 backdrop-blur-[2px] lg:static lg:inset-auto lg:z-20 lg:h-dvh lg:w-[396px] lg:shrink-0 lg:bg-transparent lg:backdrop-blur-none">
      {/* Mobile backdrop tap to close */}
      <div className="flex-1 lg:hidden" onClick={onClose} />

      <section className="flex h-[74dvh] w-full flex-col rounded-t-[28px] border-t-2 border-[#2A3E49] bg-[#131F24] shadow-2xl lg:h-full lg:rounded-none lg:border-l-2 lg:border-t-0">
        {/* Drawer Header */}
        <div className="flex shrink-0 items-center justify-between border-b-2 border-[#20323C] px-4 py-3.5">
          <div className="flex items-center gap-2">
            <MessageCircle className="size-5 text-[#1CB0F6]" strokeWidth={2.5} />
            <h3 className="font-display text-[17px] font-bold text-white">
              {formatCompact(total)} {total === 1 ? "Comment" : "Comments"}
            </h3>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex rounded-xl border border-[#2A3E49] bg-[#0E171D] p-0.5 text-[11px] font-extrabold">
              <button
                type="button"
                onClick={() => setSort("top")}
                className={`rounded-lg px-2.5 py-1 transition ${
                  sort === "top" ? "bg-[#1CB0F6] text-[#062130]" : "text-[#9EB3BF] hover:text-white"
                }`}
              >
                Top
              </button>
              <button
                type="button"
                onClick={() => setSort("newest")}
                className={`rounded-lg px-2.5 py-1 transition ${
                  sort === "newest" ? "bg-[#1CB0F6] text-[#062130]" : "text-[#9EB3BF] hover:text-white"
                }`}
              >
                New
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close comments"
              className="flex size-8 items-center justify-center rounded-xl border border-[#2A3E49] bg-[#1A2A32] text-[#9EB3BF] transition hover:text-white"
            >
              <X className="size-4" strokeWidth={2.6} />
            </button>
          </div>
        </div>

        {/* Project mini context strip */}
        <div className="shrink-0 border-b border-[#20323C] bg-[#0E171D]/60 px-4 py-2 text-[12px] font-bold text-[#9EB3BF]">
          Debating <span className="text-white">{project.name}</span> · AI Score{" "}
          <span className="text-[#58CC02]">
            {Math.round(project.aiJudgement?.overallScore ?? project.aiScore ?? 0)}/100
          </span>
        </div>

        {/* Comment Thread List */}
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
          ) : comments.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <div className="flex size-14 items-center justify-center rounded-2xl border-2 border-[#2A3E49] bg-[#1A2A32] text-[24px]">
                💬
              </div>
              <p className="mt-3 font-display text-[17px] font-bold text-white">
                Start the judge debate!
              </p>
              <p className="mt-1 max-w-[240px] text-[12.5px] font-semibold text-[#9EB3BF]">
                Did the AI Judge miss a real NEAR contract or catch a fake mock? Drop the 1st comment (+10 XP).
              </p>
            </div>
          ) : (
            comments.map((c) => (
              <div key={c.id} className="space-y-2.5">
                <CommentItem
                  comment={c}
                  onLike={() => handleLike(c.id)}
                  onReply={() => setReplyTo({ id: c.id, handle: c.authorHandle })}
                />
                {c.replies && c.replies.length > 0 && (
                  <div className="ml-10 space-y-2.5 border-l-2 border-[#20323C] pl-3">
                    {c.replies.map((r) => (
                      <CommentItem
                        key={r.id}
                        comment={r}
                        compact
                        onLike={() => handleLike(r.id, c.id)}
                        onReply={() => setReplyTo({ id: c.id, handle: r.authorHandle })}
                      />
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        {/* TikTok Bottom Comment Composer */}
        <form
          onSubmit={handleSubmit}
          className="shrink-0 border-t-2 border-[#20323C] bg-[#0E171D] px-3.5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        >
          {replyTo && (
            <div className="mb-2 flex items-center justify-between rounded-xl bg-[#1A2A32] px-3 py-1.5 text-[11.5px] font-bold text-[#9EB3BF]">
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
              onChange={(e) => setDraft(e.target.value)}
              maxLength={600}
              placeholder={
                replyTo
                  ? `Reply to @${replyTo.handle}...`
                  : "Add a review or challenge the AI Judge..."
              }
              className="h-11 min-w-0 flex-1 rounded-2xl border-2 border-[#2A3E49] bg-[#131F24] px-3.5 text-[13.5px] font-semibold text-white placeholder:text-[#6F8795] focus:border-[#58CC02] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!draft.trim() || submitting}
              className="btn-duo btn-duo-green size-11 shrink-0 disabled:opacity-45"
              aria-label="Post comment"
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
  compact = false,
  onLike,
  onReply,
}: {
  comment: Comment;
  compact?: boolean;
  onLike: () => void;
  onReply: () => void;
}) {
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
          <span className="text-[11px] font-bold text-[#6F8795]">
            {formatRelativeTime(comment.createdAt)}
          </span>
        </div>

        <p className="mt-0.5 break-words text-[13.5px] font-semibold leading-snug text-[#F3F8FA]">
          {comment.body}
        </p>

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
        aria-label="Like comment"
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
