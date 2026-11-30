import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import {
  ArrowLeft,
  Edit3,
  Trash2,
  Archive,
  Clock,
  Calendar,
  Sparkles,
  AlertCircle,
  CheckCircle,
  Send,
  CheckSquare,
  History,
  MessageSquare,
  AlertTriangle,
  Printer,
  Download,
  Share2,
  Check,
  Eye,
  ThumbsUp,
  BarChart2,
  FileText,
  FileCode,
  FileArchive,
  Globe,
  ExternalLink,
  ChevronDown,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { articleService, type PdfExportOptions } from "../services/articleService";
import { workflowService } from "../services/workflowService";
import { MarkdownViewer } from "../components/MarkdownViewer";
import { CategoryBadge } from "../components/CategoryBadge";
import { WorkflowStatusBadge } from "../components/WorkflowStatusBadge";
import { SubmitReviewModal } from "../components/SubmitReviewModal";
import { ReviewModal } from "../components/ReviewModal";
import { ReviewTimeline } from "../components/ReviewTimeline";
import { TableOfContents } from "../components/TableOfContents";
import { ArticlePresenceViewer } from "../components/ArticlePresenceViewer";
import { ArticleAiSummaryCard } from "../components/ArticleAiSummaryCard";
import { ArticleFeedbackWidget } from "../components/ArticleFeedbackWidget";
import { ArticleCommentsSection } from "../components/ArticleCommentsSection";
import { BookmarkButton } from "../components/BookmarkButton";
import { ArticleNeighborhoodMiniGraph } from "../components/ArticleNeighborhoodMiniGraph";
import { ArticleChecklistTracker } from "../components/ArticleChecklistTracker";
import { ResetChecklistModal } from "../components/ResetChecklistModal";
import { TeamComplianceModal } from "../components/TeamComplianceModal";
import { SopCertificateModal } from "../components/SopCertificateModal";
import { ArticleAnalyticsModal } from "../components/ArticleAnalyticsModal";
import { PdfExportOptionsModal } from "../components/PdfExportOptionsModal";
import { ExportHistoryModal } from "../components/ExportHistoryModal";
import { FloatingAnnotationBubble } from "../components/FloatingAnnotationBubble";
import { AnnotationSideRail } from "../components/AnnotationSideRail";
import { AnnotationDrawer } from "../components/AnnotationDrawer";
import { checklistService } from "../services/checklistService";
import { annotationService } from "../services/annotationService";
import { useArticlePresence } from "../hooks/useArticlePresence";
import { useReaderEngagement } from "../hooks/useReaderEngagement";
import { useAnnotationLiveSync } from "../hooks/useAnnotationLiveSync";
import { useTextSelection, type TextSelectionData } from "../hooks/useTextSelection";
import { extractHeadings } from "../utils/headingUtils";
import type { ArticleDetail } from "../types/article";
import type { ReviewRecord } from "../types/workflow";
import type { ArticleChecklistProgress } from "../types/checklist";
import type { ArticleInlineAnnotation } from "../types/annotation";

export const ArticleDetailPage: React.FC = () => {
  const { slug } = useParams<{ slug: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();

  // Real-Time Collaborative Presence Hook (Active Viewers & Live Lock Status)
  const { viewers, activeCount, editLock } = useArticlePresence({
    slugOrId: slug,
    mode: "viewing",
  });

  // Real-Time Reader Reading Time & Scroll-Depth Telemetry
  useReaderEngagement({
    slug,
    enabled: Boolean(slug),
  });

  const [article, setArticle] = useState<ArticleDetail | null>(null);
  const [reviews, setReviews] = useState<ReviewRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingReviews, setLoadingReviews] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [showDeleteModal, setShowDeleteModal] = useState<boolean>(false);

  // Table of Contents & Reading Progress States
  const [activeHeadingId, setActiveHeadingId] = useState<string>("");
  const [readingProgress, setReadingProgress] = useState<number>(0);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const viewRecordedRef = useRef<string | null>(null);

  // Workflow Modal States
  const [showSubmitModal, setShowSubmitModal] = useState<boolean>(false);
  const [reviewModalMode, setReviewModalMode] = useState<"approve" | "reject" | null>(null);

  // SOP Checklist State & Live Synchronization
  const [checklistProgress, setChecklistProgress] = useState<ArticleChecklistProgress | null>(null);
  const [resettingChecklist, setResettingChecklist] = useState<boolean>(false);
  const [showResetChecklistModal, setShowResetChecklistModal] = useState<boolean>(false);
  const [showTeamComplianceModal, setShowTeamComplianceModal] = useState<boolean>(false);
  const [showCertificateModal, setShowCertificateModal] = useState<boolean>(false);
  const [showAnalyticsModal, setShowAnalyticsModal] = useState<boolean>(false);

  // Multi-Format Export Suite State
  const [exportDropdownOpen, setExportDropdownOpen] = useState<boolean>(false);
  const [exportingFormat, setExportingFormat] = useState<string | null>(null);
  const [exportSuccessMsg, setExportSuccessMsg] = useState<string | null>(null);
  const [showPdfOptionsModal, setShowPdfOptionsModal] = useState<boolean>(false);
  const [showExportHistoryModal, setShowExportHistoryModal] = useState<boolean>(false);

  // In-line Text Annotations Selection Engine (Phase 30)
  const articleContainerRef = useRef<HTMLElement>(null);
  const { selectionData, clearSelection } = useTextSelection(articleContainerRef);
  const [annotations, setAnnotations] = useState<ArticleInlineAnnotation[]>([]);
  const [activeAnnotationId, setActiveAnnotationId] = useState<string | null>(null);
  const [hoveredAnnotationId, setHoveredAnnotationId] = useState<string | null>(null);
  const [showAnnotationDrawer, setShowAnnotationDrawer] = useState<boolean>(false);

  // Global Keyboard shortcut: Shift + D toggles discussions drawer
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.shiftKey && (e.key === "D" || e.key === "d")) {
        e.preventDefault();
        setShowAnnotationDrawer((prev) => !prev);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const fetchAnnotations = useCallback(async () => {
    if (!slug) return;
    try {
      const data = await annotationService.getAnnotations(slug);
      setAnnotations(data);
    } catch (err) {
      console.debug("Failed to fetch annotations:", err);
    }
  }, [slug]);

  useEffect(() => {
    fetchAnnotations();
  }, [fetchAnnotations]);

  // Real-Time WebSocket Synchronization & Typing Presence (Phase 30 Day 4)
  const { typistsByAnnotation, sendTypingSignal } = useAnnotationLiveSync({
    slug,
    onNewAnnotation: (newAnn) => {
      setAnnotations((prev) => {
        if (prev.some((a) => a.id === newAnn.id)) return prev;
        return [newAnn, ...prev];
      });
    },
    onNewReply: async () => {
      if (slug) {
        const updated = await annotationService.getAnnotations(slug);
        setAnnotations(updated);
      }
    },
    onStatusChange: (annId, nextStatus) => {
      setAnnotations((prev) =>
        prev.map((a) => (a.id === annId ? { ...a, status: nextStatus } : a))
      );
    },
  });

  const handleCreateAnnotation = async (content: string, selection: TextSelectionData) => {
    if (!slug) return;
    try {
      const created = await annotationService.createAnnotation(slug, {
        highlighted_text: selection.selectedText,
        start_offset: selection.startOffset,
        end_offset: selection.endOffset,
        anchor_context_before: selection.contextBefore,
        anchor_context_after: selection.contextAfter,
        content,
      });
      setAnnotations((prev) => [created, ...prev]);
      setActiveAnnotationId(created.id);
      setExportSuccessMsg("💬 Inline discussion opened!");
      setTimeout(() => setExportSuccessMsg(null), 3000);
    } catch (err: any) {
      console.error("Failed to create inline annotation:", err);
    }
  };

  const handleReplyToAnnotation = async (
    annotationId: string,
    content: string,
    parentId?: string | null
  ) => {
    if (!slug) return;
    try {
      await annotationService.createReply(slug, annotationId, {
        content,
        parent: parentId,
      });
      const updated = await annotationService.getAnnotations(slug);
      setAnnotations(updated);
    } catch (err: any) {
      console.error("Failed to post reply:", err);
    }
  };

  const handleResolveAnnotation = async (annotationId: string) => {
    if (!slug) return;
    try {
      const updated = await annotationService.resolveAnnotation(slug, annotationId);
      setAnnotations((prev) =>
        prev.map((a) => (a.id === annotationId ? updated : a))
      );
    } catch (err: any) {
      console.error("Failed to resolve annotation:", err);
    }
  };

  const handleReopenAnnotation = async (annotationId: string) => {
    if (!slug) return;
    try {
      const updated = await annotationService.reopenAnnotation(slug, annotationId);
      setAnnotations((prev) =>
        prev.map((a) => (a.id === annotationId ? updated : a))
      );
    } catch (err: any) {
      console.error("Failed to reopen annotation:", err);
    }
  };

  const handleDeleteReply = async (annotationId: string, replyId: string) => {
    if (!slug) return;
    try {
      await annotationService.deleteReply(slug, annotationId, replyId);
      const updated = await annotationService.getAnnotations(slug);
      setAnnotations(updated);
    } catch (err: any) {
      console.error("Failed to delete reply:", err);
    }
  };

  const handleExportPdfWithOptions = async (options: PdfExportOptions) => {
    if (!slug) return;
    try {
      setExportingFormat("pdf");
      await articleService.exportArticleDocument(slug, "pdf", options);
      setShowPdfOptionsModal(false);
      setExportSuccessMsg("Branded PDF generated & downloaded successfully!");
      setTimeout(() => setExportSuccessMsg(null), 3500);
    } catch (err: any) {
      console.error("Export PDF failed:", err);
    } finally {
      setExportingFormat(null);
    }
  };

  const handleExportDocument = async (format: "pdf" | "html" | "zip" | "markdown") => {
    if (!slug) return;
    try {
      setExportingFormat(format);
      setExportDropdownOpen(false);
      await articleService.exportArticleDocument(slug, format);
      const labels: Record<string, string> = {
        pdf: "Branded PDF",
        html: "Standalone HTML",
        zip: "ZIP Bundle",
        markdown: "Clean Markdown",
      };
      setExportSuccessMsg(`${labels[format] || format} downloaded successfully!`);
      setTimeout(() => setExportSuccessMsg(null), 3500);
    } catch (err: any) {
      console.error("Export document failed:", err);
    } finally {
      setExportingFormat(null);
    }
  };

  const handlePreviewHtml = async () => {
    if (!slug) return;
    try {
      setExportingFormat("html-preview");
      setExportDropdownOpen(false);
      await articleService.previewStandaloneHtml(slug);
    } catch (err: any) {
      console.error("Preview HTML failed:", err);
    } finally {
      setExportingFormat(null);
    }
  };

  useEffect(() => {
    if (!slug || !user) return;
    checklistService
      .getChecklistProgress(slug)
      .then((data) => setChecklistProgress(data))
      .catch((err) => console.debug("Checklist progress fetch skipped:", err));
  }, [slug, user]);

  // One-Click Resume SOP: Scroll directly to the first uncompleted step
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get("resume") === "true" && article && !loading) {
      const scrollTimer = setTimeout(() => {
        const uncheckedRow = document.querySelector('.checklist-item-row[data-checked="false"]');
        if (uncheckedRow) {
          uncheckedRow.scrollIntoView({ behavior: "smooth", block: "center" });
          uncheckedRow.classList.add("ring-2", "ring-indigo-500", "ring-offset-2", "dark:ring-offset-slate-900");
          setTimeout(() => {
            uncheckedRow.classList.remove("ring-2", "ring-indigo-500", "ring-offset-2", "dark:ring-offset-slate-900");
          }, 2500);
        }
      }, 350);
      return () => clearTimeout(scrollTimer);
    }
  }, [location.search, article, loading, checklistProgress]);

  const handleToggleChecklistItem = useCallback(
    async (itemKey: string, isChecked: boolean, totalItems: number) => {
      if (!slug) return;
      // Optimistic update
      setChecklistProgress((prev) => {
        const currentChecked = prev ? [...prev.checked_items] : [];
        let nextChecked = currentChecked;
        if (isChecked && !currentChecked.includes(itemKey)) {
          nextChecked = [...currentChecked, itemKey];
        } else if (!isChecked && currentChecked.includes(itemKey)) {
          nextChecked = currentChecked.filter((k) => k !== itemKey);
        }
        const effectiveTotal = Math.max(totalItems, nextChecked.length);
        const completedCount = nextChecked.length;
        const isCompleted = effectiveTotal > 0 && completedCount >= effectiveTotal;
        const completionPercentage =
          effectiveTotal > 0 ? Math.round((completedCount / effectiveTotal) * 100) : 0;

        return {
          article: slug,
          checked_items: nextChecked,
          total_items: effectiveTotal,
          completed_count: completedCount,
          is_completed: isCompleted,
          completion_percentage: completionPercentage,
          completed_at: isCompleted ? prev?.completed_at || new Date().toISOString() : null,
        };
      });

      try {
        const updated = await checklistService.toggleChecklistItem(slug, {
          item_key: itemKey,
          is_checked: isChecked,
          total_items: totalItems,
        });
        setChecklistProgress(updated);
      } catch (err) {
        console.error("Failed to sync checklist item state:", err);
      }
    },
    [slug]
  );

  const handleResetChecklist = useCallback(async () => {
    if (!slug) return;
    setResettingChecklist(true);
    try {
      const reset = await checklistService.resetChecklistProgress(slug);
      setChecklistProgress(reset);
    } catch (err) {
      console.error("Failed to reset checklist progress:", err);
    } finally {
      setResettingChecklist(false);
    }
  }, [slug]);

  const fetchArticle = useCallback(async () => {
    if (!slug) return;
    setLoading(true);
    setError(null);
    try {
      const data = await articleService.getArticleBySlug(slug);
      setArticle(data);

      // Record article view once per visit
      if (viewRecordedRef.current !== data.slug) {
        viewRecordedRef.current = data.slug;
        articleService.recordView(data.slug).then((viewData) => {
          if (viewData && typeof viewData.view_count === "number") {
            setArticle((prev) => (prev ? { ...prev, view_count: viewData.view_count } : null));
          }
        }).catch((err) => {
          console.debug("View tracking skipped:", err);
        });
      }

      // Load review history if authorized (Author, Reviewer, or Admin)
      if (user && (user.role === "ADMIN" || user.role === "REVIEWER" || user.id === data.author.id)) {
        setLoadingReviews(true);
        try {
          const revs = await workflowService.getArticleReviews(slug);
          setReviews(revs);
        } catch (rErr) {
          console.warn("Could not load review history", rErr);
        } finally {
          setLoadingReviews(false);
        }
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : "Failed to load the article or access denied.";
      setError(message);
    } finally {
      setLoading(false);
    }
  }, [slug, user]);

  useEffect(() => {
    fetchArticle();
  }, [fetchArticle]);

  // Extract table of contents headings
  const headings = useMemo(() => {
    return article ? extractHeadings(article.content) : [];
  }, [article?.content]);

  // Scroll listener for reading progress bar and active heading scroll-spy
  // Dual-aware: listens to both window and <main className="overflow-y-auto"> container
  useEffect(() => {
    const mainEl = document.querySelector("main");

    const handleScroll = () => {
      // 1. Calculate window scroll progress
      const winScrollTop = window.scrollY || document.documentElement.scrollTop;
      const winDocHeight = document.documentElement.scrollHeight - window.innerHeight;
      const winProgress = winDocHeight > 0 ? (winScrollTop / winDocHeight) * 100 : 0;

      // 2. Calculate main container scroll progress
      let mainProgress = 0;
      if (mainEl) {
        const mainScrollTop = mainEl.scrollTop;
        const mainScrollHeight = mainEl.scrollHeight - mainEl.clientHeight;
        mainProgress = mainScrollHeight > 0 ? (mainScrollTop / mainScrollHeight) * 100 : 0;
      }

      const activeProgress = Math.min(100, Math.max(0, Math.max(winProgress, mainProgress)));
      setReadingProgress(activeProgress);

      // 3. Determine active heading for table of contents
      if (headings.length > 0) {
        let currentActive = headings[0].id;
        for (const h of headings) {
          const el = document.getElementById(h.id);
          if (el) {
            const rect = el.getBoundingClientRect();
            if (rect.top <= 140) {
              currentActive = h.id;
            }
          }
        }
        setActiveHeadingId(currentActive);
      }
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    if (mainEl) {
      mainEl.addEventListener("scroll", handleScroll, { passive: true });
    }
    handleScroll();

    return () => {
      window.removeEventListener("scroll", handleScroll);
      if (mainEl) {
        mainEl.removeEventListener("scroll", handleScroll);
      }
    };
  }, [headings]);

  const handlePrint = () => {
    window.print();
  };

  const handleCopyShareLink = () => {
    navigator.clipboard.writeText(window.location.href);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  const canModify =
    user && article && (user.role === "ADMIN" || user.id === article.author.id);

  const isAuthor = user && article && user.id === article.author.id;
  const isReviewerOrAdmin = user && (user.role === "ADMIN" || user.role === "REVIEWER");
  const canSubmit = isAuthor || user?.role === "ADMIN";
  const canReview = isReviewerOrAdmin && (user?.role === "ADMIN" || !isAuthor);
  const canManageTeamChecklists = Boolean(isReviewerOrAdmin || isAuthor);

  const handleArchive = async () => {
    if (!article) return;
    try {
      await articleService.archiveArticle(article.slug);
      setArticle({ ...article, status: "archived" });
      setActionSuccess("Article has been moved to archive.");
      setTimeout(() => setActionSuccess(null), 4000);
    } catch (err: unknown) {
      alert("Failed to archive article.");
    }
  };

  const handleDelete = async () => {
    if (!article) return;
    setIsDeleting(true);
    try {
      await articleService.deleteArticle(article.slug);
      navigate("/articles");
    } catch (err: unknown) {
      alert("Failed to delete article.");
      setIsDeleting(false);
      setShowDeleteModal(false);
    }
  };

  const handleSubmitForReview = async (notes: string) => {
    if (!article) return;
    const res = await workflowService.submitForReview(article.slug, { notes });
    setActionSuccess(res.detail || "Article successfully submitted for review!");
    setShowSubmitModal(false);
    fetchArticle();
    setTimeout(() => setActionSuccess(null), 5000);
  };

  const handleReviewDecision = async (feedback: string) => {
    if (!article || !reviewModalMode) return;
    if (reviewModalMode === "approve") {
      const res = await workflowService.approveArticle(article.slug, { feedback });
      setActionSuccess(res.detail || "Article approved and published!");
    } else {
      const res = await workflowService.rejectArticle(article.slug, { feedback });
      setActionSuccess(res.detail || "Changes requested on article.");
    }
    setReviewModalMode(null);
    fetchArticle();
    setTimeout(() => setActionSuccess(null), 5000);
  };

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto py-8 animate-pulse space-y-6">
        <div className="h-6 bg-slate-200 dark:bg-slate-800 rounded-sm w-48" />
        <div className="h-10 bg-slate-200 dark:bg-slate-800 rounded-sm w-3/4" />
        <div className="h-6 bg-slate-200 dark:bg-slate-800 rounded-sm w-1/3" />
        <div className="h-64 bg-slate-200 dark:bg-slate-800 rounded-xl" />
      </div>
    );
  }

  if (error || !article) {
    return (
      <div className="max-w-2xl mx-auto py-16 text-center">
        <AlertCircle className="w-12 h-12 text-rose-500 mx-auto mb-4" />
        <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-2">
          Article Unavailable
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mb-6">
          {error || "The requested article could not be found or you do not have permission to view it."}
        </p>
        <Link
          to="/articles"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 shadow-xs"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Knowledge Base
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto py-2 space-y-8 animate-in fade-in duration-300 relative">
      {/* Pinned Top Reading Progress Bar */}
      <div
        className="reading-progress-bar fixed top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-brand-500 via-indigo-500 to-purple-500 shadow-sm shadow-brand-500/25 z-50 transition-all duration-150 ease-out pointer-events-none"
        style={{ width: `${readingProgress}%` }}
        role="progressbar"
        aria-valuenow={Math.round(readingProgress)}
        aria-valuemin={0}
        aria-valuemax={100}
      />

      {/* Top Bar with Navigation and Actions */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div className="flex flex-wrap items-center gap-4">
          <Link
            to="/articles"
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white transition-colors"
          >
            <ArrowLeft className="w-4 h-4" /> Back to Knowledge Base
          </Link>

          {/* Live Collaborative Presence: Currently Viewing Avatars */}
          <ArticlePresenceViewer
            viewers={viewers}
            activeCount={activeCount}
            editLock={editLock}
          />
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Personal Bookmark & Reading List */}
          <BookmarkButton
            slug={article.slug}
            articleTitle={article.title}
            initialBookmarked={article.is_bookmarked}
            initialBookmarkInfo={article.bookmark_info}
          />

          {/* Collaborative Discussions & Reviews Drawer Button */}
          <button
            type="button"
            onClick={() => setShowAnnotationDrawer((prev) => !prev)}
            title="Collaborative discussions and review notes (Shortcut: Shift+D)"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 border border-indigo-200 dark:border-indigo-800 text-xs font-semibold text-indigo-700 dark:text-indigo-300 transition shadow-2xs cursor-pointer"
          >
            <MessageSquare className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            <span>
              Discussions ({annotations.filter((a) => a.status === "open").length})
            </span>
          </button>

          {/* Multi-Format Export & Sharing Action Hub */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setExportDropdownOpen((prev) => !prev)}
              disabled={Boolean(exportingFormat)}
              title="Export Document in Multiple Formats"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition shadow-2xs cursor-pointer"
            >
              <Download className={`w-3.5 h-3.5 ${exportingFormat ? "animate-bounce text-indigo-500" : "text-slate-500 dark:text-slate-400"}`} />
              <span>{exportingFormat ? "Exporting..." : "Export & Share"}</span>
              <ChevronDown className="w-3 h-3 text-slate-400" />
            </button>

            {exportDropdownOpen && (
              <>
                <div
                  className="fixed inset-0 z-20"
                  onClick={() => setExportDropdownOpen(false)}
                />
                <div className="absolute right-0 mt-1.5 w-64 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl z-30 py-2 text-xs">
                  <div className="px-3 py-1 text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                    Export Document
                  </div>

                  {/* 1. Branded PDF */}
                  <button
                    type="button"
                    onClick={() => {
                      setExportDropdownOpen(false);
                      setShowPdfOptionsModal(true);
                    }}
                    className="w-full flex items-center gap-3 px-3 py-2 text-left hover:bg-rose-50 dark:hover:bg-rose-950/40 text-slate-700 dark:text-slate-200 transition group cursor-pointer"
                  >
                    <div className="w-7 h-7 rounded-lg bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                      <FileText className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white group-hover:text-rose-600 dark:group-hover:text-rose-400">
                        Branded PDF (.pdf)
                      </div>
                      <div className="text-[10px] text-slate-400">
                        Executive layout, logo & styling
                      </div>
                    </div>
                  </button>

                  {/* 2. Standalone HTML */}
                  <div className="flex items-stretch hover:bg-sky-50 dark:hover:bg-sky-950/40 transition group">
                    <button
                      type="button"
                      onClick={() => handleExportDocument("html")}
                      className="flex-1 flex items-center gap-3 px-3 py-2 text-left text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      <div className="w-7 h-7 rounded-lg bg-sky-100 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                        <Globe className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-white group-hover:text-sky-600 dark:group-hover:text-sky-400">
                          Standalone HTML (.html)
                        </div>
                        <div className="text-[10px] text-slate-400">
                          Self-contained offline document
                        </div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={handlePreviewHtml}
                      title="Preview Offline HTML in New Tab"
                      className="px-2.5 flex items-center justify-center text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 hover:bg-sky-100/60 dark:hover:bg-sky-900/40 rounded-r transition cursor-pointer"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* 3. ZIP Archive Bundle */}
                  <button
                    type="button"
                    onClick={() => handleExportDocument("zip")}
                    className="w-full flex items-center gap-3 px-3 py-2 text-left hover:bg-amber-50 dark:hover:bg-amber-950/40 text-slate-700 dark:text-slate-200 transition group cursor-pointer"
                  >
                    <div className="w-7 h-7 rounded-lg bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                      <FileArchive className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white group-hover:text-amber-600 dark:group-hover:text-amber-400">
                        ZIP Archive Bundle (.zip)
                      </div>
                      <div className="text-[10px] text-slate-400">
                        Markdown, manifest & attachments
                      </div>
                    </div>
                  </button>

                  {/* 4. Clean Markdown */}
                  <button
                    type="button"
                    onClick={() => handleExportDocument("markdown")}
                    className="w-full flex items-center gap-3 px-3 py-2 text-left hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-slate-700 dark:text-slate-200 transition group cursor-pointer"
                  >
                    <div className="w-7 h-7 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                      <FileCode className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-400">
                        Clean Markdown (.md)
                      </div>
                      <div className="text-[10px] text-slate-400">
                        Standard YAML frontmatter format
                      </div>
                    </div>
                  </button>

                  <div className="my-1.5 border-t border-slate-100 dark:border-slate-800" />
                  <div className="px-3 py-1 text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                    Collaboration & Print
                  </div>

                  {/* 5. Share Link */}
                  <button
                    type="button"
                    onClick={() => {
                      setExportDropdownOpen(false);
                      handleCopyShareLink();
                    }}
                    className="w-full flex items-center gap-3 px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition cursor-pointer"
                  >
                    <div className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 flex items-center justify-center shrink-0">
                      {copiedLink ? <Check className="w-4 h-4 text-emerald-500" /> : <Share2 className="w-4 h-4" />}
                    </div>
                    <div>
                      <div className="font-medium text-slate-800 dark:text-slate-200">
                        {copiedLink ? "Link Copied!" : "Copy Share Link"}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        Direct URL to clipboard
                      </div>
                    </div>
                  </button>

                  {/* 6. Quick Print */}
                  <button
                    type="button"
                    onClick={() => {
                      setExportDropdownOpen(false);
                      handlePrint();
                    }}
                    className="w-full flex items-center gap-3 px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition cursor-pointer"
                  >
                    <div className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 flex items-center justify-center shrink-0">
                      <Printer className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="font-medium text-slate-800 dark:text-slate-200">
                        Browser Print
                      </div>
                      <div className="text-[10px] text-slate-400">
                        System print dialog & PDF
                      </div>
                    </div>
                  </button>

                  <div className="my-1.5 border-t border-slate-100 dark:border-slate-800" />

                  {/* 7. Export Audit History */}
                  <button
                    type="button"
                    onClick={() => {
                      setExportDropdownOpen(false);
                      setShowExportHistoryModal(true);
                    }}
                    className="w-full flex items-center gap-3 px-3 py-2 text-left hover:bg-indigo-50 dark:hover:bg-indigo-950/40 text-slate-700 dark:text-slate-200 transition cursor-pointer group"
                  >
                    <div className="w-7 h-7 rounded-lg bg-indigo-100 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                      <History className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white group-hover:text-indigo-600 dark:group-hover:text-indigo-400">
                        Export Audit History
                      </div>
                      <div className="text-[10px] text-slate-400">
                        Compliance logs & ledger
                      </div>
                    </div>
                  </button>
                </div>
              </>
            )}

            {exportSuccessMsg && (
              <div className="absolute right-0 top-full mt-2 px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-[11px] font-semibold shadow-lg whitespace-nowrap animate-in fade-in slide-in-from-top-1 duration-200 z-40 flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5" />
                <span>{exportSuccessMsg}</span>
              </div>
            )}
          </div>

          {/* Submit for Review Button (Draft or Rejected by author) */}
          {canSubmit && (article.status === "draft" || article.status === "rejected") && (
            <button
              onClick={() => setShowSubmitModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-xs shadow-indigo-600/20 transition"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{article.status === "rejected" ? "Resubmit for Review" : "Submit for Review"}</span>
            </button>
          )}

          {/* Review Article Action (Reviewer or Admin when in_review) */}
          {article.status === "in_review" && isReviewerOrAdmin && (
            <Link
              to={`/reviews/${article.slug}`}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold shadow-xs shadow-amber-500/20 transition"
            >
              <CheckSquare className="w-3.5 h-3.5" />
              <span>{canReview ? "Review Article" : "View in Queue"}</span>
            </Link>
          )}

          {/* History & Revisions (Phase 8 & 20) */}
          {(user?.role === "ADMIN" || user?.role === "REVIEWER" || article.author.id === user?.id) && (
            <Link
              to={`/articles/${article.slug}/revisions`}
              title="View revision history, side-by-side diffs, and rollback tools"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium transition"
            >
              <History className="w-3.5 h-3.5 text-indigo-500" />
              <span>Revisions</span>
              <span className="px-1.5 py-0.2 rounded-md bg-indigo-50 dark:bg-indigo-950/80 text-indigo-600 dark:text-indigo-400 font-bold text-[10px]">
                v{article.latest_revision_number || article.revision_count || 1}
              </span>
            </Link>
          )}

          {/* Deep Article Analytics (Authors, Reviewers, Admins) */}
          {(user?.role === "ADMIN" || user?.role === "REVIEWER" || article.author.id === user?.id) && (
            <button
              type="button"
              onClick={() => setShowAnalyticsModal(true)}
              title="View deep time-series traffic and reader engagement analytics"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 text-xs font-semibold transition shadow-2xs"
            >
              <BarChart2 className="w-3.5 h-3.5 text-indigo-500" />
              <span>Analytics</span>
            </button>
          )}

          {/* Author/Admin Edit */}
          {canModify && (
            <Link
              to={`/articles/${article.slug}/edit`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium transition"
            >
              <Edit3 className="w-3.5 h-3.5 text-indigo-500" />
              <span>Edit</span>
            </Link>
          )}

          {/* Author/Admin Archive */}
          {canModify && article.status !== "archived" && (
            <button
              onClick={handleArchive}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium transition"
            >
              <Archive className="w-3.5 h-3.5 text-slate-400" />
              <span>Archive</span>
            </button>
          )}

          {/* Author/Admin Delete */}
          {canModify && (
            <button
              onClick={() => setShowDeleteModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-medium transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          )}
        </div>
      </div>

      {/* Action Notification */}
      {actionSuccess && (
        <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-center gap-2.5 text-emerald-800 dark:text-emerald-300 text-sm font-medium shadow-2xs">
          <CheckCircle className="w-5 h-5 shrink-0" />
          <span>{actionSuccess}</span>
        </div>
      )}

      {/* Rejection Feedback Alert Banner */}
      {article.status === "rejected" && (
        <div className="p-5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 space-y-3">
          <div className="flex items-start gap-3">
            <div className="w-8 h-8 rounded-lg bg-rose-100 dark:bg-rose-900 text-rose-700 dark:text-rose-300 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div className="flex-1">
              <h3 className="text-sm font-bold text-rose-900 dark:text-rose-200">
                Editorial Changes Requested
              </h3>
              <p className="text-xs text-rose-700 dark:text-rose-300 mt-1 leading-relaxed whitespace-pre-wrap">
                {article.rejection_reason || "The reviewer has requested revisions before publication."}
              </p>
            </div>
          </div>
          {canModify && (
            <div className="flex items-center gap-3 pt-2 border-t border-rose-100 dark:border-rose-900/50">
              <Link
                to={`/articles/${article.slug}/edit`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-700 text-white transition"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Revise Content</span>
              </Link>
              <button
                onClick={() => setShowSubmitModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/40 transition"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Resubmit Directly</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Article Header Details */}
      <header className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          {article.category && (
            <Link to={`/articles?category=${article.category.slug}`}>
              <CategoryBadge category={article.category} size="md" />
            </Link>
          )}
          <WorkflowStatusBadge status={article.status} statusDisplay={article.status_display} size="md" />
          {article.is_featured && (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
              <Sparkles className="w-3 h-3 text-amber-500" /> Featured Guide
            </span>
          )}
        </div>

        <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight leading-tight">
          {article.title}
        </h1>

        {article.tags && article.tags.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {article.tags.map((tag) => (
              <Link
                key={tag.id}
                to={`/articles?tag=${tag.slug}`}
                className="text-xs px-2.5 py-0.5 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 font-medium transition-colors"
              >
                #{tag.name}
              </Link>
            ))}
          </div>
        )}

        {article.summary && (
          <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed font-normal border-l-2 border-indigo-500 pl-4 py-0.5">
            {article.summary}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-6 pt-2 text-xs sm:text-sm text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800/80">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-full bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-semibold flex items-center justify-center text-xs">
              {article.author.full_name
                ? article.author.full_name[0].toUpperCase()
                : article.author.username[0].toUpperCase()}
            </div>
            <span className="font-medium text-slate-700 dark:text-slate-300">
              {article.author.full_name || article.author.username}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <Calendar className="w-4 h-4 text-slate-400" />
            Last updated: {new Date(article.updated_at).toLocaleDateString()}
          </div>

          <div className="flex items-center gap-1.5">
            <Clock className="w-4 h-4 text-slate-400" />
            <span>⏱️ {article.estimated_read_time} min read (~{article.content ? article.content.split(/\s+/).filter(Boolean).length : 0} words)</span>
          </div>

          <div className="flex items-center gap-1.5">
            <Eye className="w-4 h-4 text-slate-400" />
            <span>👁️ {(article.view_count || 1).toLocaleString()} views</span>
          </div>

          <div className="flex items-center gap-1.5">
            <ThumbsUp className="w-4 h-4 text-slate-400" />
            <span>👍 {article.helpfulness_score ?? 100}% helpful ({article.helpful_count ?? 0})</span>
          </div>
        </div>
      </header>

      {/* Article Body & Table of Contents Responsive Two-Column Layout */}
      <div className="flex flex-col lg:flex-row items-start gap-8">
        <div className="flex-1 min-w-0 space-y-8 w-full order-2 lg:order-1">
          {/* AI-Powered Instant TL;DR Summary & Key Takeaways */}
          <ArticleAiSummaryCard
            articleSlug={article.slug}
            articleTitle={article.title}
            estimatedReadTime={article.estimated_read_time}
          />

          {/* SOP Checklists & Onboarding Runbook Progress Tracker */}
          <ArticleChecklistTracker
            progress={checklistProgress}
            articleTitle={article.title}
            loading={resettingChecklist}
            onRequestReset={() => setShowResetChecklistModal(true)}
            canViewTeamCompliance={canManageTeamChecklists}
            onOpenTeamCompliance={() => setShowTeamComplianceModal(true)}
            onOpenCertificate={() => setShowCertificateModal(true)}
          />

          {/* Main Document Content with Side-Rail Annotations Gutter */}
          <div className="flex items-start gap-4">
            <article
              ref={articleContainerRef}
              className="relative flex-1 min-w-0 bg-white dark:bg-slate-900 rounded-3xl p-4 sm:p-6 md:p-10 border border-slate-200 dark:border-slate-800 shadow-xs"
            >
              <FloatingAnnotationBubble
                selection={selectionData}
                onClose={clearSelection}
                onSubmit={handleCreateAnnotation}
              />
              <MarkdownViewer
                content={article.content}
                articleSlug={article.slug}
                checkedItems={checklistProgress?.checked_items}
                onToggleChecklistItem={handleToggleChecklistItem}
                readOnlyChecklists={!user}
                annotations={annotations}
                activeAnnotationId={activeAnnotationId}
                hoveredAnnotationId={hoveredAnnotationId}
                onSelectAnnotation={(id) => setActiveAnnotationId(id)}
                onHoverAnnotation={(id) => setHoveredAnnotationId(id)}
              />

              {/* Reader UX: Interactive Helpful Feedback Widget & Quality Metrics */}
              <ArticleFeedbackWidget
                articleSlug={article.slug}
                initialHelpfulCount={article.helpful_count}
                initialUnhelpfulCount={article.unhelpful_count}
                initialHelpfulnessScore={article.helpfulness_score}
                initialUserFeedback={article.user_feedback}
                canManageArticle={Boolean(isAuthor || isReviewerOrAdmin)}
                initialFeedbackNotes={article.recent_feedback_notes}
                onFeedbackUpdated={(updated) => {
                  setArticle((prev) =>
                    prev
                      ? {
                          ...prev,
                          helpful_count: updated.helpful_count,
                          unhelpful_count: updated.unhelpful_count,
                          helpfulness_score: updated.helpfulness_score,
                          user_feedback: updated.user_feedback,
                        }
                      : null
                  );
                }}
              />
            </article>

            {/* Side-Rail Anchor Markers & Discussions Gutter */}
            <AnnotationSideRail
              annotations={annotations}
              activeAnnotationId={activeAnnotationId}
              hoveredAnnotationId={hoveredAnnotationId}
              typistsByAnnotation={typistsByAnnotation}
              onSelectAnnotation={(id) => setActiveAnnotationId(id)}
              onHoverAnnotation={(id) => setHoveredAnnotationId(id)}
              onReplyToAnnotation={handleReplyToAnnotation}
              onResolveAnnotation={handleResolveAnnotation}
              onReopenAnnotation={handleReopenAnnotation}
              onDeleteReply={handleDeleteReply}
              onTyping={(annId, isTyping) =>
                sendTypingSignal(annId, isTyping, user?.username)
              }
              onOpenDrawer={() => setShowAnnotationDrawer(true)}
            />
          </div>

          {/* Team Collaboration & Discussion Comments with @mentions */}
          <ArticleCommentsSection articleSlugOrId={article.slug} />

          {/* Review History Section (Visible to Author, Reviewers, and Admins) */}
          {(user?.role === "ADMIN" || user?.role === "REVIEWER" || isAuthor) && (
            <section className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-4 sm:p-6 md:p-8 shadow-xs space-y-6">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
                <div className="flex items-center gap-2.5">
                  <History className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                    Editorial Review History & Audit Trail
                  </h3>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-xs text-slate-400">
                    {reviews.length} recorded events
                  </span>
                  <Link
                    to={`/articles/${article.slug}/revisions`}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 transition"
                  >
                    <span>View Revisions & Diffs &rarr;</span>
                  </Link>
                </div>
              </div>
              <ReviewTimeline records={reviews} isLoading={loadingReviews} />
            </section>
          )}
        </div>

        {/* Right Sidebar: Table of Contents & Citation Neighborhood Mini-Graph */}
        <div className="w-full lg:w-64 shrink-0 order-1 lg:order-2 space-y-4">
          {headings.length > 0 && (
            <TableOfContents
              headings={headings}
              activeId={activeHeadingId}
              readingProgress={readingProgress}
            />
          )}
          <ArticleNeighborhoodMiniGraph slug={article.slug} />
        </div>
      </div>

      {/* Submit for Review Modal */}
      {showSubmitModal && (
        <SubmitReviewModal
          isOpen={true}
          articleTitle={article.title}
          isResubmission={article.status === "rejected"}
          onClose={() => setShowSubmitModal(false)}
          onSubmit={handleSubmitForReview}
        />
      )}

      {/* Review Decision Modal */}
      {reviewModalMode && (
        <ReviewModal
          isOpen={true}
          mode={reviewModalMode}
          article={article}
          onClose={() => setReviewModalMode(null)}
          onSubmit={handleReviewDecision}
        />
      )}

      {/* Delete Confirmation Modal */}
      {showDeleteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-xl space-y-4">
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              Confirm Article Deletion
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Are you sure you want to delete{" "}
              <strong className="text-slate-900 dark:text-white">
                "{article.title}"
              </strong>
              ? Draft articles are permanently removed, while published articles are archived to retain audit history.
            </p>
            <div className="flex items-center justify-end gap-3 pt-3">
              <button
                type="button"
                onClick={() => setShowDeleteModal(false)}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDelete}
                disabled={isDeleting}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-sm font-medium transition-colors disabled:opacity-50"
              >
                {isDeleting ? "Deleting..." : "Confirm Delete"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reset Checklist Confirmation Modal */}
      {showResetChecklistModal && article && (
        <ResetChecklistModal
          isOpen={showResetChecklistModal}
          articleTitle={article.title}
          completedCount={checklistProgress?.completed_count || 0}
          totalCount={checklistProgress?.total_items || 0}
          isLoading={resettingChecklist}
          onClose={() => setShowResetChecklistModal(false)}
          onConfirm={async () => {
            await handleResetChecklist();
            setShowResetChecklistModal(false);
          }}
        />
      )}

      {/* Team Compliance & Execution Audit Modal */}
      {showTeamComplianceModal && article && (
        <TeamComplianceModal
          isOpen={showTeamComplianceModal}
          articleSlug={article.slug}
          articleTitle={article.title}
          onClose={() => setShowTeamComplianceModal(false)}
        />
      )}

      {/* Verifiable SOP Completion Certificate Modal */}
      {showCertificateModal && article && (
        <SopCertificateModal
          isOpen={showCertificateModal}
          articleSlug={article.slug}
          articleTitle={article.title}
          onClose={() => setShowCertificateModal(false)}
        />
      )}

      {/* Deep Article Performance & Views Analytics Modal */}
      {showAnalyticsModal && article && (
        <ArticleAnalyticsModal
          isOpen={showAnalyticsModal}
          articleSlug={article.slug}
          articleTitle={article.title}
          onClose={() => setShowAnalyticsModal(false)}
        />
      )}

      {/* Enterprise Branded PDF Export Options Modal */}
      {article && (
        <PdfExportOptionsModal
          isOpen={showPdfOptionsModal}
          onClose={() => setShowPdfOptionsModal(false)}
          articleTitle={article.title}
          articleSlug={article.slug}
          onExport={handleExportPdfWithOptions}
          isExporting={exportingFormat === "pdf"}
        />
      )}

      {/* Export Governance & Audit Trail Ledger Modal */}
      {article && (
        <ExportHistoryModal
          isOpen={showExportHistoryModal}
          onClose={() => setShowExportHistoryModal(false)}
          articleTitle={article.title}
          articleSlug={article.slug}
        />
      )}

      {/* Filterable Collaborative Annotations & Discussions Side Drawer (Phase 30 Day 5) */}
      {article && (
        <AnnotationDrawer
          isOpen={showAnnotationDrawer}
          onClose={() => setShowAnnotationDrawer(false)}
          articleSlug={article.slug}
          annotations={annotations}
          activeAnnotationId={activeAnnotationId}
          typistsByAnnotation={typistsByAnnotation}
          onSelectAnnotation={(id) => {
            setActiveAnnotationId(id);
            const el = document.querySelector(`mark[data-annotation-id="${id}"]`);
            if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
          }}
          onReplyToAnnotation={handleReplyToAnnotation}
          onResolveAnnotation={handleResolveAnnotation}
          onReopenAnnotation={handleReopenAnnotation}
          onDeleteReply={handleDeleteReply}
          onTyping={(annId, isTyping) =>
            sendTypingSignal(annId, isTyping, user?.username)
          }
        />
      )}
    </div>
  );
};

export default ArticleDetailPage;
