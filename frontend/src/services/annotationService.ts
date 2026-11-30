import api from "./api";
import type {
  ArticleInlineAnnotation,
  ArticleInlineAnnotationReply,
  CreateAnnotationPayload,
  CreateAnnotationReplyPayload,
  AnnotationStatus,
  AnnotationMetrics,
  AnnotationFilterParams,
  WebhookTestResponse,
  RealignReport,
  ReanchorPayload,
  OfflineSyncOperation,
  BatchSyncResponse,
} from "../types/annotation";

const OFFLINE_QUEUE_KEY_PREFIX = "wiki_annotation_offline_queue_";

export const annotationService = {
  /**
   * Fetch list of inline annotations for an article with optional filtering.
   * GET /api/v1/articles/{slug}/annotations/?status=open|resolved|all&search=...&author=...&mentioned=...&preset=...
   */
  async getAnnotations(
    slug: string,
    params?: AnnotationFilterParams | AnnotationStatus | "all"
  ): Promise<ArticleInlineAnnotation[]> {
    const queryParams: Record<string, any> = {};
    if (typeof params === "string") {
      queryParams.status = params;
    } else if (params) {
      if (params.status) queryParams.status = params.status;
      if (params.author) queryParams.author = params.author;
      if (params.search) queryParams.search = params.search;
      if (params.mentioned) queryParams.mentioned = params.mentioned;
      if (params.preset) queryParams.preset = params.preset;
    }
    const response = await api.get<ArticleInlineAnnotation[]>(
      `/articles/${slug}/annotations/`,
      { params: queryParams }
    );
    return response.data;
  },

  /**
   * Create a new inline annotation attached to a text span.
   * POST /api/v1/articles/{slug}/annotations/
   */
  async createAnnotation(
    slug: string,
    payload: CreateAnnotationPayload
  ): Promise<ArticleInlineAnnotation> {
    const response = await api.post<ArticleInlineAnnotation>(
      `/articles/${slug}/annotations/`,
      payload
    );
    return response.data;
  },

  /**
   * Edit content of an existing annotation.
   * PATCH /api/v1/articles/{slug}/annotations/{id}/
   */
  async updateAnnotation(
    slug: string,
    id: string,
    content: string
  ): Promise<ArticleInlineAnnotation> {
    const response = await api.patch<ArticleInlineAnnotation>(
      `/articles/${slug}/annotations/${id}/`,
      { content }
    );
    return response.data;
  },

  /**
   * Delete an annotation.
   * DELETE /api/v1/articles/{slug}/annotations/{id}/
   */
  async deleteAnnotation(slug: string, id: string): Promise<void> {
    await api.delete(`/articles/${slug}/annotations/${id}/`);
  },

  /**
   * Mark an annotation discussion as resolved.
   * POST /api/v1/articles/{slug}/annotations/{id}/resolve/
   */
  async resolveAnnotation(
    slug: string,
    id: string
  ): Promise<ArticleInlineAnnotation> {
    const response = await api.post<ArticleInlineAnnotation>(
      `/articles/${slug}/annotations/${id}/resolve/`
    );
    return response.data;
  },

  /**
   * Reopen a resolved annotation discussion.
   * POST /api/v1/articles/{slug}/annotations/{id}/reopen/
   */
  async reopenAnnotation(
    slug: string,
    id: string
  ): Promise<ArticleInlineAnnotation> {
    const response = await api.post<ArticleInlineAnnotation>(
      `/articles/${slug}/annotations/${id}/reopen/`
    );
    return response.data;
  },

  /**
   * Realign all inline annotations for an article using Fuzzy Anchor Matching.
   * POST /api/v1/articles/{slug}/annotations/realign/
   */
  async realignAnnotations(slug: string): Promise<{
    article_slug: string;
    realigned_count: number;
    annotations: Array<{
      annotation_id: string;
      highlighted_text: string;
      start_offset: number;
      end_offset: number;
      match_confidence: number;
      is_orphaned: boolean;
    }>;
  }> {
    const response = await api.post(`/articles/${slug}/annotations/realign/`);
    return response.data;
  },

  /**
   * Fetch threaded replies for an inline annotation.
   * GET /api/v1/articles/{slug}/annotations/{annotationId}/replies/
   */
  async getReplies(
    slug: string,
    annotationId: string
  ): Promise<ArticleInlineAnnotationReply[]> {
    const response = await api.get<ArticleInlineAnnotationReply[]>(
      `/articles/${slug}/annotations/${annotationId}/replies/`
    );
    return response.data;
  },

  /**
   * Post a threaded reply to an inline annotation.
   * POST /api/v1/articles/{slug}/annotations/{annotationId}/replies/
   */
  async createReply(
    slug: string,
    annotationId: string,
    payload: CreateAnnotationReplyPayload
  ): Promise<ArticleInlineAnnotationReply> {
    const response = await api.post<ArticleInlineAnnotationReply>(
      `/articles/${slug}/annotations/${annotationId}/replies/`,
      payload
    );
    return response.data;
  },

  /**
   * Delete a reply to an inline annotation.
   * DELETE /api/v1/articles/{slug}/annotations/{annotationId}/replies/{replyId}/
   */
  async deleteReply(
    slug: string,
    annotationId: string,
    replyId: string
  ): Promise<void> {
    await api.delete(
      `/articles/${slug}/annotations/${annotationId}/replies/${replyId}/`
    );
  },

  /**
   * Broadcast or clear typing presence on a specific inline discussion thread.
   * POST /api/v1/articles/{slug}/annotations/typing/
   */
  async sendTypingBeacon(
    slug: string,
    annotationId: string,
    isTyping: boolean
  ): Promise<{
    status: string;
    active_typists: Array<{
      annotation_id: string;
      username: string;
      full_name?: string;
    }>;
  }> {
    const response = await api.post(`/articles/${slug}/annotations/typing/`, {
      annotation_id: annotationId,
      is_typing: isTyping,
    });
    return response.data;
  },

  /**
   * Delta synchronization endpoint returning updated annotations and active typing presence.
   * GET /api/v1/articles/{slug}/annotations/sync/?since=...
   */
  async syncAnnotations(
    slug: string,
    since?: string
  ): Promise<{
    server_time: string;
    active_typists: Array<{
      annotation_id: string;
      username: string;
      full_name?: string;
    }>;
    annotations: ArticleInlineAnnotation[];
  }> {
    const response = await api.get(`/articles/${slug}/annotations/sync/`, {
      params: since ? { since } : {},
    });
    return response.data;
  },

  /**
   * Fetch discussion velocity and resolution metrics for an article's inline annotations.
   * GET /api/v1/articles/{slug}/annotations/metrics/
   */
  async getMetrics(slug: string): Promise<AnnotationMetrics> {
    const response = await api.get<AnnotationMetrics>(
      `/articles/${slug}/annotations/metrics/`
    );
    return response.data;
  },

  /**
   * Test or preview external Slack / Teams webhook payload delivery.
   * POST /api/v1/articles/{slug}/annotations/webhook/test/
   */
  async testWebhook(
    slug: string,
    annotationId?: string,
    webhookUrl?: string
  ): Promise<WebhookTestResponse> {
    const response = await api.post<WebhookTestResponse>(
      `/articles/${slug}/annotations/webhook/test/`,
      {
        annotation_id: annotationId,
        webhook_url: webhookUrl,
      }
    );
    return response.data;
  },

  /**
   * Realign all inline annotations for an article using the Fuzzy Anchor Matching Engine.
   * POST /api/v1/articles/{slug}/annotations/realign/
   */
  async realign(slug: string): Promise<RealignReport> {
    const response = await api.post<RealignReport>(
      `/articles/${slug}/annotations/realign/`
    );
    return response.data;
  },

  /**
   * Manually re-anchor an orphaned or conflicted inline annotation to new text coordinates.
   * POST /api/v1/articles/{slug}/annotations/{id}/reanchor/
   */
  async reanchor(
    slug: string,
    annotationId: string,
    payload: ReanchorPayload
  ): Promise<ArticleInlineAnnotation> {
    const response = await api.post<ArticleInlineAnnotation>(
      `/articles/${slug}/annotations/${annotationId}/reanchor/`,
      payload
    );
    return response.data;
  },

  /**
   * Batch synchronization endpoint for offline resilient operations.
   * POST /api/v1/articles/{slug}/annotations/batch-sync/
   */
  async batchSync(
    slug: string,
    operations: OfflineSyncOperation[]
  ): Promise<BatchSyncResponse> {
    const response = await api.post<BatchSyncResponse>(
      `/articles/${slug}/annotations/batch-sync/`,
      { operations }
    );
    return response.data;
  },

  /**
   * Get pending offline queued operations from LocalStorage for an article.
   */
  getOfflineQueue(slug: string): OfflineSyncOperation[] {
    try {
      const raw = localStorage.getItem(`${OFFLINE_QUEUE_KEY_PREFIX}${slug}`);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  },

  /**
   * Enqueue an operation into LocalStorage when offline.
   */
  enqueueOfflineOp(
    slug: string,
    op: Omit<OfflineSyncOperation, "timestamp">
  ): void {
    try {
      const queue = this.getOfflineQueue(slug);
      queue.push({ ...op, timestamp: Date.now() });
      localStorage.setItem(
        `${OFFLINE_QUEUE_KEY_PREFIX}${slug}`,
        JSON.stringify(queue)
      );
    } catch (err) {
      console.warn("Failed to enqueue offline operation:", err);
    }
  },

  /**
   * Clear offline queue after successful sync.
   */
  clearOfflineQueue(slug: string): void {
    try {
      localStorage.removeItem(`${OFFLINE_QUEUE_KEY_PREFIX}${slug}`);
    } catch (err) {
      console.warn("Failed to clear offline queue:", err);
    }
  },

  /**
   * Export comprehensive review audit trail and discussion summaries.
   * GET /api/v1/articles/{slug}/annotations/export/?format=json|markdown|csv
   */
  async exportAuditTrail(
    slug: string,
    format: "json" | "markdown" | "csv" = "json"
  ): Promise<any> {
    const response = await api.get(`/articles/${slug}/annotations/export/`, {
      params: { format },
      responseType: format === "json" ? "json" : "blob",
    });

    if (format !== "json") {
      const blob = new Blob([response.data], {
        type: format === "csv" ? "text/csv" : "text/markdown",
      });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${slug}-discussion-audit.${format === "csv" ? "csv" : "md"}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    }

    return response.data;
  },
};
